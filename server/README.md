# GBG Go Web Reference — Companion Server

A minimal Express server that demonstrates how to create journey sessions
using the **GBG Go Core SDK** (`@gbg/go-core`). The web reference app calls
this server to obtain a journey URL, which it then loads in an iframe.

## Setup

```bash
npm install
cp .env.example .env
# Edit .env with your GBG Go API credentials
node index.mjs
# Server starts at http://localhost:3000
```

## Environment variables

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `GO_CLIENT_ID` | Yes | — | OAuth client ID from your GBG Go account |
| `GO_CLIENT_SECRET` | Yes | — | OAuth client secret |
| `GO_USERNAME` | Yes | — | API user |
| `GO_PASSWORD` | Yes | — | API password |
| `GO_RESOURCE_ID` | Yes | — | Default journey resource (overridable per request) |
| `GO_SERVER_IDX` | No | `0` | `0` = EU, `1` = US, `2` = AU |
| `GO_SERVER_URL` | No | unset | Override regional selection with a custom Captain URL (e.g. non-prod) |
| `PORT` | No | `3000` | Server listen port |
| `ALLOWED_ORIGINS` | No | `http://localhost:3001` | Comma-separated CORS allowlist (the web frontend's URL) |

## Endpoints

### `GET /`

Server status — includes whether startup authentication succeeded.

```json
{
  "service": "gbg-go-web-reference-server",
  "status": "running",
  "region": "EU",
  "authenticated": true
}
```

### `GET /health`

Liveness probe.

```json
{ "ok": true }
```

### `POST /api/journey/start`

Creates a new journey session. The four steps below run server-side using
the `@gbg/go-core` SDK; the response gives the web app everything it needs
to mount the iframe.

**Request body** (all fields optional):

```json
{
  "resourceId": "a4c68509c24789888eb466@latest"
}
```

**Response**:

```json
{
  "instanceId": "PiIuACmx8Q8R7qPnAkLAqBAT",
  "journeyUrl": "https://...",
  "expiresIn": 120
}
```

Note: `connectToken` (the device bearer credential) is deliberately not
returned to the browser — the browser has no use for it, and keeping it
server-side avoids needless credential exposure.

**What it does internally**:

1. `client.journeys.start({ resourceId, context })` — create the journey
2. `client.devices.add({ instanceId, scope: ["any"] })` — register a device
3. `client.devices.connect({...})` — obtain the end-user token
4. `unauthenticatedClient.interactions.fetch({...})` — validate the session

## Failure modes

- **Server starts but `/api/journey/start` returns 503** — startup
  authentication failed. Check `GO_CLIENT_ID/SECRET/USERNAME/PASSWORD` in
  `.env`, then restart.
- **`/api/journey/start` returns 500** — the GBG Go API call failed. Full
  details (SDK error class, HTTP status, body) are printed to the server
  logs; the client response is a generic error to avoid leaking SDK-internal
  detail to the browser.

## Functional parity with iOS / Android reference servers

This server is functionally equivalent to the companion servers in
[`gbg-go-ios-reference`](https://github.com/gbgplc/gbg-go-ios-reference) and
[`gbg-go-android-reference`](https://github.com/gbgplc/gbg-go-android-reference).
Web-appropriate differences: `scope: ["any"]` instead of `["mobile"]`, and
`deviceName: "Web Reference App"` so the device audit trail on the GBG side
reflects which host produced the session.
