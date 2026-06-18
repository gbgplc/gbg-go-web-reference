# GBG Go Web Reference

A complete, runnable reference integration of the GBG Go identity
verification journey in a web app using the **GBGBridge Web SDK**.

This project demonstrates:

- Obtaining a journey URL from your backend using the GBG Go Core SDK
- Loading the journey in an iframe with the GBGBridge Web SDK
- Handling native capability requests (camera, analytics, etc.) with stub
  handlers
- The full communication flow between the web journey and the host page

## Prerequisites

- **Node.js 18+** (server + web app)
- **A modern browser** (Chrome 110+, Firefox 110+, Safari 16.4+ — anything
  that supports the iframe `sandbox` + structured-clone postMessage APIs)
- **GBG Go account** with API credentials (client ID, client secret,
  username, password)

## Quick Start

### 1. Clone the repository

```bash
git clone https://github.com/gbgplc/gbg-go-web-reference.git
cd gbg-go-web-reference
```

### 2. Set up the companion server

```bash
cd server
npm install
cp .env.example .env
# Edit .env with your GBG Go API credentials
```

### 3. Start the server

```bash
node index.mjs
# Server starts at http://localhost:3000
```

### 4. Install + start the web app

In another terminal:

```bash
cd app
npm install
npm run dev
# App starts at http://localhost:3001
```

### 5. Open in your browser

Open <http://localhost:3001/>. The app fetches a journey URL from the
companion server, mounts it in an iframe, and the GBGBridge SDK begins
exchanging messages with the journey.

## Project Structure

```
gbg-go-web-reference/
├── server/                         # Companion Node.js server
│   ├── index.mjs                   # Express server using @gbg/go-core
│   ├── .env.example                # Credential template
│   ├── package.json
│   └── README.md                   # Server setup guide
│
├── packages/                       # Local copies of the SDK (see "Switching
│   │                               #   to Published SDK" below)
│   ├── bridge-sdk/                 # @gbg/go-bridge-web (zero-dep TS core)
│   └── bridge-sdk-react/           # @gbg/go-bridge-web-react (Provider + 4 hooks)
│
├── app/                            # React web app
│   ├── src/main.tsx                # BridgeHostProvider + hooks wiring
│   ├── index.html
│   ├── vite.config.ts              # Dev server at :3001, proxies /api → :3000
│   └── package.json
│
├── README.md
├── LICENSE
└── .gitignore
```

## How It Works

```
┌──────────────┐       ┌──────────────┐       ┌──────────────┐
│   Web App    │──1──▸ │  Companion   │──2──▸ │ GBG Go Core  │
│              │       │   Server     │       │    SDK       │
│              │◂──4── │              │◂──3── │              │
└──────┬───────┘       └──────────────┘       └──────────────┘
       │
       │ 5. Load journey URL in iframe (BridgeHost + BridgeHostProvider)
       ▼
┌──────────────┐
│  Web Journey │──6──▸ Requests native capabilities (camera, analytics, etc.)
│  (iframe)    │◂──7── Receives capture results from registered handlers
└──────────────┘
```

1. The web app calls the companion server to start a journey
2. The server uses `@gbg/go-core` to create a session
3. The Core SDK returns an instance ID and journey URL
4. The server returns the URL to the web app
5. The app loads the URL in an iframe wrapped by `BridgeHostProvider`
6. The web journey requests native capabilities via the bridge protocol
7. The app's `useBridgeCapability(...)` handlers return results

## Bridge integration cheat-sheet

If you copy this app's wiring into your own host, the load-bearing pieces
are:

1. **Static capability map at construction time** so `capability.query`
   responses include accurate `supported`/`version` for each capability.
2. **`BridgeHostProvider iframe={iframeEl}`** — the provider handles the
   iframe-ref-is-null race internally. Use a state setter as the ref
   callback (`useState<HTMLIFrameElement | null>(null)`), don't use
   `useRef`, otherwise the provider's effect won't re-run when the iframe
   mounts.
3. **Derive `allowedOrigins` from the returned `journeyUrl`** —
   `new URL(journeyUrl).origin`. The host-side SDK validates both inbound
   AND outbound postMessage against this list.
4. **`sandbox="allow-scripts allow-same-origin allow-forms"`** — the
   journey app needs same-origin to use its own storage and dev-tooling.
   The documented "sandbox escape" only applies when parent and iframe
   share origin; here they are cross-origin (different ports in dev,
   different domains in prod), so the sandbox is intact.
5. **`?targetOrigin=${window.location.origin}`** appended to the iframe
   src so the iframe-side bridge knows where to send responses.

## Build for production

```bash
cd app
npm run build
# Output in app/dist/
```

The static output can be served by any HTTP server. The companion server
must be reachable at the path the app's `fetch('/api/journey/start')`
targets — in production you'd serve both behind the same origin, or
adjust `vite.config.ts` proxy + CORS in `server/index.mjs` accordingly.

## Switching to the Published SDK

This reference ships the GBGBridge Web SDK source under `packages/` as a
**local-package fallback** (matching the iOS reference's
`Packages/GBGBridge/` pattern). When `@gbg/go-bridge-web` and
`@gbg/go-bridge-web-react` are published to public npm:

1. In `app/package.json`, change:
   ```diff
   - "@gbg/go-bridge-web": "file:../packages/bridge-sdk",
   - "@gbg/go-bridge-web-react": "file:../packages/bridge-sdk-react",
   + "@gbg/go-bridge-web": "^0.1.0",
   + "@gbg/go-bridge-web-react": "^0.1.0",
   ```
2. Delete the `packages/` directory.
3. Reinstall: `cd app && npm install`.

The SDK's public API is identical between the local copy and the published
package, so no code changes are required.

## Next Steps

- **GBGBridge Web SDK** — Full SDK reference (link to public docs once
  published)
- **iOS Reference** — [`gbg-go-ios-reference`](https://github.com/gbgplc/gbg-go-ios-reference)
- **Android Reference** — [`gbg-go-android-reference`](https://github.com/gbgplc/gbg-go-android-reference)

## License

MIT — see [LICENSE](LICENSE).
