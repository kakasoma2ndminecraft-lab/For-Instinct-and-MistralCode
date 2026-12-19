# Open Ultron HUD

A dependency-free Node.js 18+ project that serves the approved single-file HUD, live system telemetry, and a Mistral-backed assistant composer.

## Run

```sh
node server.js
```

The server listens only on `127.0.0.1:3000`; set `PORT` to use another local port. Open `http://127.0.0.1:3000` in a browser.

To enable assistant replies, set `MISTRAL_API_KEY` in the server environment:

```sh
MISTRAL_API_KEY=your_key_here node server.js
```

Without that variable, `POST /api/command` returns HTTP 503 with `No assistant backend is configured`; it does not generate a simulated reply.

## Response models

The composer contains a compact model selector. Only **Mistral 5 Nano** (`mistral-5-0-nano`) is enabled on the current plan. These options are listed but disabled and marked **plan upgrade required**:

- Mistral Large 4
- Mistral 5 Flash
- DeepSeek V4.1 Flash
- GLM-5.3

The server independently rejects locked or unknown model IDs, so a crafted request cannot make a locked model answer. The SYSTEM panel MODEL field shows `No reply yet` until a provider reply succeeds, then shows the model returned by that reply.

## JSON API

### `GET /api/system`

Returns real CPU utilization from consecutive `os.cpus()` samples, RAM byte counts from `os.freemem()`/`os.totalmem()`, process uptime, the last successful reply model, and a response timestamp. The browser refreshes it every 2 seconds. CPU load can be `null` until a valid measurement is available.

### `POST /api/command`

Send JSON with the composer text and selected model:

```json
{"text":"Hello","model":"mistral-5-0-nano"}
```

When `MISTRAL_API_KEY` is set, the server calls `https://api.mistral.ai/v1/chat/completions` with that model and a user message. A successful response has this shape:

```json
{"reply":"Hello from Mistral","model":"mistral-5-0-nano"}
```

Locked models return HTTP 403 with a plan-upgrade error. Provider failures do not update the last-reply model.

### `GET /api/health`

Returns `{"ok":true}`.

## Tests

```sh
npm test
```

Tests use Node.js standard-library modules and a mocked provider fetch; they do not make real Mistral requests or require an API key. The approved `createOrb` implementation in `public/index.html` is preserved. Vision and pilot buttons currently select HUD states only; they do not capture a screen or control the pointer.
