import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({
  name: "agent-flow-smoke",
  version: "0.1.0"
});

const transport = new StdioClientTransport({
  command: "node",
  args: ["dist/index.js"],
  stderr: "pipe"
});

try {
  await client.connect(transport);
  const result = await client.listTools();
  const names = result.tools.map((tool) => tool.name).sort();
  console.log(JSON.stringify({ tools: names }, null, 2));
} finally {
  await client.close();
}
