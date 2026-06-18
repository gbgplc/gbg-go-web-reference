import {
  BRIDGE_PROTOCOL_VERSION,
  type BridgeMessage,
  type RequestPayload,
  type ResponsePayload,
  type ResponseError,
  type ResponseStatus,
  type EventPayload,
} from '../models/messages';
import type { CapabilityMap } from '../models/capabilities';
import { HostIframeChannel } from '../iframe/HostIframeChannel';
import type { BridgeCapabilityHandler } from './BridgeCapabilityHandler';
import type { BridgeHostDelegate } from './BridgeHostDelegate';
import { BridgeResponder } from './BridgeResponder';
import { CapabilityQueryHandler } from './CapabilityQueryHandler';

export interface BridgeHostOptions {
  iframe: HTMLIFrameElement;
  allowedOrigins: string[];
  delegate?: BridgeHostDelegate;
  hostVersion?: string;
  capabilities?: CapabilityMap;
}

export interface RespondOptions {
  correlationId: string;
  action?: string;
  status: ResponseStatus;
  data?: Record<string, unknown>;
  error?: ResponseError;
}

interface CustomCapabilityEntry {
  id: string;
  version?: string;
}

function generateEventCorrelationId(): string {
  const cryptoApi =
    typeof globalThis !== 'undefined'
      ? (globalThis.crypto as Crypto | undefined)
      : undefined;
  const uuid = cryptoApi?.randomUUID
    ? cryptoApi.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `web-event-${uuid}`;
}

const UNKNOWN_ERROR_FALLBACK = 'Unknown error';
const RESERVED_ACTION_IDS = new Set<string>(['capability.query']);

/**
 * Owns the iframe, validates inbound origins, correlates request/response
 * pairs, and dispatches to registered capability handlers. Call `detach()`
 * when the host is no longer needed — the `window` `message` listener keeps
 * the instance alive otherwise. `BridgeHostProvider` handles that on unmount.
 */
export class BridgeHost {
  static readonly PROTOCOL_VERSION = BRIDGE_PROTOCOL_VERSION;
  private static readonly MAX_PENDING_REQUESTS = 50;
  private static readonly MAX_RECEIVED_MESSAGES = 200;
  private static readonly MAX_RESPONDED_TRACKED = 200;

  readonly hostVersion: string;
  delegate: BridgeHostDelegate | undefined;

  private readonly allowedOrigins: string[];
  private readonly handlers = new Map<string, BridgeCapabilityHandler>();
  private readonly pendingRequestsInternal: BridgeMessage[] = [];
  private readonly receivedMessagesInternal: BridgeMessage[] = [];
  private readonly capabilitiesInternal: CapabilityMap;
  private readonly customCapabilities = new Map<
    string,
    CustomCapabilityEntry
  >();
  private readonly respondedCorrelationIds = new Set<string>();
  private channel: HostIframeChannel | null = null;
  private lastErrorInternal: string | null = null;

  constructor(options: BridgeHostOptions) {
    this.allowedOrigins = options.allowedOrigins;
    this.hostVersion = options.hostVersion ?? '0.0.0';
    this.delegate = options.delegate;
    this.capabilitiesInternal = options.capabilities ?? {};
    this.registerHandler(
      'capability.query',
      new CapabilityQueryHandler(this.hostVersion, () =>
        this.buildEffectiveCapabilities(),
      ),
    );
    this.attach(options.iframe);
  }

  get pendingRequests(): ReadonlyArray<BridgeMessage> {
    return this.pendingRequestsInternal;
  }

  get receivedMessages(): ReadonlyArray<BridgeMessage> {
    return this.receivedMessagesInternal;
  }

  get capabilities(): Readonly<CapabilityMap> {
    return this.buildEffectiveCapabilities();
  }

  get lastError(): string | null {
    return this.lastErrorInternal;
  }

  clearError(): void {
    this.lastErrorInternal = null;
  }

