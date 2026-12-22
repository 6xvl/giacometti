#!/usr/bin/env node
// For clients with no shell: an MCP server with ONE tool that runs the giacometti command line.
import { execFile } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("./giacometti.mjs", import.meta.url));
const tool = {
  name: "studio",
  description: "Headless Roblox Studio. args is the giacometti command line as a list, e.g. [\"tree\",\"Workspace\",\"-d\",\"2\"]. Call with [] for the command list.",
  inputSchema: { type: "object", properties: { args: { type: "array", items: { type: "string" } } }, required: ["args"] },
};
const send = (id, body) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...body }) + "\n");

createInterface({ input: process.stdin }).on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  const { id, method, params } = message;
  if (id === undefined) return;
  if (method === "initialize")
    send(id, { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "giacometti", version: "0.1.0" } } });
  else if (method === "tools/list") send(id, { result: { tools: [tool] } });
  else if (method === "ping") send(id, { result: {} });
  else if (method === "tools/call" && params.name === tool.name) {
    const args = (params.arguments?.args ?? []).map(String);
    execFile(process.execPath, [cli, ...args], { maxBuffer: 5e7, timeout: 180000 }, (error, out, err) => {
      send(id, { result: { content: [{ type: "text", text: (out + err).trim() || String(error ?? "done") }], isError: !!error } });
    });
  } else send(id, { error: { code: -32601, message: "not supported" } });
});
