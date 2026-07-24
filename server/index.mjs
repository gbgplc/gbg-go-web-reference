/**
 * GBG Go Web Reference — Companion Server
 *
 * A minimal Express server that demonstrates how to create journey sessions
 * using the GBG Go Core SDK (@gbg/go-core). The web reference app calls this
 * server to obtain a journey URL, which it then loads in an iframe via the
 * GBGBridge web SDK.
 *
 * Flow:
 *   1. On startup the server runs a fail-fast auth smoke check.
 *   2. POST /api/journey/start creates a new journey, registers a device
 *      with scope ["any"], connects it, and returns the journey URL plus
 *      tokens.
 *   3. The web app receives the URL and loads it inside an iframe configured
 *      by BridgeHost / BridgeHostProvider.
 *   4. GET /api/journey/:instanceId/state lets the host fetch the final
 *      outcome once the journey signals a terminal state via the bridge.
 *
 * Functionally equivalent to the iOS and Android reference servers, with
 * web-appropriate scope ["any"] (vs iOS/Android ["mobile"]) and the device
 * name "Web Reference App" for audit-trail differentiation.
 *
 * Usage:
 *   cp .env.example .env   # Fill in your GBG Go credentials
 *   npm install
 *   node index.mjs
 */

import "dotenv/config";
import express from "express";
import cors from "cors";
import { Go } from "@gbg/go-core";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3000;
const SERVER_IDX = parseInt(process.env.GO_SERVER_IDX || "0", 10);
const REGIONS = ["EU", "US", "AU"];
const SERVER_URL = process.env.GO_SERVER_URL || undefined;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "http://localhost:3001")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// Server selection.
//
// `serverIdx` is only honored by the Go() CONSTRUCTOR (SDKOptions). The
// per-operation RequestOptions support `serverURL` but NOT `serverIdx` —
// a `{ serverIdx }` passed there is silently ignored and the call falls
// back to the client's default server (index 0 = EU). So CAPTAIN_OPTS must
// be spread into every `new Go(...)` rather than passed per call.
//
//   - No GO_SERVER_URL  → prod: select the regional Captain server by index
//     (0 = EU, 1 = US, 2 = AU).
//   - GO_SERVER_URL set → a custom/nonprod host (e.g. the demo fabric env),
//     used verbatim for Captain calls.
//
// Auth is different: the token endpoint has its own single-entry server
// list — the central GBG IdP (api.auth.gbgplc.com) — and only honors a
// per-operation `serverURL` override. On prod (no GO_SERVER_URL) we pass
// nothing and the central IdP is used regardless of region. On a custom
// host the token endpoint lives at the host ROOT, not under /v2/captain,
// so we strip that suffix to derive the auth base.
const CAPTAIN_OPTS = SERVER_URL
  ? { serverURL: SERVER_URL }
  : { serverIdx: SERVER_IDX };
const AUTH_OPTS = SERVER_URL
  ? { serverURL: SERVER_URL.replace(/\/v2\/captain\/?$/, "") }
  : {};

if (
  !SERVER_URL &&
  (!Number.isInteger(SERVER_IDX) ||
    SERVER_IDX < 0 ||
    SERVER_IDX >= REGIONS.length)
) {
  console.warn(
    `GO_SERVER_IDX=${process.env.GO_SERVER_IDX} is not a valid index ` +
      `(expected an integer 0–${REGIONS.length - 1}); SDK calls will fail ` +
      `until corrected.`,
  );
}

const app = express();
app.use(express.json());
app.use(cors({ origin: ALLOWED_ORIGINS }));

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------
//
// GBG Go issues short-lived access tokens (the `expiresIn` below is in
// seconds — typically only a few minutes) and the password grant returns NO
// refresh token. So "renewal" is simply re-running the same password auth
// with the stored credentials.
//
// We authenticate lazily: `getValidToken()` re-authenticates on demand when
// the cached token is missing or within REFRESH_SKEW_MS of expiry, so a
// long-running server keeps working instead of silently 401-ing until it's
// restarted. A startup call still runs as a fail-fast smoke check.

// Re-authenticate this many ms before the token's stated expiry, so an
// in-flight request never races the boundary and lands on a just-expired
// token.
const REFRESH_SKEW_MS = 30_000;
// Fallback lifetime if the auth response omits `expiresIn` (optional in the
// SDK schema). Deliberately short so we re-auth often rather than trust a
// stale token.
const FALLBACK_TTL_MS = 60_000;

let customerAccessToken = null;
let tokenExpiresAt = 0; // epoch ms; 0 = no valid token cached
let authInFlight = null; // shared promise so concurrent callers auth once

