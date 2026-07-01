// Mirrors libs/native-bridge/src/types/messages.ts — keep in sync.

// Re-exported via BridgeHost.PROTOCOL_VERSION for integrator telemetry.
export const BRIDGE_PROTOCOL_VERSION = '1.0' as const;

export type BridgeMessageType = 'request' | 'response' | 'event';

export interface RequestOptions {
  /** Milliseconds. */
  timeout?: number;
  /** True if the host may decline in favour of a web fallback. */
  fallbackAllowed?: boolean;
}

export interface RequestPayload {
  action: string;
  data: Record<string, unknown>;
  options?: RequestOptions;
}

export type ResponseStatus =
  | 'success'
  | 'error'
  | 'cancelled'
  | 'unsupported'
  | 'acknowledged';

export interface ResponseError {
  code: string;
  message: string;
  recoverable: boolean;
}

export interface ResponsePayload {
  action: string;
  status: ResponseStatus;
  /** Present on `success` / `acknowledged`. */
  data?: Record<string, unknown>;
  /** Present on `error`. */
  error?: ResponseError;
}

export interface EventPayload {
  action: string;
  data: Record<string, unknown>;
}

export interface BridgeMessage {
  version: '1.0';
  correlationId: string;
  type: BridgeMessageType;
  /** Unix milliseconds. */
  timestamp: number;
  payload: RequestPayload | ResponsePayload | EventPayload;
}
