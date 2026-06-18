import { useContext, useEffect } from 'react';
import {
  BridgeHostContext,
  warnIfOutsideProvider,
  type BridgeHostErrorListener,
} from '../context/BridgeHostContext';

export type { BridgeHostErrorListener } from '../context/BridgeHostContext';

export function useBridgeHostError(listener: BridgeHostErrorListener): void {
  const ctx = useContext(BridgeHostContext);
  warnIfOutsideProvider(ctx, 'useBridgeHostError');
  const { subscribeError } = ctx;

  useEffect(() => {
    return subscribeError(listener);
  }, [subscribeError, listener]);
}