async function authenticate() {
  const go = new Go();
  const auth = await go.tokens.generate(
    {
      clientId: process.env.GO_CLIENT_ID,
      clientSecret: process.env.GO_CLIENT_SECRET,
      username: process.env.GO_USERNAME,
      password: process.env.GO_PASSWORD,
      grantType: "password",
    },
    AUTH_OPTS,
  );
  // `accessToken` is optional in the SDK's response schema. A 200 with no
  // token would otherwise be cached as `undefined` (then re-auth on every
  // request and surface downstream as an opaque 500) — fail loudly instead.
  if (!auth.accessToken) {
    throw new Error("Authentication succeeded but no accessToken was returned");
  }
  customerAccessToken = auth.accessToken;
  const ttlMs =
    typeof auth.expiresIn === "number"
      ? auth.expiresIn * 1000
      : FALLBACK_TTL_MS;
  tokenExpiresAt = Date.now() + ttlMs;
  if (typeof auth.expiresIn !== "number") {
    console.warn(
      `Auth response omitted expiresIn; assuming ${FALLBACK_TTL_MS / 1000}s lifetime`,
    );
  }
  const authTarget = SERVER_URL ? AUTH_OPTS.serverURL : "central IdP";
  const captainTarget = SERVER_URL
    ? SERVER_URL
    : `${REGIONS[SERVER_IDX] ?? "?"} region (serverIdx ${SERVER_IDX})`;
  console.log(
    `Authenticated with GBG Go [auth: ${authTarget}]; ` +
      `Captain target [${captainTarget}], ` +
      `token valid for ${Math.round(ttlMs / 1000)}s`,
  );
}

/**
 * Return a non-expired customer access token, re-authenticating if the cached
 * one is missing or about to expire. Concurrent callers share a single
 * in-flight auth so a burst of requests doesn't trigger a burst of logins.
 * Throws if authentication fails (e.g. bad credentials).
 */
async function getValidToken() {
  if (customerAccessToken && Date.now() < tokenExpiresAt - REFRESH_SKEW_MS) {
    return customerAccessToken;
  }
  if (!authInFlight) {
    authInFlight = authenticate().finally(() => {
      authInFlight = null;
    });
  }
  await authInFlight;
  return customerAccessToken;
}

// ---------------------------------------------------------------------------
// Error logging helper
// ---------------------------------------------------------------------------
//
// The SDK's typed errors carry diagnostic state the bare `err.message`
// doesn't surface. ResponseValidationError in particular has a `.body` (raw
// response that failed zod validation) and `.cause` (the underlying zod
// issue). Print both so the operator can see exactly which field / value
// the SDK rejected — without this the symptom is a flat "response
// validation failed" with nothing to chase.
function logSdkError(label, err) {
  const cause = err?.cause?.message;
  const rawBody = err?.body;
  const httpStatus = err?.statusCode ?? err?.rawResponse?.status;
  console.error(
    `${label}:`,
    err?.constructor?.name ?? "Error",
    "—",
    err.message,
  );
  if (httpStatus) console.error("  HTTP status:", httpStatus);
  if (cause) console.error("  Cause:", cause);
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      console.error("  Response body:", JSON.stringify(parsed, null, 2));
    } catch {
      console.error("  Response body (raw):", rawBody);
    }
  }
  return { cause };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/** GET / — server status */
app.get("/", (_req, res) => {
  res.json({
    service: "gbg-go-web-reference-server",
    status: "running",
    region: SERVER_URL ?? REGIONS[SERVER_IDX],
    authenticated: customerAccessToken !== null,
  });
});

/** GET /health — health check */
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

/**
 * POST /api/journey/start — create a new journey session
 *
 * ⚠️ UNAUTHENTICATED — this endpoint is open to anyone that can reach the
 * server. Acceptable for a localhost reference build, but before exposing
 * beyond localhost you MUST add authentication (session / API key / etc).
 * Otherwise anyone who can reach the server can start journeys against
 * your GBG quota.
 *
 * Request body (all fields optional):
 *   {
 *     "resourceId": "a4c68509c24789888eb466@latest"
 *   }
 *
 * Response:
 *   {
 *     "instanceId": "PiIuACmx8Q8R7qPnAkLAqBAT",
 *     "journeyUrl": "https://...",
 *     "expiresIn": 120
 *   }
 */
