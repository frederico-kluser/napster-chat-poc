// CLI text chat against a Napster Omniagent over the WebSocket channel.
//
// Flow:
//   1. POST /public/agents/{id}/connections  → returns an opaque session token.
//   2. The token is base64-encoded JSON: { url, authToken }.
//   3. Open a WebSocket to `url` with `Authorization: Bearer <authToken>`.
//   4. Send text via `send_message` commands, render replies streamed in
//      `message_received` events.
//
// We ignore the audio frames the agent sends (`audio_received`) — this is a
// text-only POC.
//
// Run with:  npm run chat

import "dotenv/config";
import readline from "node:readline";
import WebSocket from "ws";

const API_KEY = process.env.NAPSTER_API_KEY;
const BASE = process.env.NAPSTER_BASE_URL || "https://companion-api.napster.com";
const AGENT_ID = process.env.AGENT_ID;
const EXTERNAL_CLIENT_ID = process.env.EXTERNAL_CLIENT_ID || "poc-user-001";

if (!API_KEY) die("Missing NAPSTER_API_KEY in .env");
if (!AGENT_ID) die("Missing AGENT_ID in .env — run `npm run setup` first.");

function die(msg) {
  console.error(msg);
  process.exit(1);
}

async function mintToken() {
  const res = await fetch(
    `${BASE}/public/agents/${AGENT_ID}/connections`,
    {
      method: "POST",
      headers: {
        "X-Api-Key": API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        channelType: "websocket",
        externalClientId: EXTERNAL_CLIENT_ID,
      }),
    },
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Connection mint failed (${res.status}): ${text}`);
  }
  return JSON.parse(text);
}

function decodeToken(token) {
  const decoded = JSON.parse(Buffer.from(token, "base64").toString("utf8"));
  if (!decoded.url) {
    throw new Error(`Unexpected token shape: ${JSON.stringify(decoded)}`);
  }
  // Docs say the bearer field is `authToken`; the live wire uses `token`.
  // The URL also already carries `?token=...`, so the header is belt+braces.
  decoded.authToken = decoded.authToken ?? decoded.token;
  return decoded;
}

async function main() {
  console.log("Minting session token...");
  const { token, connection } = await mintToken();
  console.log(`Session id: ${connection?.id ?? "(unknown)"}`);

  const { url, authToken } = decodeToken(token);
  console.log(`Connecting to ${url} ...`);

  const ws = new WebSocket(url, {
    headers: { Authorization: `Bearer ${authToken}` },
  });

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "you> ",
  });
  let rlOpen = true;
  rl.on("close", () => { rlOpen = false; });
  function prompt() { if (rlOpen) rl.prompt(); }

  // Stream-render the assistant's reply on a single line; on `completed`
  // we drop a newline and re-show the prompt.
  let printedAssistantHeader = false;
  let lastDelta = "";

  function startAssistantLine() {
    if (!printedAssistantHeader) {
      process.stdout.write("\nagent> ");
      printedAssistantHeader = true;
      lastDelta = "";
    }
  }

  function endAssistantLine(finalText) {
    if (finalText && finalText !== lastDelta) {
      // The `completed` payload is the full text; if deltas were missing
      // bits, we re-emit the difference.
      if (finalText.startsWith(lastDelta)) {
        process.stdout.write(finalText.slice(lastDelta.length));
      } else {
        if (!printedAssistantHeader) process.stdout.write("\nagent> ");
        process.stdout.write(finalText);
      }
    }
    process.stdout.write("\n");
    printedAssistantHeader = false;
    lastDelta = "";
    prompt();
  }

  const pendingMessages = [];

  function sendUser(text) {
    ws.send(JSON.stringify({
      type: "send_message",
      data: {
        role: "user",
        text,
        trigger_response: true,
        delay: false,
      },
    }));
  }

  ws.on("open", () => {
    console.log("Connected. Type a message and press enter. Ctrl+C to quit.\n");
    while (pendingMessages.length) sendUser(pendingMessages.shift());
    prompt();
  });

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    // Ignore audio frames — text-only POC.
    if (msg.event === "audio_received") return;

    if (msg.event === "message_received") {
      // The platform nests the actual message under data.message — the
      // public docs show role/action at data.* but the wire format adds
      // an extra layer.
      const data = msg.data?.message ?? msg.data ?? {};
      const role = data.role;
      const action = data.action;

      if (role === "assistant") {
        if (action === "delta") {
          const chunk = data.content ?? data.delta ?? "";
          if (chunk) {
            startAssistantLine();
            // Some servers send absolute partials, others send incremental
            // deltas. Detect by checking if the new chunk extends lastDelta.
            if (chunk.startsWith(lastDelta) && chunk !== lastDelta) {
              process.stdout.write(chunk.slice(lastDelta.length));
              lastDelta = chunk;
            } else {
              process.stdout.write(chunk);
              lastDelta += chunk;
            }
          }
          return;
        }
        if (action === "completed") {
          endAssistantLine(data.content ?? "");
          return;
        }
        if (action === "failed" || action === "cancelled") {
          process.stdout.write(
            `\n[assistant ${action}: ${data.error ?? data.reason ?? "unknown"}]\n`,
          );
          printedAssistantHeader = false;
          prompt();
          return;
        }
        return;
      }

      if (role === "user") {
        // Transcripts from the platform — irrelevant for text-only chat.
        return;
      }
      return;
    }

    if (msg.event === "function_implicitly_called") {
      // Not used in this POC; respond with empty output so the agent moves on.
      const callId = msg.data?.call_id;
      if (callId) {
        ws.send(JSON.stringify({
          type: "send_function_output",
          data: { call_id: callId, output: {}, delay: false },
        }));
      }
      return;
    }

    if (msg.event === "avatar_state_changed" || msg.event === "talk_state_changed") {
      // Quiet lifecycle pings — ignore.
      return;
    }

    // Anything else: surface it so we can see issues.
    if (process.env.DEBUG) {
      console.log("\n[event]", JSON.stringify(msg));
      prompt();
    }
  });

  ws.on("close", (code, reason) => {
    console.log(`\nWebSocket closed (${code}) ${reason?.toString?.() ?? ""}`);
    process.exit(0);
  });

  ws.on("error", (err) => {
    console.error("\nWebSocket error:", err.message);
    process.exit(1);
  });

  rl.on("line", (line) => {
    const text = line.trim();
    if (!text) {
      prompt();
      return;
    }
    if (ws.readyState === WebSocket.OPEN) {
      sendUser(text);
    } else {
      pendingMessages.push(text);
    }
  });

  // Don't kill the process when stdin closes — let the WS finish its reply.
  rl.on("close", () => {
    // No-op: process exits via ws.close or Ctrl+C.
  });
  process.on("SIGINT", () => {
    try { ws.close(); } catch {}
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});
