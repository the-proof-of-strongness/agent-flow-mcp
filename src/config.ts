import os from "node:os";
import path from "node:path";

export type AgentFlowConfig = {
  host: string;
  port: number;
  dataDir: string;
  allowOrigins: string[];
  token?: string;
};

export type ConfigEnvironment = Partial<Record<string, string | undefined>>;

export function loadConfig(env: ConfigEnvironment = process.env): AgentFlowConfig {
  const host = env.AGENT_FLOW_HOST ?? "127.0.0.1";
  const port = Number.parseInt(env.AGENT_FLOW_PORT ?? "4173", 10);
  const dataDir =
    env.AGENT_FLOW_DATA_DIR ?? path.join(os.homedir(), ".agent-flow-mcp");
  const allowOrigins = parseOrigins(
    env.AGENT_FLOW_ALLOW_ORIGINS,
    port === 0 ? 4173 : port
  );

  return {
    host,
    port: Number.isFinite(port) ? port : 4173,
    dataDir,
    allowOrigins,
    token: env.AGENT_FLOW_TOKEN || undefined
  };
}

function parseOrigins(value: string | undefined, port: number): string[] {
  if (!value) {
    return [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  }

  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}
