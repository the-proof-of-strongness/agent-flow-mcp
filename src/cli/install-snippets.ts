// Generates copy-paste install snippets (Milestone 5). Pure string builders so
// they can be unit-tested and also printed by `agent-flow-mcp --install <agent>`.

export type SnippetConfig = {
  host: string;
  port: number;
  command: string; // absolute path or bin name for the MCP server
};

export function codexConfigSnippet(config: SnippetConfig): string {
  return [
    "# ~/.codex/config.toml",
    "[mcp_servers.agent-flow]",
    `command = "${config.command}"`,
    'args = []',
    "",
    "# The browser flow board is served at",
    `# http://${config.host}:${config.port}`
  ].join("\n");
}

export function claudeHookSnippet(config: SnippetConfig): string {
  const target = `http://${config.host}:${config.port}/api/ingest/claude`;
  const relay = `agent-flow-hook-relay --target ${target}`;
  const hook = {
    hooks: {
      SessionStart: [{ hooks: [{ type: "command", command: relay }] }],
      PreToolUse: [{ hooks: [{ type: "command", command: relay }] }],
      PostToolUse: [{ hooks: [{ type: "command", command: relay }] }],
      Stop: [{ hooks: [{ type: "command", command: relay }] }]
    }
  };
  return [
    "// ~/.claude/settings.json (merge into existing hooks)",
    JSON.stringify(hook, null, 2)
  ].join("\n");
}

export function installSnippets(config: SnippetConfig): string {
  return [
    "=== Codex MCP config ===",
    codexConfigSnippet(config),
    "",
    "=== Claude Code hooks ===",
    claudeHookSnippet(config),
    ""
  ].join("\n");
}
