import fs from "node:fs";
import path from "node:path";

const home = process.env.HOME ?? "/Users/rudy";
const claude = path.join(home, ".claude");
const codex = path.join(home, ".codex");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupRoot = path.join("/private/tmp", `codex-claude-convert-backup-${stamp}`);

const OLD_MARKER = "claude-sync";
const MARKER = "claude-to-codex";
const EXCLUDED_MCP_SERVERS = new Set(["TalkToFigma", "cowork-bridge"]);
const copied = [];
const converted = [];
const skipped = [];

function exists(file) {
  try {
    fs.accessSync(file);
    return true;
  } catch {
    return false;
  }
}

function readJson(file, fallback = {}) {
  if (!exists(file)) {
    skipped.push(`${file} (missing)`);
    return fallback;
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function backupPath(targetPath) {
  return path.join(backupRoot, path.relative(codex, targetPath));
}

function backupFile(file) {
  if (!exists(file)) return;
  const dest = backupPath(file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(file, dest);
}

function backupDir(dir) {
  if (!exists(dir)) return;
  const dest = backupPath(dir);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(dir, dest, {
    recursive: true,
    force: true,
    filter: (file) => path.basename(file) !== ".DS_Store",
  });
}

function copyTree(src, dest) {
  if (!exists(src)) {
    skipped.push(`${src} (missing)`);
    return false;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    force: true,
    filter: (file) => !file.includes(`${path.sep}.git${path.sep}`) && path.basename(file) !== ".DS_Store",
  });
  copied.push(`${src} -> ${dest}`);
  return true;
}

function writeFile(dest, content) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
  converted.push(dest);
}

function tomlString(value) {
  return JSON.stringify(String(value));
}

function tomlArray(values) {
  return `[${values.map(tomlString).join(", ")}]`;
}

function tomlKey(value) {
  return /^[A-Za-z0-9_-]+$/.test(value) ? value : tomlString(value);
}

function renderMcpServers(servers, existingNames = new Set()) {
  const lines = [];
  for (const [name, server] of Object.entries(servers ?? {})) {
    if (!server || server.disabled || !server.command) {
      skipped.push(`mcp:${name} (missing command or disabled)`);
      continue;
    }
    if (EXCLUDED_MCP_SERVERS.has(name)) {
      skipped.push(`mcp:${name} (excluded from Codex sync)`);
      continue;
    }
    if (existingNames.has(name)) {
      skipped.push(`mcp:${name} (already configured in Codex)`);
      continue;
    }

    lines.push(`[mcp_servers.${tomlString(name)}]`);
    lines.push(`command = ${tomlString(server.command)}`);
    if (Array.isArray(server.args)) lines.push(`args = ${tomlArray(server.args)}`);
    if (server.cwd) lines.push(`cwd = ${tomlString(server.cwd)}`);
    if (Number.isFinite(server.startup_timeout_sec)) {
      lines.push(`startup_timeout_sec = ${server.startup_timeout_sec}`);
    }
    lines.push("");

    if (server.env && Object.keys(server.env).length > 0) {
      lines.push(`[mcp_servers.${tomlString(name)}.env]`);
      for (const [key, value] of Object.entries(server.env)) {
        lines.push(`${tomlKey(key)} = ${tomlString(value)}`);
      }
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd();
}

function stripManagedBlocks(content, marker) {
  const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`\\n?# >>> ${escaped}:[^\\n]+\\n[\\s\\S]*?# <<< ${escaped}:[^\\n]+\\n?`, "g");
  return content.replace(pattern, "\n");
}

function replaceManagedBlock(content, name, body) {
  let stripped = stripManagedBlocks(content, OLD_MARKER);
  stripped = stripManagedBlocks(stripped, MARKER);
  if (!body.trim()) return `${stripped.trimEnd()}\n`;

  const start = `# >>> ${MARKER}:${name}`;
  const end = `# <<< ${MARKER}:${name}`;
  return `${stripped.trimEnd()}\n\n${start}\n${body}\n${end}\n`;
}

function collectConfiguredMcpNames(config) {
  const stripped = stripManagedBlocks(stripManagedBlocks(config, OLD_MARKER), MARKER);
  const names = new Set();
  const tablePattern = /^\[mcp_servers\.(?:"((?:\\"|[^"])*)"|([A-Za-z0-9_-]+))(?:\.[^\]]+)?\]$/gm;
  for (const match of stripped.matchAll(tablePattern)) {
    names.add(match[1] ? JSON.parse(`"${match[1]}"`) : match[2]);
  }
  return names;
}

function quarantineLegacyClaudePluginArtifacts() {
  const legacyPaths = [
    path.join(codex, "plugins", "claude-cache"),
    path.join(codex, "plugins", "claude-marketplaces"),
    path.join(codex, "plugins", "claude-installed_plugins.json"),
    path.join(codex, "plugins", "claude-known_marketplaces.json"),
  ];

  for (const legacyPath of legacyPaths) {
    if (!exists(legacyPath)) continue;
    const dest = backupPath(legacyPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(legacyPath, dest);
    converted.push(`${legacyPath} -> ${dest}`);
  }
}

function syncSkills() {
  const srcRoot = path.join(claude, "skills");
  const destRoot = path.join(codex, "skills");
  if (!exists(srcRoot)) {
    skipped.push(`${srcRoot} (missing)`);
    return;
  }

  for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const src = path.join(srcRoot, entry.name);
    if (!exists(path.join(src, "SKILL.md"))) {
      skipped.push(`${src} (no SKILL.md)`);
      continue;
    }
    copyTree(src, path.join(destRoot, entry.name));
  }
}

function removeClaudeOnlyFrontmatterFields(markdown) {
  if (!markdown.startsWith("---\n")) return markdown;
  const end = markdown.indexOf("\n---", 4);
  if (end === -1) return markdown;

  const frontmatter = markdown
    .slice(4, end)
    .split("\n")
    .filter((line) => !/^(tools|model)\s*:/.test(line))
    .join("\n")
    .trim();
  return `---\n${frontmatter}\n---${markdown.slice(end + 4)}`;
}

function syncAgents() {
  const srcRoot = path.join(claude, "agents");
  const destRoot = path.join(codex, "agents");
  if (!exists(srcRoot)) {
    skipped.push(`${srcRoot} (missing)`);
    return;
  }

  fs.mkdirSync(destRoot, { recursive: true });
  for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const src = path.join(srcRoot, entry.name);
    const dest = path.join(destRoot, entry.name);
    const content = removeClaudeOnlyFrontmatterFields(fs.readFileSync(src, "utf8"));
    writeFile(dest, content);
  }
}

function syncCommands() {
  const srcRoot = path.join(claude, "commands");
  const destRoot = path.join(codex, "commands");
  if (!exists(srcRoot)) {
    skipped.push(`${srcRoot} (missing)`);
    return;
  }

  fs.mkdirSync(destRoot, { recursive: true });
  for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".md")) {
      copyTree(path.join(srcRoot, entry.name), path.join(destRoot, entry.name));
    }
  }
}

