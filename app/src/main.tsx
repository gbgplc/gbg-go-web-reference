import { useEffect, useMemo, useState } from "react";
import * as ReactDOM from "react-dom/client";
import { BridgeHost, type CapabilityMap } from "@gbg/go-bridge-web";
import {
  BridgeHostProvider,
  useBridgeCapability,
  useBridgeHost,
  useBridgeHostError,
  useBridgeHostEvent,
} from "@gbg/go-bridge-web-react";
import pkg from "../package.json";

const HOST_VERSION = `${pkg.name}-${pkg.version}`;
const IFRAME_LOAD_TIMEOUT_MS = 8000;

const CAPABILITIES: CapabilityMap = {
  "camera.document": { supported: true, version: "1.0" },
  "analytics.forward": { supported: true, version: "1.0" },
  "biometric.auth": { supported: false },
};

interface JourneyResponse {
  instanceId: string;
  journeyUrl: string;
  expiresIn: number;
}

interface JourneyState {
  status: "loading" | "ready" | "error";
  instanceId?: string;
  journeyUrl?: string;
  expiresIn?: number;
  error?: string;
}

function App() {
  const [journey, setJourney] = useState<JourneyState>({ status: "loading" });
  const [iframeEl, setIframeEl] = useState<HTMLIFrameElement | null>(null);

  useEffect(() => {
    fetch("/api/journey/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(
            body.message ?? body.error ?? `backend returned ${res.status}`,
          );
        }
        return res.json() as Promise<JourneyResponse>;
      })
      .then((body) =>
        setJourney({
          status: "ready",
          instanceId: body.instanceId,
          journeyUrl: body.journeyUrl,
          expiresIn: body.expiresIn,
        }),
      )
      .catch((err: Error) =>
        setJourney({ status: "error", error: err.message }),
      );
  }, []);

  const allowedOrigins = useMemo(() => {
    if (!journey.journeyUrl) return [];
    try {
      return [new URL(journey.journeyUrl).origin];
    } catch {
      return [];
    }
  }, [journey.journeyUrl]);

  const iframeSrc = useMemo(() => {
    if (!journey.journeyUrl) return "";
    const sep = journey.journeyUrl.includes("?") ? "&" : "?";
    return `${journey.journeyUrl}${sep}targetOrigin=${encodeURIComponent(window.location.origin)}`;
  }, [journey.journeyUrl]);

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        padding: 16,
        maxWidth: 1200,
        margin: "0 auto",
      }}
    >
      <h1 style={{ marginBottom: 4 }}>GBG Go — Web Reference (React)</h1>
      <p style={{ marginTop: 0, color: "#666" }}>
        Reference integration for <code>@gbg/go-bridge-web</code>. Companion
        server creates a journey via <code>@gbg/go-core</code>; this app loads
        the returned URL in an iframe and exercises the bridge contract.
      </p>

      <CredentialPassthroughBanner journey={journey} />

      {journey.status === "ready" && journey.journeyUrl && allowedOrigins.length > 0 ? (
        <BridgeHostProvider
          iframe={iframeEl}
          allowedOrigins={allowedOrigins}
          hostVersion={HOST_VERSION}
          capabilities={CAPABILITIES}
        >
          <JourneyFrame iframeSrc={iframeSrc} onIframeRef={setIframeEl} />
          <DemoPanel allowedOrigins={allowedOrigins} />
        </BridgeHostProvider>
      ) : null}
    </main>
  );
}

function CredentialPassthroughBanner({ journey }: { journey: JourneyState }) {
  return (
    <section
      style={{
        marginBottom: 16,
        padding: 12,
        background: "#f3f4f6",
        borderLeft: "4px solid #3b82f6",
        fontSize: 13,
      }}
    >
      <strong>Credential passthrough.</strong> Browser asked{" "}
      <code>POST /api/journey/start</code>; the companion server held the
      OAuth client secret and returned only a journey URL. The browser never
      saw credentials.
      <div style={{ marginTop: 6, fontFamily: "monospace", fontSize: 12 }}>
        {journey.status === "loading" && "⏳ fetching journey URL…"}
        {journey.status === "error" && `❌ backend error: ${journey.error}`}
        {journey.status === "ready" && (
          <>
            ✅ instanceId <code>{journey.instanceId}</code>
            <br />
            ✅ journeyUrl <code>{journey.journeyUrl}</code> (token expires in{" "}
            {journey.expiresIn}s)
          </>
        )}
      </div>
    </section>
  );
}

