import { useContext } from 'react';
import type { BridgeHost } from '@gbg/go-bridge-web';
import {
  BridgeHostContext,
  warnIfOutsideProvider,
} from '../context/BridgeHostContext';

export function useBridgeHost(): BridgeHost | null {
  const ctx = useContext(BridgeHostContext);
  warnIfOutsideProvider(ctx, 'useBridgeHost');
  return ctx.host;
}