  // Re-attach preserves pendingRequests / receivedMessages — matches iOS.
  attach(iframe: HTMLIFrameElement): void {
    this.channel?.destroy();
    this.channel = new HostIframeChannel({
      iframe,
      allowedOrigins: this.allowedOrigins,
    });
    this.channel.onMessage((message) => this.handleIncomingMessage(message));
  }

  detach(): void {
    this.channel?.destroy();
    this.channel = null;
  }

  registerHandler(action: string, handler: BridgeCapabilityHandler): void {
    this.handlers.set(action, handler);
  }

  // Lets identity-aware callers (e.g. useBridgeCapability) verify they still
  // own the registration before unregistering — avoids removing a handler a
  // different caller has since installed for the same action.
  getHandler(action: string): BridgeCapabilityHandler | undefined {
    return this.handlers.get(action);
  }

  unregister(action: string): void {
    if (RESERVED_ACTION_IDS.has(action) && this.handlers.has(action)) {
      console.warn(
        `[BridgeHost] unregister('${action}') removes the SDK's auto-registered ` +
          `handler. capability.query will not respond unless you register a replacement.`,
      );
    }
    this.handlers.delete(action);
  }

  registerCustomCapability(
    id: string,
    version?: string,
    handler?: BridgeCapabilityHandler,
  ): void {
    if (!id || !id.trim()) {
      throw new Error(
        'registerCustomCapability: id must be a non-empty string',
      );
    }
    if (RESERVED_ACTION_IDS.has(id)) {
      // Matches iOS/Android: last-write-wins, warn on override.
      console.warn(
        `[BridgeHost] registerCustomCapability('${id}') overrides the SDK's ` +
          `auto-registered handler. The auto-response to ${id} is now defined by the caller.`,
      );
    }
    this.customCapabilities.set(id, { id, version });
    if (handler) {
      this.registerHandler(id, handler);
    }
  }

  sendEvent(action: string, data: Record<string, unknown> = {}): void {
    const message: BridgeMessage = {
      version: BridgeHost.PROTOCOL_VERSION,
      correlationId: generateEventCorrelationId(),
      type: 'event',
      timestamp: Date.now(),
      payload: { action, data } satisfies EventPayload,
    };
    this.dispatchOutbound(message);
  }

  respond(options: RespondOptions): void {
    if (
      options.status !== 'acknowledged' &&
      this.respondedCorrelationIds.has(options.correlationId)
    ) {
      return;
    }

    const pendingIndex = this.pendingRequestsInternal.findIndex(
      (m) => m.correlationId === options.correlationId,
    );
    const resolvedAction =
      options.action ??
      (pendingIndex >= 0
        ? (this.pendingRequestsInternal[pendingIndex].payload as RequestPayload)
            .action
        : undefined);

    if (!resolvedAction) {
      return;
    }

    const payload: ResponsePayload = {
      action: resolvedAction,
      status: options.status,
      data: options.data,
      error: options.error,
    };

    const message: BridgeMessage = {
      version: BridgeHost.PROTOCOL_VERSION,
      correlationId: options.correlationId,
      type: 'response',
      timestamp: Date.now(),
      payload,
    };

    const sent = this.dispatchOutbound(message);
    if (sent && options.status !== 'acknowledged') {
      this.markResponded(options.correlationId);
    }

    // Acknowledged is interim — keep the pending entry around so a later
    // terminal respond() (with action omitted) can still find its action.
    if (sent && options.status !== 'acknowledged' && pendingIndex >= 0) {
      this.pendingRequestsInternal.splice(pendingIndex, 1);
    }
  }

  private buildEffectiveCapabilities(): CapabilityMap {
    const result: CapabilityMap = { ...this.capabilitiesInternal };
    for (const [id, entry] of this.customCapabilities) {
      if (result[id] === undefined) {
        result[id] = { supported: true, version: entry.version ?? '1.0' };
      }
    }
    return result;
  }

