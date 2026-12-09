#!/usr/bin/env node
/**
 * AppChat Stdio-to-HTTP MCP Bridge
 * Connects stdio MCP clients (Claude Desktop, Cursor, Claude Code) to a running AppChat server.
 *
 * Usage:
 *   APPCHAT_URL=http://localhost:3000 node bin/appchat-mcp.mjs
 */

import readline from "node:readline";

const baseUrl = (process.env.APPCHAT_URL || "http://localhost:3000").replace(
  /\/$/,
  ""
);
const endpoint = `${baseUrl}/api/mcp`;

const rl = readline.createInterface({
  input: process.stdin,
  terminal: false,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  // Notifications (no id) do not expect a JSON-RPC response
  if (msg.id === undefined || msg.id === null) {
    return;
  }

  try {
    const headers = { "Content-Type": "application/json" };
    const apiKey = (process.env.APPCHAT_API_KEY || "").trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(msg),
    });
    const data = await res.json();
    process.stdout.write(`${JSON.stringify(data)}\n`);
  } catch (err) {
    const errPayload = {
      jsonrpc: "2.0",
      id: msg.id,
      error: {
        code: -32000,
        message:
          err instanceof Error
            ? `AppChat unreachable at ${endpoint}: ${err.message}`
            : `AppChat unreachable at ${endpoint}`,
      },
    };
    process.stdout.write(`${JSON.stringify(errPayload)}\n`);
  }
});
