// Express backend for the WebRTC (browser) chat POC.
//
// Why a backend?
//   The Napster X-Api-Key must never appear in browser code. The browser
//   talks to /api/token, this server mints a per-session WebRTC token via
//   POST /agents/{id}/connections, and ships only that opaque token to
//   the client (which it hands to NapsterCompanionApiSdk.init).
//
// Run with:  npm run web

import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_KEY = process.env.NAPSTER_API_KEY;
const BASE = process.env.NAPSTER_BASE_URL || "https://companion-api.napster.com";
const AGENT_ID = process.env.AGENT_ID;
const EXTERNAL_CLIENT_ID = process.env.EXTERNAL_CLIENT_ID || "poc-user-001";
const PORT = Number(process.env.PORT || 3000);

if (!API_KEY) {
  console.error("Missing NAPSTER_API_KEY in .env");
  process.exit(1);
}
if (!AGENT_ID) {
  console.error("Missing AGENT_ID in .env — run `npm run setup` first.");
  process.exit(1);
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/token", async (req, res) => {
  try {
    const r = await fetch(`${BASE}/public/agents/${AGENT_ID}/connections`, {
      method: "POST",
      headers: {
        "X-Api-Key": API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        channelType: "webrtc",
        externalClientId: EXTERNAL_CLIENT_ID,
        useGreenVideo: false,
      }),
    });
    const text = await r.text();
    if (!r.ok) {
      console.error("Mint failed:", r.status, text);
      return res.status(r.status).type("application/json").send(text);
    }
    const body = JSON.parse(text);
    res.json({
      token: body.token,
      sessionId: body.connection?.id ?? null,
    });
  } catch (err) {
    console.error("Mint error:", err);
    res.status(500).json({ error: String(err.message ?? err) });
  }
});

app.listen(PORT, () => {
  console.log(`Open http://localhost:${PORT} in your browser.`);
});
