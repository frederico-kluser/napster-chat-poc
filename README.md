# Napster Omniagent — Chat POC

Dois POCs contra a [Napster Omniagent API](https://developers.napster.com/docs):

1. **CLI text chat** (canal WebSocket) — `npm run chat`
2. **Browser chat com avatar em vídeo + voz em tempo real** (canal WebRTC) — `npm run web`

Ambos compartilham o mesmo Companion + Agent (criados uma vez via `npm run setup`).

## Sumário

- [Onde colocar a API key](#onde-colocar-a-api-key)
- [Estrutura](#estrutura)
- [Como rodar (este projeto)](#como-rodar-este-projeto)
- [Como funciona](#como-funciona)
- [Reusar em outros projetos](#reusar-em-outros-projetos)
- [Divergências docs ↔ wire format](#divergências-docs--wire-format)
- [Notas finais](#notas-finais)

---

## Onde colocar a API key

A chave da Napster Omniagent **NUNCA** pode aparecer no browser/mobile. Ela vive só do lado do servidor.

### 1. Obter a chave
Painel: <https://companion-api.napster.com/admin/organization/keys>

Status atual da plataforma: **private preview** — peça acesso antes que o painel libere a geração de keys.

### 2. Colocar a chave neste projeto

Edite o arquivo **`.env`** na raiz do projeto:

```ini
NAPSTER_API_KEY=Napster_aXz...   # ← cole sua key aqui
NAPSTER_BASE_URL=https://companion-api.napster.com

# Preenchidos por `npm run setup` — não edite manualmente
COMPANION_ID=
AGENT_ID=

# Identifica o usuário final entre sessões (regex ^[A-Za-z0-9_-]{1,32}$)
EXTERNAL_CLIENT_ID=poc-user-001
```

O `.gitignore` já exclui `.env` — a key não vai pro git.

### 3. Onde a chave é LIDA pelo código

Três pontos, todos server-side via `process.env.NAPSTER_API_KEY` (carregados pelo `dotenv`):

| Arquivo | Linha onde lê | Uso |
| --- | --- | --- |
| `setup.js` | topo | `POST /public/companions`, `POST /public/agents` |
| `chat.js` | topo | `POST /public/agents/{id}/connections` (canal websocket) |
| `server.js` | topo | `POST /public/agents/{id}/connections` (canal webrtc), por trás de `/api/token` |

O HTML (`public/index.html`) **só** recebe o token de sessão opaco devolvido pelo `/api/token` — nunca a key.

---

## Estrutura

```
napster-chat-poc/
├── .env             # NAPSTER_API_KEY + IDs (gitignored)
├── setup.js         # cria Companion (stock) + Agent, grava IDs no .env
├── chat.js          # CLI WebSocket text chat
├── server.js        # Backend Express que minta tokens WebRTC pro browser
├── public/
│   └── index.html   # UI WebRTC: avatar (vídeo + voz) + transcrição
└── test-once.js     # smoke test do WS (mint → conectar → 1 mensagem → sair)
```

## Como rodar (este projeto)

```bash
cd napster-chat-poc
npm install
npm run setup    # cria Companion + Agent (1ª vez)

# Opção A — CLI text chat
npm run chat

# Opção B — Browser video+voice chat (WebRTC)
npm run web
# → abre http://localhost:3000
```

No browser: permita microfone, aguarde "Avatar pronto", aí pode falar ou digitar.

---

## Como funciona

### Build order obrigatório
```
Companion → Agent → Connection (token de sessão)
```
- Companions **custom** ficam `status: pending` enquanto o pipeline de avatar roda — conexões falham com `ConnectionCreationFailed` até estar `completed`. Por isso o setup pega um **stock companion** (`/public/companions/napster-stock?search=assistant`) e injeta a persona em PT-BR via `providerSettings.instructions` no agent.
- Agent é reusado entre as duas variantes do POC. Mesmo `EXTERNAL_CLIENT_ID` ⇒ memória persistente entre sessões.

### Fluxo WebRTC (browser)
1. Browser → `POST /api/token` (nosso server)
2. Server → `POST /public/agents/{id}/connections` com `channelType: "webrtc"` (header `X-Api-Key` aqui)
3. Server devolve o `token` opaco pro browser
4. Browser: `window.napsterCompanionApiSDK.init(token, { mountContainer, avatarStyle, onData, ... })`
5. SDK negocia WebRTC com `wss://avatar-signaling.touchcastmaas.com`, captura mic, renderiza avatar
6. Eventos vêm pelo callback `onData(EventMessage)` (mesmo shape do canal WebSocket)
7. Enviar texto: `instance.sendCommand({ type: "send_message", data: { text, role: "user", trigger_response: true } })`

### Fluxo WebSocket (CLI)
1. `POST /public/agents/{id}/connections` com `channelType: "websocket"` → `{ token, connection.id }`
2. `token` é base64 de JSON `{ url, token, connection, expiresAt }`
3. Conecta `new WebSocket(decoded.url)` — a URL já carrega `?token=...` no query string
4. Envia `{ type: "send_message", data: { text, role: "user", trigger_response: true } }`
5. Recebe `{ event: "message_received", data: { message: { role, action, content } } }`

---

## Reusar em outros projetos

Este projeto é desenhado em três blocos independentes que você pode copiar isolados:

### Bloco 1 — Setup one-shot (qualquer projeto Node)

Você precisa **uma vez** criar um Companion + Agent e guardar os IDs. Copie `setup.js` ou faça via curl:

```bash
export NAPSTER_API_KEY=Napster_aXz...

# Pegue um companion stock pronto (status=completed)
COMPANION_ID=$(curl -s "https://companion-api.napster.com/public/companions/napster-stock?search=assistant&pageSize=1" \
  -H "X-Api-Key: $NAPSTER_API_KEY" | jq -r .items[0].id)

# Crie um agent com a persona via providerSettings.instructions
AGENT_ID=$(curl -sX POST "https://companion-api.napster.com/public/agents" \
  -H "X-Api-Key: $NAPSTER_API_KEY" -H "Content-Type: application/json" \
  -d "{
    \"companionId\": \"$COMPANION_ID\",
    \"voiceId\": \"alloy\",
    \"language\": \"Portuguese\",
    \"providerSettings\": {
      \"temperature\": 0.6,
      \"instructions\": \"Você é uma assistente em PT-BR. Frases curtas. Não invente.\"
    }
  }" | jq -r .id)

echo $AGENT_ID   # guarde no seu .env / secret store
```

Guarde `AGENT_ID` em segredo do app (ele identifica a config do bot, não é dado sensível, mas trate como configuração).

### Bloco 2 — Endpoint de mint de token (qualquer backend)

A única coisa que o backend precisa fazer é proxiar `/api/token` → Napster, blindando a key. Em Node/Express:

```js
// minimal-token-server.js
import "dotenv/config";
import express from "express";
const app = express();

app.post("/api/token", async (req, res) => {
  const r = await fetch(
    `https://companion-api.napster.com/public/agents/${process.env.AGENT_ID}/connections`,
    {
      method: "POST",
      headers: {
        "X-Api-Key": process.env.NAPSTER_API_KEY,   // ← SÓ AQUI
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        channelType: "webrtc",                       // ou "websocket"
        externalClientId: req.body.userId,           // 1-32 chars [A-Za-z0-9_-]
      }),
    }
  );
  const body = await r.json();
  res.status(r.status).json({
    token: body.token,
    sessionId: body.connection?.id,
  });
});

app.listen(3000);
```

Em outras stacks o padrão é idêntico — Python (`requests`), Go (`net/http`), PHP (`curl`). A regra é:
- **Server-side**: header `X-Api-Key: $NAPSTER_API_KEY`
- **Client-side**: recebe só o `token` opaco e o `sessionId`

### Bloco 3 — Cliente WebRTC (qualquer página HTML / React / Vue / Angular)

**Vanilla (script tag, zero build):**
```html
<div id="avatar-container" style="width:480px;height:360px"></div>

<script src="https://cdn.jsdelivr.net/npm/@touchcastllc/napster-companion-api@latest/lib/index.standalone.js"></script>
<script type="module">
  const { token } = await fetch("/api/token", { method: "POST" }).then(r => r.json());

  // ATENÇÃO: o global é window.napsterCompanionApiSDK
  // (a doc oficial typa errado como "NapsterCompanionApiSdk")
  const sdk = window.napsterCompanionApiSDK;

  const instance = await sdk.init(token, {
    mountContainer: "#avatar-container",
    avatarStyle: { view: "rectangle" },     // ou "round" / "silhouette"
    features: { waveform: { enabled: true } },
    onAvatarReady: () => console.log("avatar pronto"),
    onData: (msg) => {
      // msg = { event, data }
      // - event: "message_received" | "avatar_state_changed" | "talk_state_changed" | "function_implicitly_called" | ...
      // - data.message.{role, action, content} quando event === "message_received"
      console.log("evento:", msg);
    },
    onError: (err) => console.error(err),
  });

  // Enviar texto
  instance.sendCommand({
    type: "send_message",
    data: { text: "Olá", role: "user", trigger_response: true },
  });

  // Voz já funciona sozinha: o SDK captura o mic, manda pra Napster, recebe e toca o áudio do agent.

  // Outros métodos úteis:
  // instance.muteAudio() / instance.unmuteAudio() / instance.isAudioMuted
  // instance.setAudioVolume(0..1)
  // instance.setPosition("center" | "bottom-right" | ...)
  // instance.destroy()
</script>
```

**React (com bundler):**
```bash
npm install @touchcastllc/napster-companion-api @reduxjs/toolkit
```
```jsx
import { useEffect, useRef } from "react";
import { NapsterCompanionApiSdk } from "@touchcastllc/napster-companion-api";
import "@touchcastllc/napster-companion-api/styles";

export function Companion() {
  const containerRef = useRef(null);
  const instanceRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { token } = await fetch("/api/token", { method: "POST" }).then(r => r.json());
      if (cancelled || !containerRef.current) return;

      instanceRef.current = await NapsterCompanionApiSdk.init(token, {
        mountContainer: containerRef.current,
        avatarStyle: { view: "rectangle" },
        onData: (msg) => { /* ... */ },
      });
    })();
    return () => {
      cancelled = true;
      instanceRef.current?.destroy();
    };
  }, []);

  return <div ref={containerRef} style={{ width: "100%", height: 360 }} />;
}
```

> No import ESM o nome é `NapsterCompanionApiSdk` (camelCase). No global UMD do bundle standalone é `napsterCompanionApiSDK` (lowercase n, SDK em caps). Os dois apontam pra mesma instância — escolha pela forma de carregamento.

### Checklist para portar este código

| Coisa | Onde mexer |
| --- | --- |
| Trocar a persona / idioma | `providerSettings.instructions` + `language` do agent (em `setup.js` ou na criação manual) |
| Trocar a voz | `voiceId` (alloy, echo, shimmer, …) na criação do agent |
| Mudar o avatar | Outro `companionId` (stock ou custom — espere `status: completed`) |
| Adicionar Knowledge Base (RAG) | `POST /public/knowledge-bases` + `knowledgeBaseId` no agent |
| Adicionar FAQ exato | `POST /public/faqs` + `faqCollections: [...]` no agent |
| Adicionar Functions/Tools | `POST /public/functions` + `functions: [...]` no agent; handler implícito via `onData` evento `function_implicitly_called` |
| Memória do usuário | Mesmo `externalClientId` em toda conexão pro mesmo usuário (regex `^[A-Za-z0-9_-]{1,32}$`, então hashe UUIDs/emails) |

---

## Divergências docs ↔ wire format

Encontradas testando na prática — provavelmente também válidas em outros usos:

- `message_received` aninha o conteúdo em `data.message.*`, não em `data.*` direto.
- O bearer field dentro do token base64 decodificado se chama `token`, não `authToken`. A URL também já tem `?token=...` embutido (no canal WebSocket).
- Companions custom não ficam imediatamente utilizáveis (`status: pending`) — use stock.
- Bundle UMD standalone expõe `window.napsterCompanionApiSDK` (lowercase n, SDK em caps), não `NapsterCompanionApiSdk` como dizem os exemplos da doc.

## Notas finais

- API key fica só no `.env`/secret store do servidor. Nunca embarque em browser/mobile.
- Comandos suportados via `sendCommand` no SDK browser: `send_message`, `cancel`, `set_settings`, `start_video`, `stop_video`.
- Para Knowledge Base / FAQ / Functions / SIP / Sessions, veja `napster_API.md` no repositório original.
- Custo (FAQ Napster): customer-hosted Azure ~ $0.01/min, Napster-hosted ~ $0.058/min, faturado via Azure Marketplace.