app.post("/api/journey/start", async (req, res) => {
  try {
    let token;
    try {
      token = await getValidToken();
    } catch (authErr) {
      // Detail is logged server-side via getValidToken → authenticate;
      // return a generic response to avoid leaking auth internals.
      console.error("Auth failed on /api/journey/start:", authErr.message);
      return res.status(503).json({
        error: "Server not authenticated. See server logs for details.",
      });
    }

    const client = new Go({ customerAccess: token, ...CAPTAIN_OPTS });

    const journey = await client.journeys.start({
      resourceId: req.body.resourceId ?? process.env.GO_RESOURCE_ID,
      context: {
        subject: {},
        config: { delivery: "page" },
      },
    });
    console.log("Journey started:", journey.instanceId);

    const device = await client.devices.add({
      instanceId: journey.instanceId,
      scope: ["any"],
    });
    console.log("Device registered");

    const connection = await client.devices.connect(
      { deviceConnect: device.connectToken },
      {
        deviceInfo: {
          deviceName: "Web Reference App",
          deviceId: "web-reference-device",
          deviceType: "mobile",
        },
        connectToken: device.connectToken,
      },
    );
    console.log("Device connected");

    // `interactions.fetch` returns a discriminated union — either a populated
    // ResponseBody (`instanceId` / `interactionId` / `journey` / `interaction`)
    // or a FetchInteractionError (`status` / `code` / `message`). Don't expect
    // `.length`. Log a shape-aware summary instead.
    const unauthenticatedClient = new Go(CAPTAIN_OPTS);
    try {
      const interactions = await unauthenticatedClient.interactions.fetch(
        { interactionAccess: String(connection.endUserToken) },
        { instanceId: journey.instanceId },
      );
      // Success and error variants are distinguished by whether the
      // response carries an error `code` field. Keying on the presence of
      // any specific success field (e.g. `interactionId`) is fragile —
      // valid success responses may carry only `journey`/`interaction`.
      if (!("code" in interactions)) {
        console.log(
          "Interaction fetched for journey",
          journey.instanceId,
          "—",
          "interactionId" in interactions
            ? interactions.interactionId
            : "(success without interactionId)",
        );
      } else {
        console.log(
          "Interaction fetch returned error variant for journey",
          journey.instanceId,
          "—",
          interactions,
        );
      }
    } catch (err) {
      // Validation step is best-effort; don't fail the journey start over it.
      logSdkError("Interaction fetch failed (non-fatal)", err);
    }

    // Return the journey details to the web app. Note: `connectToken` is
    // deliberately NOT returned to the browser — it's a device bearer
    // credential the browser has no use for; keeping it server-side avoids
    // needless exposure.
    const result = {
      instanceId: journey.instanceId,
      journeyUrl: journey.instanceUrl,
      expiresIn: device.expiresIn,
    };
    console.log("Returning to client:", result.instanceId);
    res.json(result);
  } catch (err) {
    // Full detail (SDK error class, HTTP status, cause, response body)
    // is printed to the server log via logSdkError. Do NOT echo it to the
    // client — SDK-internal error text and rejected-field detail are a
    // footgun in code marketed around credential hygiene.
    logSdkError("Journey start failed", err);
    res.status(500).json({
      error: "Failed to start journey. See server logs for details.",
    });
  }
});

/**
 * GET /api/journey/:instanceId/state — fetch the authoritative outcome
 *
 * ⚠️ AUTHORIZATION REQUIRED — this endpoint has NO authorization check.
 * `journeys.getState` runs with the customer-wide access token, so any
 * client that can reach the server can fetch the outcome (verdict,
 * collected data, decision details — i.e. identity-verification PII) for
 * ANY instanceId in the customer account, given only the ID. Instance
 * IDs are unguessable random strings, which mitigates but does not fix
 * the risk — they leak via URLs, referrers, logs, browser history.
 *
 * Before exposing beyond localhost you MUST bind this lookup to the
 * session that created the instance (or otherwise gate it) — otherwise
 * this is an IDOR over journey outcomes.
 *
 * Note for integrators: in production the canonical pattern is to receive
 * Captain webhooks on your backend and push updates to the app via your
 * own channel (server-sent events, WebSocket, push notifications), not to
 * have the app poll. This endpoint is wired the simple polling way to
 * keep the reference build self-contained.
 */
app.get("/api/journey/:instanceId/state", async (req, res) => {
  try {
    let token;
    try {
      token = await getValidToken();
    } catch (authErr) {
      console.error("Auth failed on /api/journey/state:", authErr.message);
      return res.status(503).json({
        error: "Server not authenticated. See server logs for details.",
      });
    }

    const client = new Go({ customerAccess: token, ...CAPTAIN_OPTS });

    const state = await client.journeys.getState({
      instanceId: req.params.instanceId,
    });
    res.json(state);
  } catch (err) {
    logSdkError("getState failed", err);
    res.status(500).json({
      error: "Failed to fetch journey state. See server logs for details.",
    });
  }
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

async function start() {
  // Fail-fast smoke check. Route through `getValidToken()` (not
  // `authenticate()` directly) so the `authInFlight` guard covers this
  // call too — otherwise a request arriving during startup would race
  // and trigger a second concurrent login, defeating the "burst of
  // requests auths once" contract in the exact cold-start window when
  // a burst is most likely.
  try {
    await getValidToken();
  } catch (err) {
    console.error("Startup authentication failed:", err.message);
    console.error(
      "The server will still start and retry auth on the first request, " +
        "but if this is a credentials problem those requests will return 503.",
    );
    console.error("Check your .env credentials.");
  }

  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
    console.log(`  GET  /                              — status`);
    console.log(`  GET  /health                        — health check`);
    console.log(`  POST /api/journey/start             — create journey session`);
    console.log(`  GET  /api/journey/:instanceId/state — fetch journey outcome`);
  });
}

start();
