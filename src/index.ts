#!/usr/bin/env node
import { loadConfig, type AgentFlowConfig } from "./config.js";
import { createMcpServer } from "./mcp/server.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createHttpServer } from "./web/server.js";
import { createPersistence } from "./state/persistence.js";
import { createWorkflowStore, type WorkflowStore } from "./state/store.js";
import { installSnippets } from "./cli/install-snippets.js";

type CliOptions = {
  httpOnly: boolean;
  install?: string;
};

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const config = loadConfig(process.env);

  if (options.install) {
    process.stdout.write(
      installSnippets({
        host: config.host,
        port: config.port === 0 ? 4173 : config.port,
        command: "agent-flow-mcp"
      }) + "\n"
    );
    return;
  }

  // One persistent, shared store backs both the MCP tools and the web board so
  // an agent's tool calls show up live in the browser and survive restarts.
  const persistence = createPersistence(config.dataDir);
  const store = createWorkflowStore({
    initialState: persistence.loadState(),
    persistence
  });

  if (options.httpOnly) {
    await startWeb(config, store, persistence);
    return;
  }

  // Default mode: serve the MCP stdio transport for the agent and, best-effort,
  // the web board for the browser. A web bind failure must not kill MCP.
  await startWeb(config, store, persistence).catch((error: unknown) => {
    console.error(
      `agent-flow-mcp: web server unavailable (${
        error instanceof Error ? error.message : "unknown"
      }); continuing with MCP only`
    );
  });
  const webPort = config.port === 0 ? 4173 : config.port;
  await startStdio(store, `http://${config.host}:${webPort}`);
}

async function startWeb(
  config: AgentFlowConfig,
  store: WorkflowStore,
  persistence: ReturnType<typeof createPersistence>
): Promise<void> {
  const app = createHttpServer({ config, store, persistence });
  await app.listen();
  console.error(
    `agent-flow-mcp http listening on http://${config.host}:${resolveLogPort(config.port)}`
  );
}

async function startStdio(store: WorkflowStore, webBaseUrl: string): Promise<void> {
  const server = createMcpServer({ store, webBaseUrl });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function parseArgs(args: string[]): CliOptions {
  const installIndex = args.indexOf("--install");
  const options: CliOptions = {
    httpOnly: args.includes("--http")
  };
  if (installIndex !== -1) {
    options.install = args[installIndex + 1] ?? "all";
  }
  return options;
}

function resolveLogPort(port: number): string {
  return port === 0 ? "0" : String(port);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
