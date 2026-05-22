// One-shot smoke test: mint token, connect, send "Olá, tudo bem?",
// print whatever events arrive for 20 seconds, then exit.

import "dotenv/config";
import WebSocket from "ws";

const API_KEY = process.env.NAPSTER_API_KEY;
const BASE = process.env.NAPSTER_BASE_URL || "https://companion-api.napster.com";
const AGENT_ID = process.env.AGENT_ID;

const r = await fetch(`${BASE}/public/agents/${AGENT_ID}/connections`, {
  method: "POST",
  headers: { "X-Api-Key": API_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ channelType: "websocket", externalClientId: "smoke-test" }),
});
const body = await r.json();
console.log("HTTP", r.status);
console.log("connection.id =", body?.connection?.id);

const decoded = JSON.parse(Buffer.from(body.token, "base64").toString("utf8"));
console.log("ws url =", decoded.url);

const ws = new WebSocket(decoded.url, {
  headers: { Authorization: `Bearer ${decoded.authToken}` },
});

ws.on("open", () => {
  console.log("OPEN");
  ws.send(JSON.stringify({
    type: "send_message",
    data: { role: "user", text: "Olá, tudo bem?", trigger_response: true, delay: false },
  }));
});

ws.on("message", (raw) => {
  let m; try { m = JSON.parse(raw.toString()); } catch { return; }
  if (m.event === "audio_received") {
    console.log("[audio frame omitted]");
    return;
  }
  console.log(JSON.stringify(m));
});

ws.on("close", (c, r) => console.log("CLOSE", c, r?.toString?.()));
ws.on("error", (e) => console.log("ERR", e.message));

setTimeout(() => { try { ws.close(); } catch {}; process.exit(0); }, 20000);
