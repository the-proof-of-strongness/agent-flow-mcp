# Attaching Agent Flow to Claude Code

Claude Code can stream lifecycle telemetry to the Agent Flow board through command
hooks that pipe each event into the relay CLI.

## 1. Build

```bash
npm install
npm run build
npm link   # exposes `agent-flow-hook-relay` on PATH (optional)
```

## 2. Configure hooks

Generate a ready-to-paste snippet:

```bash
node dist/index.js --install claude
```

Merge it into `~/.claude/settings.json`. The shape is:

```json
{
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/claude" }] }],
    "PreToolUse":  [{ "hooks": [{ "type": "command", "command": "agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/claude" }] }],
    "PostToolUse": [{ "hooks": [{ "type": "command", "command": "agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/claude" }] }],
    "Stop":        [{ "hooks": [{ "type": "command", "command": "agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/claude" }] }]
  }
}
```

The relay reads the hook JSON from stdin and POSTs it to the local ingest
endpoint. No payload is executed; only stable fields are mapped.

## 3. Mapped lifecycle events

| Claude hook | Workflow event |
|-------------|----------------|
| `SessionStart` | `session_started` |
| `UserPromptSubmit` | `goal_updated` |
| `PreToolUse` | `tool_started` |
| `PostToolUse` | `tool_completed` |
| `PostToolUseFailure` | `tool_completed` (failed phase) |
| `SubagentStart` / `SubagentStop` | `tool_started` / `tool_completed` |
| `TaskCreated` / `TaskCompleted` | `node_started` / `node_completed` |
| `Stop` | `summary_added` |
| `StopFailure` | `session_failed` |

Unrecognized hooks are still recorded so nothing is silently dropped.

## 4. Token-protected mode

If `AGENT_FLOW_TOKEN` is set, pass it to the relay:

```bash
agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/claude --token "$AGENT_FLOW_TOKEN"
```
