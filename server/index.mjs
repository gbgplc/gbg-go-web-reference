/**
 * GBG Go Web Reference — Companion Server
 *
 * A minimal Express server that demonstrates how to create journey sessions
 * using the GBG Go Core SDK (@gbg/go-core). The web reference app calls this
 * server to obtain a journey URL, which it then loads in an iframe via the
 * GBGBridge web SDK.
 *
 * Flow:
 *   1. On startup the server authenticates with GBG Go using your credentials.
 *   2. POST /api/journey/start creates a new journey, registers a mobile
 *      device, connects it, and returns the journey URL plus tokens.
 *   3. The web app receives the URL and loads it inside an iframe configured
 *      by BridgeHost / BridgeHostProvider.
 *
 * This is functionally identical to the iOS and Android reference servers —
 * only the device naming differs ("Web Reference App") so the device audit
 * trail on the GBG side reflects which host produced the session.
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

const CAPTAIN_OPTS = SERVER_URL
  ? { serverURL: SERVER_URL }
  : { serverIdx: SERVER_IDX };
const AUTH_OPTS = SERVER_URL
  ? { serverURL: SERVER_URL.replace(/\/v2\/captain\/?$/, "") }
  : { serverIdx: SERVER_IDX };

if (
  !SERVER_URL &&
  (!Number.isInteger(SERVER_IDX) ||
    SERVER_IDX < 0 ||
    SERVER_IDX >= REGIONS.length)
) {
  throw new Error(
    `GO_SERVER_IDX must be 0 (EU), 1 (US), or 2 (AU); got ${process.env.GO_SERVER_IDX}`,
  );
}

const app = express();
app.use(express.json());
app.use(cors({ origin: ALLOWED_ORIGINS }));

// ---------------------------------------------------------------------------
// Authentication — generate an access token on startup
// ---------------------------------------------------------------------------

let customerAccessToken = null;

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
  customerAccessToken = auth.accessToken;
  console.log(
    `Authenticated with GBG Go (${SERVER_URL ?? REGIONS[SERVER_IDX] + " region"})`,
  );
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
    if (!customerAccessToken) {
      return res.status(503).json({
        error: "Server not authenticated. Check your .env credentials.",
      });
    }

    const client = new Go({ customerAccess: customerAccessToken });

    // Step 1: Start a journey session
    const journey = await client.journeys.start(
      {
        resourceId: req.body.resourceId ?? process.env.GO_RESOURCE_ID,
        context: {
          subject: {},
          config: { delivery: "page" },
        },
      },
      CAPTAIN_OPTS,
    );

    // Step 2: Register a mobile device against the journey
    const device = await client.devices.add(
      {
        instanceId: journey.instanceId,
        scope: ["mobile"],
      },
      CAPTAIN_OPTS,
    );

    // Step 3: Connect the device to obtain an end-user token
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
      CAPTAIN_OPTS,
    );

    // Step 4: Fetch the interaction to validate the session
    const unauthenticatedClient = new Go();
    await unauthenticatedClient.interactions.fetch(
      { interactionAccess: String(connection.endUserToken) },
      { instanceId: journey.instanceId },
      CAPTAIN_OPTS,
    );

    // Return the journey details to the web app. Note: `connectToken` is
    // deliberately NOT returned to the browser — it's a device bearer
    // credential the browser has no use for; keeping it server-side avoids
    // needless exposure.
    const result = {
      instanceId: journey.instanceId,
      journeyUrl: journey.instanceUrl,
      expiresIn: device.expiresIn,
    };
    console.log("Journey started:", result.instanceId);
    res.json(result);
  } catch (err) {
    // Log full detail server-side; return a generic error to the browser
    // so SDK-internal error text doesn't leak to clients.
    console.error("Journey start failed:", err.message);
    res.status(500).json({
      error: "Failed to start journey. See server logs for details.",
    });
  }
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

async function start() {
  try {
    await authenticate();
  } catch (err) {
    console.error("Authentication failed:", err.message);
    console.error(
      "The server will start, but /api/journey/start will return 503.",
    );
    console.error("Check your .env credentials and try restarting.");
  }

  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
    console.log(`  GET  /                    — status`);
    console.log(`  GET  /health              — health check`);
    console.log(`  POST /api/journey/start   — create journey session`);
  });
}

start();
