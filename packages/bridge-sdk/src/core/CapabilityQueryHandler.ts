import type { BridgeMessage } from '../models/messages';
import type { CapabilityInfo, CapabilityMap } from '../models/capabilities';
import type { BridgeCapabilityHandler } from './BridgeCapabilityHandler';
import type { BridgeResponder } from './BridgeResponder';

interface WireCapability {
  supported: boolean;
  // null when unset — matches iOS `?? .null` and Android JsonNull.
  version: string | null;
  permissionState?: string;
}

function toWireCapability(info: CapabilityInfo): WireCapability {
  const wire: WireCapability = {
    supported: info.supported,
    version: info.version ?? null,
  };
  if (info.permissionState !== undefined) {
    wire.permissionState = info.permissionState;
  }
  return wire;
}

export class CapabilityQueryHandler implements BridgeCapabilityHandler {
  constructor(
    private readonly hostVersion: string,
    private readonly capabilitiesProvider: () => CapabilityMap,
  ) {}

  handle(_request: BridgeMessage, responder: BridgeResponder): void {
    const source = this.capabilitiesProvider();
    const capabilities: Record<string, WireCapability> = {};
    for (const [id, info] of Object.entries(source)) {
      capabilities[id] = toWireCapability(info);
    }
    responder.success({
      environment: 'web',
      hostVersion: this.hostVersion,
      capabilities,
    });
  }
}
