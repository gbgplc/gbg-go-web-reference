import { useContext, useEffect, useMemo, useRef } from 'react';
import type {
  BridgeCapabilityHandler,
  BridgeMessage,
} from '@gbg/go-bridge-web';
import type { BridgeResponder } from '@gbg/go-bridge-web';
import {
  BridgeHostContext,
  warnIfOutsideProvider,
} from '../context/BridgeHostContext';

/**
 * Register a capability handler for the lifetime of the calling component.
 *
 * The hook wraps `handler` in a stable proxy so an inline
 * `{ handle: ... }` literal doesn't re-register on every render — only
 * `action` changes (or host swap) trigger re-registration. On unmount
 * the hook only unregisters if its own proxy is still the active handler,
 * so two components racing on the same `action` don't accidentally remove
 * each other's installations.
 */
export function useBridgeCapability(
  action: string,
  handler: BridgeCapabilityHandler,
): void {
  const ctx = useContext(BridgeHostContext);
  warnIfOutsideProvider(ctx, 'useBridgeCapability');
  const host = ctx.host;

  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  // Stable proxy: identity never changes across renders, body delegates
  // to the latest handler via ref. Re-render with a new inline handler
  // doesn't cause register/unregister thrash.
  const proxy = useMemo<BridgeCapabilityHandler>(
    () => ({
      handle: (request: BridgeMessage, responder: BridgeResponder) =>
        handlerRef.current.handle(request, responder),
    }),
    [],
  );

  useEffect(() => {
    if (!host) {
      return;
    }
    host.registerHandler(action, proxy);
    return () => {
      // Only release the slot if it's still ours.
      if (host.getHandler(action) === proxy) {
        host.unregister(action);
      }
    };
  }, [host, action, proxy]);
}
