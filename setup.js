// One-time setup: creates a Companion and an Agent, then writes the IDs
// back into the local .env file so chat.js can mint session tokens.
//
// Run with:  npm run setup

import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";

const API_KEY = process.env.NAPSTER_API_KEY;
const BASE = process.env.NAPSTER_BASE_URL || "https://companion-api.napster.com";

if (!API_KEY) {
  console.error("Missing NAPSTER_API_KEY in .env");
  process.exit(1);
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "X-Api-Key": API_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  if (!res.ok) {
    throw new Error(`${method} ${path} → ${res.status}: ${JSON.stringify(json)}`);
  }
  return json;
}

async function patchEnv(updates) {
  const path = ".env";
  let env = await readFile(path, "utf8");
  for (const [key, value] of Object.entries(updates)) {
    const line = `${key}=${value}`;
    if (env.match(new RegExp(`^${key}=.*$`, "m"))) {
      env = env.replace(new RegExp(`^${key}=.*$`, "m"), line);
    } else {
      env += `\n${line}`;
    }
  }
  await writeFile(path, env);
}

async function main() {
  // Custom companions take time to finish their avatar pipeline
  // (status: "pending") and connections fail until they're ready, so we
  // borrow a ready-made stock companion and override its persona via the
  // agent's providerSettings.instructions.
  console.log("Picking a stock companion (status=completed)...");
  const stock = await api(
    "/public/companions/napster-stock?search=assistant&pageSize=5",
  );
  const ready = (stock.items || []).find((c) => c.status === "completed");
  if (!ready) throw new Error("No ready stock companion found.");
  console.log(`  companion.id = ${ready.id}  (${ready.firstName} ${ready.lastName})`);

  console.log("Creating agent...");
  const agent = await api("/public/agents", {
    method: "POST",
    body: {
      companionId: ready.id,
      name: "POC Chat Agent",
      voiceId: "alloy",
      language: "Portuguese",
      providerSettings: {
        temperature: 0.6,
        instructions:
          "Você é uma assistente de chat amigável e direta para uma prova de conceito. " +
          "Responda sempre em português do Brasil, em frases curtas e claras (1-3 frases). " +
          "Não invente fatos. Se não souber algo, diga que não sabe.",
      },
    },
  });
  console.log("  agent.id =", agent.id);

  await patchEnv({
    COMPANION_ID: ready.id,
    AGENT_ID: agent.id,
  });

  console.log("\nSetup done. IDs saved to .env.");
  console.log("Run the chat with:  npm run chat");
}

main().catch((err) => {
  console.error("\nSetup failed:", err.message);
  process.exit(1);
});
