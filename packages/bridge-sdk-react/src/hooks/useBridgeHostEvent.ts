import { useContext, useEffect } from 'react';
import {
  BridgeHostContext,
  warnIfOutsideProvider,
  type BridgeHostEventListener,
} from '../context/BridgeHostContext';

export type { BridgeHostEventListener } from '../context/BridgeHostContext';

export function useBridgeHostEvent(
  action: string,
  listener: BridgeHostEventListener,
): void {
  const ctx = useContext(BridgeHostContext);
  warnIfOutsideProvider(ctx, 'useBridgeHostEvent');
  const { subscribeEvent } = ctx;

  useEffect(() => {
    return subscribeEvent(action, listener);
  }, [subscribeEvent, action, listener]);
}
