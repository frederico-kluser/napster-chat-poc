# Napster Omniagent — Chat POC

Dois POCs contra a [Napster Omniagent API](https://developers.napster.com/docs):

1. **CLI text chat** (canal WebSocket) — `npm run chat`
2. **Browser chat com avatar em vídeo + voz em tempo real** (canal WebRTC) — `npm run web`

Ambos compartilham o mesmo Companion + Agent (criados uma vez via `npm run setup`).

## Estrutura

```
napster-chat-poc/
├── setup.js         # cria Companion (stock) + Agent, grava IDs no .env
├── chat.js          # CLI WebSocket text chat
├── server.js        # Backend Express que minta tokens WebRTC pro browser
├── public/
│   └── index.html   # UI WebRTC: avatar (vídeo + voz) + transcrição de chat
├── test-once.js     # smoke test do WS (mint → conectar → 1 mensagem → sair)
└── .env             # API key + IDs (gerados pelo setup)
```

## Como rodar

```bash
cd /home/ondokai/Projects/napster-chat-poc
npm install
npm run setup    # cria Companion + Agent (1ª vez)

# Opção A — CLI text chat
npm run chat

# Opção B — Browser video+voice chat (WebRTC)
npm run web
# abre http://localhost:3000
```

### Browser POC (`npm run web`)

- Carrega `@touchcastllc/napster-companion-api` v1.0.0-alpha.47 do CDN jsDelivr.
- Mounts the avatar (`Sophia Ramirez`, view rectangle) à esquerda.
- À direita: transcrição (deltas + completed) + caixa de texto.
- Microfone do navegador é capturado automaticamente pelo SDK — pode **falar** que o agente ouve, responde em PT-BR com voz + lip sync.
- Texto pode ser enviado pela caixa também (via `sendCommand({ type: "send_message", data: { ... } })`).
- Botão de Mute controla só o output de áudio.

## Como funciona

### Build order obrigatório
```
Companion → Agent → Connection (token de sessão)
```
- Companions **custom** ficam `status: pending` enquanto o pipeline de avatar roda — conexões falham com `ConnectionCreationFailed` até estar `completed`. Por isso o setup pega um **stock companion** (`/public/companions/napster-stock?search=assistant`) e injeta a persona em PT-BR via `providerSettings.instructions` no agent.
- Agent é reusado entre as duas variantes do POC. Mesmo `EXTERNAL_CLIENT_ID` ⇒ memória entre sessões.

### Fluxo do canal WebRTC
1. Browser → `POST /api/token` (nosso server)
2. Server → `POST /public/agents/{id}/connections` com `channelType: "webrtc"` (header `X-Api-Key` só aqui)
3. Server devolve o `token` opaco pro browser
4. Browser: `NapsterCompanionApiSdk.init(token, { mountContainer, avatarStyle, onData, ... })`
5. SDK negocia WebRTC com `wss://avatar-signaling.touchcastmaas.com`, captura mic, renderiza avatar
6. Eventos vêm pelo callback `onData(EventMessage)` (mesmo shape do canal WebSocket)
7. Enviar texto: `instance.sendCommand({ type: "send_message", data: { text, role: "user", trigger_response: true } })`

### Fluxo do canal WebSocket (CLI)
1. `POST /public/agents/{id}/connections` com `channelType: "websocket"` → `{ token, connection.id }`
2. `token` é base64 de JSON `{ url, token, connection, expiresAt }`
3. Conecta `new WebSocket(decoded.url)` — a URL já carrega `?token=...` no query string
4. Envia `{ type: "send_message", data: { text, role: "user", trigger_response: true } }`
5. Recebe `{ event: "message_received", data: { message: { role, action, content } } }`

## Divergências docs ↔ wire format

- `message_received` aninha o conteúdo em `data.message.*`, não em `data.*` direto como nas docs.
- O bearer field dentro do token decodificado se chama `token`, não `authToken`. A URL também já tem `?token=...` embutido.
- Companions custom não ficam imediatamente utilizáveis (`status: pending`) — use stock.

## Notas

- `NAPSTER_API_KEY` fica só no `.env` (`.gitignore` já exclui).
- O SDK browser também aceita comandos `cancel`, `set_settings`, `start_video`, `stop_video` via `sendCommand`.
- Para Knowledge Base / FAQ / Functions / SIP, ver doc `napster_API.md` original.
