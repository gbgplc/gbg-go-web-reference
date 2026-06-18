// Mirror of native-hosts/android/GBGBridge/bridge-sdk/src/main/java/com/gbg/gbgbridge/core/OriginNormalization.kt — keep in sync.

export function normalizeOrigin(raw: string): string | null {
  if (raw !== raw.trim()) {
    return null;
  }

  // JS URL decodes %-escapes in the host before we see them; check the raw
  // authority section for % so encoded hosts can't bypass the gate.
  if (/:\/\/[^/?#]*%/.test(raw)) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  const scheme = url.protocol.replace(/:$/, '');
  if (scheme !== 'http' && scheme !== 'https') {
    return null;
  }

  const host = url.hostname.replace(/\.$/, '');
  if (host.length === 0 || host.includes('%')) {
    return null;
  }

  const portStr = url.port;
  if (portStr.length === 0) {
    return `${scheme}://${host}`;
  }

  const port = Number.parseInt(portStr, 10);
  if (Number.isNaN(port) || port < 1 || port > 65535) {
    return null;
  }

  const defaultPort = scheme === 'https' ? 443 : 80;
  return port === defaultPort
    ? `${scheme}://${host}`
    : `${scheme}://${host}:${port}`;
}
