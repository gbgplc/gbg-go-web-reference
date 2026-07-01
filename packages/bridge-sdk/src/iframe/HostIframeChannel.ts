import type { BridgeMessage } from '../models/messages';
import { normalizeOrigin } from './OriginNormalizer';

export type MessageCallback = (message: BridgeMessage) => void;

export interface MessageChannel {
  send(message: BridgeMessage): void;
  onMessage(callback: MessageCallback): void;
  destroy(): void;
}

export interface HostIframeChannelOptions {
  iframe: HTMLIFrameElement;
  allowedOrigins: string[];
}

const VALID_TYPES = new Set(['request', 'response', 'event']);

function isValidEnvelope(data: unknown): data is BridgeMessage {
  if (!data || typeof data !== 'object') return false;
  const m = data as Record<string, unknown>;
  if (
    typeof m.version !== 'string' ||
    typeof m.correlationId !== 'string' ||
    typeof m.type !== 'string' ||
    !VALID_TYPES.has(m.type) ||
    typeof m.timestamp !== 'number' ||
    !m.payload ||
    typeof m.payload !== 'object'
  ) {
    return false;
  }
  // payload.action is required on Request, Response, Event — guards against
  // an undefined-action envelope leaking into pendingRequests forever.
  const action = (m.payload as Record<string, unknown>).action;
  return typeof action === 'string' && action.length > 0;
}

export class HostIframeChannel implements MessageChannel {
  private readonly iframe: HTMLIFrameElement;
  private readonly allowed: Set<string>;
  private callback: MessageCallback | null = null;
  private listener: ((event: MessageEvent) => void) | null = null;

  constructor(options: HostIframeChannelOptions) {
    if (options.allowedOrigins.length === 0) {
      throw new Error('HostIframeChannel: allowedOrigins cannot be empty.');
    }

    const normalized = options.allowedOrigins.map((origin) => {
      const result = normalizeOrigin(origin);
      if (result === null) {
        throw new Error(
          `HostIframeChannel: invalid origin in allowedOrigins: ${origin}`,
        );
      }
      return result;
    });

    this.iframe = options.iframe;
    this.allowed = new Set(normalized);
    this.setupListener();
  }

  send(message: BridgeMessage): void {
    const target = this.iframe.contentWindow;
    if (!target) {
      console.warn(
        '[HostIframeChannel] send dropped — iframe.contentWindow is null (iframe removed or never loaded).',
      );
      return;
    }
    const targetOrigin = this.resolveTargetOrigin();
    if (targetOrigin === null) {
      console.warn(
        '[HostIframeChannel] send dropped — could not resolve targetOrigin from iframe.src; set iframe.src before calling send.',
      );
      return;
    }
    // Outbound mirrors inbound: only post to allowlisted origins. Guards
    // against a repointed iframe.src leaking payloads to a non-trusted host.
    if (!this.allowed.has(targetOrigin)) {
      console.warn(
        `[HostIframeChannel] send dropped — iframe.src resolves to "${targetOrigin}" which is not in allowedOrigins.`,
      );
      return;
    }
    target.postMessage(message, targetOrigin);
  }

  onMessage(callback: MessageCallback): void {
    this.callback = callback;
  }

  destroy(): void {
    this.callback = null;
    if (this.listener) {
      window.removeEventListener('message', this.listener);
      this.listener = null;
    }
  }

  private setupListener(): void {
    this.listener = (event: MessageEvent) => {
      if (event.source !== this.iframe.contentWindow) {
        return;
      }

      const normalized = normalizeOrigin(event.origin);
      if (normalized === null || !this.allowed.has(normalized)) {
        return;
      }

      if (!isValidEnvelope(event.data)) {
        return;
      }

      this.callback?.(event.data as BridgeMessage);
    };

    window.addEventListener('message', this.listener);
  }

  // Resolved per send so late-set iframe.src is picked up.
  private resolveTargetOrigin(): string | null {
    if (!this.iframe.src) return null;
    return normalizeOrigin(this.iframe.src);
  }
}