function JourneyFrame({
  iframeSrc,
  onIframeRef,
}: {
  iframeSrc: string;
  onIframeRef: (el: HTMLIFrameElement | null) => void;
}) {
  const [loadStatus, setLoadStatus] = useState<
    "loading" | "loaded" | "unreachable"
  >("loading");

  useEffect(() => {
    if (!iframeSrc) return;
    setLoadStatus("loading");
    const t = window.setTimeout(() => {
      setLoadStatus((curr) => (curr === "loaded" ? curr : "unreachable"));
    }, IFRAME_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [iframeSrc]);

  return (
    <section style={{ marginBottom: 16 }}>
      <h2 style={{ fontSize: 14, marginBottom: 6 }}>Journey load (iframe)</h2>
      {loadStatus === "unreachable" && (
        <div
          style={{
            padding: 8,
            background: "#fef3c7",
            borderLeft: "4px solid #f59e0b",
            fontSize: 12,
            marginBottom: 6,
          }}
        >
          ⚠️ Iframe didn't load within {IFRAME_LOAD_TIMEOUT_MS}ms. Confirm the
          journey URL the server returned is reachable from your browser.
        </div>
      )}
      {/* allow-same-origin needed for the journey app's own storage/HMR; safe
         here because parent and iframe are cross-origin in dev and prod. */}
      <iframe
        ref={onIframeRef}
        src={iframeSrc}
        title="GBG Go journey"
        sandbox="allow-scripts allow-same-origin allow-forms"
        referrerPolicy="no-referrer"
        onLoad={() => setLoadStatus("loaded")}
        onError={() => setLoadStatus("unreachable")}
        style={{ width: "100%", height: 540, border: "1px solid #ccc" }}
      />
    </section>
  );
}

type LogEntry = {
  id: string;
  ts: string;
  channel: "event" | "capability" | "error" | "note";
  text: string;
};

function makeId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function DemoPanel({ allowedOrigins }: { allowedOrigins: string[] }) {
  const host = useBridgeHost();
  const [log, setLog] = useState<LogEntry[]>([]);

  const append = (channel: LogEntry["channel"], text: string) => {
    setLog((prev) =>
      [
        {
          id: makeId(),
          ts: new Date().toLocaleTimeString(),
          channel,
          text,
        },
        ...prev,
      ].slice(0, 30),
    );
  };

  useBridgeHostEvent("journey.started", (data) => {
    append("event", `journey.started ${JSON.stringify(data)}`);
  });
  useBridgeHostEvent("journey.completed", (data) => {
    append("event", `journey.completed ${JSON.stringify(data)}`);
  });
  useBridgeHostEvent("journey.failed", (data) => {
    append("event", `journey.failed ${JSON.stringify(data)}`);
  });

  useBridgeCapability("camera.document.capture", {
    handle: (_request, responder) => {
      append("capability", "camera.document.capture — acknowledging…");
      responder.acknowledge();
      window.setTimeout(() => {
        responder.success({
          documentType: "passport",
          imageRef: "mock://web-reference/captures/demo-1",
        });
        append("capability", "camera.document.capture — success(passport)");
      }, 400);
    },
  });

  // Deliberately throws — demonstrates HANDLER_FAILURE + useBridgeHostError.
  useBridgeCapability("analytics.forward", {
    handle: () => {
      throw new Error("demo: integrator analytics pipeline rejected the event");
    },
  });

  useBridgeHostError((err) => {
    append("error", `onError: ${err.message}`);
  });

  return (
    <section
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 1.4fr",
        gap: 16,
        marginBottom: 16,
      }}
    >
      <div>
        <h2 style={{ fontSize: 14, marginBottom: 6 }}>Wired hooks</h2>
        <ul style={{ fontFamily: "monospace", fontSize: 12, paddingLeft: 16 }}>
          <li>
            <strong>useBridgeHostEvent</strong>(
            <code>journey.started</code> / <code>journey.completed</code> /{" "}
            <code>journey.failed</code>)
          </li>
          <li>
            <strong>useBridgeCapability</strong>(
            <code>camera.document.capture</code>) — succeeds
          </li>
          <li>
            <strong>useBridgeCapability</strong>(
            <code>analytics.forward</code>) — throws to demo error path
          </li>
          <li>
            <strong>useBridgeHostError</strong> — catches the throw
          </li>
        </ul>

        <h3 style={{ fontSize: 13, marginTop: 12, marginBottom: 4 }}>
          Origin allowlist
        </h3>
        <p style={{ fontSize: 12, color: "#555", margin: 0 }}>
          Host-side SDK validates inbound + outbound postMessage against:
        </p>
        <ul style={{ fontFamily: "monospace", fontSize: 12, paddingLeft: 16 }}>
          {allowedOrigins.map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>

        <h3 style={{ fontSize: 13, marginTop: 12, marginBottom: 4 }}>
          Host state{" "}
          <span style={{ color: "#999", fontWeight: "normal", fontSize: 11 }}>
            (snapshot at render)
          </span>
        </h3>
        {/* BridgeHost mutates these counters imperatively (no React
            subscription), so they only reflect fresh values when the panel
            re-renders for another reason — e.g. a log append. Not a live view. */}
        <ul style={{ fontFamily: "monospace", fontSize: 12, paddingLeft: 16 }}>
          <li>protocol: {BridgeHost.PROTOCOL_VERSION}</li>
          <li>hostVersion: {host?.hostVersion ?? "—"}</li>
          <li>received: {host?.receivedMessages.length ?? 0}</li>
          <li>pending: {host?.pendingRequests.length ?? 0}</li>
          <li>lastError: {host?.lastError ?? "null"}</li>
        </ul>
      </div>

      <div>
        <h2 style={{ fontSize: 14, marginBottom: 6 }}>
          Log{" "}
          <span style={{ color: "#999", fontWeight: "normal" }}>
            ({log.length})
          </span>
        </h2>
        {log.length === 0 ? (
          <p style={{ color: "#666" }}>
            Click <strong>Discover</strong> inside the iframe to start.
          </p>
        ) : (
          <ol
            style={{
              fontFamily: "monospace",
              fontSize: 12,
              listStyle: "none",
              paddingLeft: 0,
              margin: 0,
            }}
          >
            {log.map((e) => (
              <li
                key={e.id}
                style={{
                  padding: "4px 8px",
                  borderLeft: `3px solid ${channelColor(e.channel)}`,
                  marginBottom: 4,
                  background: "#fafafa",
                }}
              >
                <span style={{ color: "#999" }}>{e.ts}</span>{" "}
                <strong>[{e.channel}]</strong>
                <br />
                <span style={{ color: "#444" }}>{e.text}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function channelColor(c: LogEntry["channel"]): string {
  switch (c) {
    case "event":
      return "#22c55e";
    case "capability":
      return "#3b82f6";
    case "error":
      return "#ef4444";
    case "note":
      return "#a855f7";
  }
}

const root = ReactDOM.createRoot(
  document.getElementById("root") as HTMLElement,
);
root.render(<App />);
