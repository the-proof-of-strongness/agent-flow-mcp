import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";

import type { AgentFlowConfig } from "../config.js";
import { defaultWorkflowStore, type WorkflowStore } from "../state/store.js";
import { isSafeId, type Persistence } from "../state/persistence.js";
import type { WorkflowDocRef, WorkflowEvent } from "../state/types.js";
import { parseNormalizedEvent } from "../ingest/schemas.js";
import { mapCodexHook } from "../ingest/codex-adapter.js";
import { mapClaudeHook } from "../ingest/claude-adapter.js";
import { openSseStream } from "./sse.js";
import { renderIndexHtml } from "./ui.js";

export type HttpServerOptions = {
  config: AgentFlowConfig;
  store?: WorkflowStore;
  persistence?: Persistence;
};

export type AgentFlowHttpServer = {
  server: http.Server;
  listen: () => Promise<void>;
  close: () => Promise<void>;
};

export function createHttpServer(options: HttpServerOptions): AgentFlowHttpServer {
  const store = options.store ?? defaultWorkflowStore;
  const server = http.createServer((request, response) => {
    void handleRequest(options, store, request, response);
  });

  return {
    server,
    listen: () =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(options.config.port, options.config.host, () => {
          server.off("error", reject);
          resolve();
        });
      }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      })
  };
}

async function handleRequest(
  options: HttpServerOptions,
  store: WorkflowStore,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const { config } = options;
  const url = new URL(request.url ?? "/", `http://${config.host}`);
  const path = url.pathname;
  const method = request.method ?? "GET";

  applyCorsHeaders(config, request, response);

  // Origin is validated before any branch — including the OPTIONS preflight, so a
  // disallowed origin never receives a successful preflight.
  if (!isOriginAllowed(config, request)) {
    writeJson(response, 403, { ok: false, error: "origin_not_allowed" });
    return;
  }

  if (method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }

  // GET / — flow board UI (first screen, no landing page).
  if (method === "GET" && path === "/") {
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": contentSecurityPolicy(),
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    });
    response.end(renderIndexHtml());
    return;
  }

  if (method === "GET" && path === "/healthz") {
    writeJson(response, 200, {
      ok: true,
      host: config.host,
      port: resolvePort(config, response)
    });
    return;
  }

  // SSE: all sessions.
  if (method === "GET" && path === "/api/events") {
    if (!isAuthorized(config, request, url)) {
      writeJson(response, 401, { ok: false, error: "unauthorized" });
      return;
    }
    openSseStream(store, request, response);
    return;
  }

  if (method === "GET" && path === "/api/sessions") {
    if (!isAuthorized(config, request, url)) {
      writeJson(response, 401, { ok: false, error: "unauthorized" });
      return;
    }
    writeJson(response, 200, { sessions: store.getSessions() });
    return;
  }

  // SSE: single session.
  const sseMatch = path.match(/^\/api\/sessions\/([^/]+)\/events$/);
  if (method === "GET" && sseMatch) {
    if (!isAuthorized(config, request, url)) {
      writeJson(response, 401, { ok: false, error: "unauthorized" });
      return;
    }
    const sessionId = decodeSafeId(sseMatch[1]);
    if (!sessionId) {
      writeJson(response, 400, { ok: false, error: "invalid_session_id" });
      return;
    }
    openSseStream(store, request, response, { sessionId });
    return;
  }

  // Document body viewer.
  const docMatch = path.match(/^\/api\/sessions\/([^/]+)\/docs\/([^/]+)$/);
  if (method === "GET" && docMatch) {
    if (!isAuthorized(config, request, url)) {
      writeJson(response, 401, { ok: false, error: "unauthorized" });
      return;
    }
    const sessionId = decodeSafeId(docMatch[1]);
    const docId = decodeSafeId(docMatch[2]);
    if (!sessionId || !docId) {
      writeJson(response, 400, { ok: false, error: "invalid_id" });
      return;
    }
    serveDoc(store, options.persistence, sessionId, docId, response);
    return;
  }

  const sessionMatch = path.match(/^\/api\/sessions\/([^/]+)$/);
  if (method === "GET" && sessionMatch) {
    if (!isAuthorized(config, request, url)) {
      writeJson(response, 401, { ok: false, error: "unauthorized" });
      return;
    }
    const sessionId = decodeSafeId(sessionMatch[1]);
    if (!sessionId) {
      writeJson(response, 400, { ok: false, error: "invalid_session_id" });
      return;
    }
    const session = store.getSession(sessionId);
    if (!session) {
      writeJson(response, 404, { ok: false, error: "session_not_found" });
      return;
    }
    writeJson(response, 200, { session });
    return;
  }

  // Ingest endpoints (exact paths only).
  if (
    method === "POST" &&
    (path === "/api/ingest" || path.startsWith("/api/ingest/"))
  ) {
    if (!isAuthorized(config, request, url)) {
      writeJson(response, 401, { ok: false, error: "unauthorized" });
      return;
    }
    await handleIngest(config, store, path, request, response);
    return;
  }

  writeJson(response, 404, { ok: false, error: "not_found" });
}

