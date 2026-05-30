import type { IncomingMessage, ServerResponse } from "node:http";

import type { WorkflowStore } from "../state/store.js";
import type { WorkflowSession } from "../state/types.js";

export type SseStreamOptions = {
  // When set, only events for this session are streamed and the initial
  // snapshot is the single session. Otherwise all sessions are streamed.
  sessionId?: string;
};

// Opens a Server-Sent Events stream (spec "Client Streaming"). On connect it
// replays the current snapshot, then forwards every subsequent workflow event
// as it is applied to the store. The stream is torn down when the client
// disconnects.
export function openSseStream(
  store: WorkflowStore,
  request: IncomingMessage,
  response: ServerResponse,
  options: SseStreamOptions = {}
): void {
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no"
  });

  // Initial snapshot replay.
  if (options.sessionId) {
    const session = store.getSession(options.sessionId);
    writeEvent(response, "snapshot", { session: session ?? null });
  } else {
    writeEvent(response, "snapshot", { sessions: store.getSessions() });
  }

  const unsubscribe = store.subscribe((event, session) => {
    if (options.sessionId && event.sessionId !== options.sessionId) {
      return;
    }
    writeEvent(response, "workflow_event", { event, session });
  });

  // Heartbeat keeps proxies and the browser EventSource from timing out.
  const heartbeat = setInterval(() => {
    response.write(": heartbeat\n\n");
  }, 15000);
  heartbeat.unref?.();

  const cleanup = (): void => {
    clearInterval(heartbeat);
    unsubscribe();
  };

  request.on("close", cleanup);
  response.on("error", cleanup);
}

function writeEvent(
  response: ServerResponse,
  event: string,
  data: { session?: WorkflowSession | null; sessions?: WorkflowSession[]; event?: unknown }
): void {
  response.write(`event: ${event}\n`);
  response.write(`data: ${JSON.stringify(data)}\n\n`);
}
