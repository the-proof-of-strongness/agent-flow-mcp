#!/usr/bin/env node
// Generic hook relay (spec "Hook Adapter Requirements"). Reads a JSON hook
// payload from stdin and POSTs it to a local Agent Flow ingest endpoint. Used as
// a Claude Code / Codex command hook:
//
//   agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/claude

type RelayOptions = {
  target: string;
  token?: string;
};

const DEFAULT_TARGET = "http://127.0.0.1:4173/api/ingest/claude";

export function parseRelayArgs(argv: string[]): RelayOptions {
  let target = DEFAULT_TARGET;
  let token: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "--target" || arg === "-t") && argv[i + 1]) {
      target = argv[++i];
    } else if (arg.startsWith("--target=")) {
      target = arg.slice("--target=".length);
    } else if (arg === "--token" && argv[i + 1]) {
      token = argv[++i];
    } else if (arg.startsWith("--token=")) {
      token = arg.slice("--token=".length);
    }
  }

  return token === undefined ? { target } : { target, token };
}

export function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

export async function relay(options: RelayOptions, rawBody: string): Promise<number> {
  const trimmed = rawBody.trim();
  // Validate JSON, but forward the original bytes so adapters see the raw shape.
  if (trimmed.length > 0) {
    JSON.parse(trimmed);
  }

  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(options.target, {
    method: "POST",
    headers,
    body: trimmed.length > 0 ? trimmed : "{}"
  });

  return response.status;
}

async function main(): Promise<void> {
  const options = parseRelayArgs(process.argv.slice(2));
  try {
    const body = await readStdin();
    const status = await relay(options, body);
    if (status >= 400) {
      console.error(`agent-flow-hook-relay: ingest returned ${status}`);
      process.exitCode = 1;
    }
  } catch (error: unknown) {
    console.error(
      `agent-flow-hook-relay: ${error instanceof Error ? error.message : "failed"}`
    );
    process.exitCode = 1;
  }
}

// Only run when invoked directly, not when imported by tests.
if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