async function handleIngest(
  config: AgentFlowConfig,
  store: WorkflowStore,
  path: string,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  try {
    const body = await readJson(request);
    const events = ingestToEvents(path, body).map((event) =>
      config.storeRaw ? event : stripRaw(event)
    );
    const sessions = events.map((event) => store.applyEvent(event));
    writeJson(response, 202, {
      ok: true,
      events,
      session: sessions[sessions.length - 1]
    });
  } catch (error: unknown) {
    writeJson(response, 400, {
      ok: false,
      error: error instanceof Error ? error.message : "invalid_request"
    });
  }
}

function ingestToEvents(path: string, body: unknown): WorkflowEvent[] {
  if (path === "/api/ingest/codex") {
    return mapCodexHook(body);
  }
  if (path === "/api/ingest/claude") {
    return mapClaudeHook(body);
  }
  return [parseNormalizedEvent(body)];
}

function serveDoc(
  store: WorkflowStore,
  persistence: Persistence | undefined,
  sessionId: string,
  docId: string,
  response: ServerResponse
): void {
  const session = store.getSession(sessionId);
  const doc = session
    ? findDoc(session.nodes.flatMap((node) => node.docs ?? []), docId)
    : undefined;

  if (!doc) {
    writeJson(response, 404, { ok: false, error: "doc_not_found" });
    return;
  }

  const body =
    doc.content ??
    (doc.path && persistence
      ? persistence.readDoc(sessionId, doc.path)
      : undefined);

  if (body === undefined) {
    writeJson(response, 404, { ok: false, error: "doc_body_unavailable" });
    return;
  }

  response.writeHead(200, { "content-type": "text/markdown; charset=utf-8" });
  response.end(body);
}

function findDoc(
  docs: WorkflowDocRef[],
  docId: string
): WorkflowDocRef | undefined {
  return docs.find((doc) => doc.id === docId);
}

function applyCorsHeaders(
  config: AgentFlowConfig,
  request: IncomingMessage,
  response: ServerResponse
): void {
  const origin = request.headers.origin;
  if (typeof origin === "string" && config.allowOrigins.includes(origin)) {
    response.setHeader("access-control-allow-origin", origin);
    response.setHeader("vary", "Origin");
    response.setHeader("access-control-allow-headers", "authorization, content-type");
    response.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  }
}

function isOriginAllowed(
  config: AgentFlowConfig,
  request: IncomingMessage
): boolean {
  const origin = request.headers.origin;
  if (typeof origin !== "string") {
    // Same-origin navigations and server-to-server calls omit Origin.
    return true;
  }
  return config.allowOrigins.includes(origin);
}

function isAuthorized(
  config: AgentFlowConfig,
  request: IncomingMessage,
  url: URL
): boolean {
  if (!config.token) {
    return true;
  }
  const header = request.headers.authorization;
  if (typeof header === "string" && safeEqual(header, `Bearer ${config.token}`)) {
    return true;
  }
  // EventSource cannot set headers, so a query token is accepted for SSE.
  const queryToken = url.searchParams.get("token");
  return queryToken !== null && safeEqual(queryToken, config.token);
}

// Constant-time comparison to avoid leaking the token through timing.
function safeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) {
    return false;
  }
  return timingSafeEqual(aBuf, bBuf);
}

// Decode a URL path segment and return it only if it is a safe identifier
// (blocks ../ and percent-encoded traversal). Returns undefined otherwise.
function decodeSafeId(segment: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return undefined;
  }
  return isSafeId(decoded) ? decoded : undefined;
}

function stripRaw(event: WorkflowEvent): WorkflowEvent {
  if (event.raw === undefined) {
    return event;
  }
  const { raw: _raw, ...rest } = event;
  return rest;
}

// Inline script/style are intentional (single-file board), so allow them via the
// CSP while still locking everything else to same-origin.
function contentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'"
  ].join("; ");
}

const MAX_BODY_BYTES = 1_048_576; // 1 MiB

function readJson(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("request_too_large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw.length > 0 ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function resolvePort(config: AgentFlowConfig, response: ServerResponse): number {
  const address = response.socket?.localPort;
  return address ?? config.port;
}

function writeJson(
  response: ServerResponse,
  statusCode: number,
  body: Record<string, unknown>
): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(body));
}
