import type { BridgeMessage } from '../models/messages';
import type { BridgeHost } from './BridgeHost';

export interface BridgeHostDelegate {
  onMessage?(host: BridgeHost, message: BridgeMessage): void;
  onUnhandledRequest?(host: BridgeHost, request: BridgeMessage): void;
  onMessageSent?(host: BridgeHost, message: BridgeMessage): void;
  onError?(host: BridgeHost, error: Error): void;
}