  private dispatchOutbound(message: BridgeMessage): boolean {
    try {
      this.delegate?.onMessageSent?.(this, message);
    } catch (err) {
      this.fireError(err as Error);
    }
    if (!this.channel) {
      return false;
    }
    try {
      this.channel.send(message);
      return true;
    } catch (err) {
      this.fireError(err as Error);
      return false;
    }
  }

  private markResponded(correlationId: string): void {
    if (this.respondedCorrelationIds.has(correlationId)) return;
    this.respondedCorrelationIds.add(correlationId);
    if (this.respondedCorrelationIds.size > BridgeHost.MAX_RESPONDED_TRACKED) {
      const oldest = this.respondedCorrelationIds.values().next().value;
      if (oldest !== undefined) {
        this.respondedCorrelationIds.delete(oldest);
      }
    }
  }

  private fireError(err: Error): void {
    this.lastErrorInternal = err.message || err.name || UNKNOWN_ERROR_FALLBACK;
    try {
      this.delegate?.onError?.(this, err);
    } catch (nested) {
      console.warn('[BridgeHost] delegate.onError threw:', nested);
    }
  }

  private handleIncomingMessage(message: BridgeMessage): void {
    if (message.version !== BridgeHost.PROTOCOL_VERSION) {
      console.warn(
        `[BridgeHost] Protocol version mismatch — expected ${BridgeHost.PROTOCOL_VERSION}, received ${message.version}. Processing anyway.`,
      );
    }

    this.receivedMessagesInternal.push(message);
    if (
      this.receivedMessagesInternal.length > BridgeHost.MAX_RECEIVED_MESSAGES
    ) {
      this.receivedMessagesInternal.splice(
        0,
        this.receivedMessagesInternal.length - BridgeHost.MAX_RECEIVED_MESSAGES,
      );
    }

    try {
      this.delegate?.onMessage?.(this, message);
    } catch (err) {
      this.fireError(err as Error);
    }

    if (message.type !== 'request') {
      return;
    }

    const payload = message.payload as RequestPayload;
    const handler = this.handlers.get(payload.action);

    if (!handler) {
      if (
        this.pendingRequestsInternal.length < BridgeHost.MAX_PENDING_REQUESTS
      ) {
        this.pendingRequestsInternal.push(message);
        try {
          this.delegate?.onUnhandledRequest?.(this, message);
        } catch (err) {
          this.fireError(err as Error);
        }
      } else {
        // Overflow: drop. onUnhandledRequest only fires when queued.
        this.fireError(
          new Error(
            `BridgeHost: pending request queue full (${BridgeHost.MAX_PENDING_REQUESTS}) — possible request leak. Action '${payload.action}' not queued.`,
          ),
        );
      }
      return;
    }

    const responder = new BridgeResponder(
      message.correlationId,
      payload.action,
      (m) => {
        const sent = this.dispatchOutbound(m);
        const status = (m.payload as ResponsePayload).status;
        if (sent && status !== 'acknowledged') {
          this.markResponded(m.correlationId);
        }
      },
    );

    const handleHandlerFailure = (err: Error): void => {
      if (responder.hasResponded) {
        // Terminal response already sent — don't flip observability to error.
        console.warn(
          `[BridgeHost] handler for '${payload.action}' threw after responding:`,
          err,
        );
        return;
      }
      this.fireError(err);
      // HANDLER_FAILURE response prevents the iframe from waiting on timeout.
      responder.error({
        code: 'HANDLER_FAILURE',
        message: err.message || err.name || UNKNOWN_ERROR_FALLBACK,
        recoverable: false,
      });
    };

    try {
      const result = handler.handle(message, responder);
      if (result && typeof (result as Promise<void>).then === 'function') {
        (result as Promise<void>).catch((err) => {
          handleHandlerFailure(err as Error);
        });
      }
    } catch (err) {
      handleHandlerFailure(err as Error);
    }
  }
}