function syncRulesAsCodexNotes() {
  const srcRoot = path.join(claude, "rules");
  const destRoot = path.join(codex, "rules", "claude");
  if (!exists(srcRoot)) {
    skipped.push(`${srcRoot} (missing)`);
    return;
  }
  copyTree(srcRoot, destRoot);
}

function syncClaudeAgentsNote() {
  const src = path.join(claude, "AGENTS.md");
  const dest = path.join(codex, "AGENTS.claude.md");
  if (!exists(src)) {
    skipped.push(`${src} (missing)`);
    return;
  }

  const source = fs.readFileSync(src, "utf8");
  const header = [
    "# Converted Claude Instructions",
    "",
    "This file is kept as a reference copy for Codex. It is not installed as the global Codex AGENTS.md.",
    "",
  ].join("\n");
  writeFile(dest, `${header}${source}`);
}

fs.mkdirSync(backupRoot, { recursive: true });
backupDir(path.join(codex, "skills"));
backupDir(path.join(codex, "agents"));
backupDir(path.join(codex, "commands"));
backupDir(path.join(codex, "rules", "claude"));
backupFile(path.join(codex, "AGENTS.claude.md"));
backupFile(path.join(codex, "config.toml"));

quarantineLegacyClaudePluginArtifacts();
syncSkills();
syncAgents();
syncCommands();
syncRulesAsCodexNotes();
syncClaudeAgentsNote();

const settings = readJson(path.join(claude, "settings.json"));
const configPath = path.join(codex, "config.toml");
if (!exists(configPath)) {
  throw new Error(`${configPath} does not exist`);
}

const config = fs.readFileSync(configPath, "utf8");
const existingMcpNames = collectConfiguredMcpNames(config);
const nextConfig = replaceManagedBlock(config, "mcp", renderMcpServers(settings.mcpServers, existingMcpNames));
fs.writeFileSync(configPath, nextConfig);

console.log(JSON.stringify({ backupRoot, copied, converted, skipped }, null, 2));
