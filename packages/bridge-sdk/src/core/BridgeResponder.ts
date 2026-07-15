import {
  BRIDGE_PROTOCOL_VERSION,
  type BridgeMessage,
  type ResponseError,
  type ResponsePayload,
} from '../models/messages';

export type SendFn = (message: BridgeMessage) => void;

export class BridgeResponder {
  private hasRespondedInternal = false;
  private hasAcknowledgedInternal = false;

  constructor(
    private readonly correlationId: string,
    private readonly action: string,
    private readonly sendFn: SendFn,
  ) {}

  get hasResponded(): boolean {
    return this.hasRespondedInternal;
  }

  // Chainable. At-most-once on the wire; no-op after terminal or after a
  // prior acknowledge().
  acknowledge(): this {
    if (this.hasRespondedInternal || this.hasAcknowledgedInternal) return this;
    this.send('acknowledged');
    this.hasAcknowledgedInternal = true;
    return this;
  }

  success(data?: Record<string, unknown>): void {
    if (this.hasRespondedInternal) return;
    this.send('success', data);
    this.hasRespondedInternal = true;
  }

  error(error: ResponseError): void {
    if (this.hasRespondedInternal) return;
    this.send('error', undefined, error);
    this.hasRespondedInternal = true;
  }

  cancelled(reason?: string): void {
    if (this.hasRespondedInternal) return;
    this.send(
      'cancelled',
      undefined,
      reason !== undefined
        ? { code: 'CANCELLED', message: reason, recoverable: true }
        : undefined,
    );
    this.hasRespondedInternal = true;
  }

  unsupported(reason?: string): void {
    if (this.hasRespondedInternal) return;
    this.send(
      'unsupported',
      undefined,
      reason !== undefined
        ? { code: 'UNSUPPORTED', message: reason, recoverable: false }
        : undefined,
    );
    this.hasRespondedInternal = true;
  }

  private send(
    status: ResponsePayload['status'],
    data?: Record<string, unknown>,
    error?: ResponseError,
  ): void {
    const message: BridgeMessage = {
      version: BRIDGE_PROTOCOL_VERSION,
      correlationId: this.correlationId,
      type: 'response',
      timestamp: Date.now(),
      payload: { action: this.action, status, data, error },
    };
    this.sendFn(message);
  }
}
