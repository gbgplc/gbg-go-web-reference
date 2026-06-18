import type { BridgeMessage } from '../models/messages';
import type { BridgeResponder } from './BridgeResponder';

export interface BridgeCapabilityHandler {
  handle(
    request: BridgeMessage,
    responder: BridgeResponder,
  ): void | Promise<void>;
}
