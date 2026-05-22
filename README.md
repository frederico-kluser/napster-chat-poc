# Napster Omniagent — Chat POC

POC mínimo de chat em CLI usando o canal **WebSocket** da [Napster Omniagent API](https://developers.napster.com/docs). Texto apenas — frames de áudio do agente são descartados.

## Estrutura

- `setup.js` — cria um Companion + Agent (uma vez) e grava os IDs no `.env`.
- `chat.js` — abre uma sessão WebSocket, troca mensagens por linha de comando.
- `.env` — credenciais e IDs.

## Como rodar

```bash
cd /home/ondokai/Projects/napster-chat-poc
npm install
npm run setup   # cria Companion + Agent (1 vez)
npm run chat    # abre o chat
```

Saída esperada do chat:
```
Minting session token...
Session id: sess_xxx
Connecting to wss://... ...
Connected. Type a message and press enter. Ctrl+C to quit.

you> oi
agent> Olá! Como posso ajudar?
you>
```

## Notas

- O canal WebSocket da Napster é nominalmente áudio-only (PCM 16-bit 16 kHz mono), mas aceita os comandos `send_message` (texto) e devolve respostas via `message_received` — é o que usamos aqui. Os eventos `audio_received` são ignorados.
- Memória entre sessões é chaveada por `(companion, externalClientId)`. Mantenha o mesmo `EXTERNAL_CLIENT_ID` para continuidade.
- A chave de API está em `.env` (não vai para o cliente).
- Defina `DEBUG=1` antes de `npm run chat` para imprimir eventos não tratados.

## Limites do POC

- Não envia áudio (sem mic, sem TTS de volta).
- Não usa Knowledge Base, FAQ ou Functions — apenas o companion + persona.
- Não tem UI web — é CLI puro.
