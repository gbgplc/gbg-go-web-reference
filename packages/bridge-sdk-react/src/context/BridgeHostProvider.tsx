import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BridgeHost,
  type BridgeHostDelegate,
  type BridgeMessage,
  type CapabilityMap,
  type EventPayload,
} from '@gbg/go-bridge-web';
import {
  BridgeHostContext,
  type BridgeHostContextValue,
  type BridgeHostErrorListener,
  type BridgeHostEventListener,
} from './BridgeHostContext';

export interface BridgeHostProviderProps {
  iframe: HTMLIFrameElement | null;
  allowedOrigins: string[];
  hostVersion?: string;
  capabilities?: CapabilityMap;
  delegate?: BridgeHostDelegate;
  children: ReactNode;
}

// Config props are snapshotted at host-creation time (when `iframe`
// transitions non-null). Only `iframe` change triggers rebuild; remount the
// Provider to apply runtime config changes.
export function BridgeHostProvider({
  iframe,
  allowedOrigins,
  hostVersion,
  capabilities,
  delegate,
  children,
}: BridgeHostProviderProps) {
  const [host, setHost] = useState<BridgeHost | null>(null);

  const eventSubscribersRef = useRef<Map<string, Set<BridgeHostEventListener>>>(
    new Map(),
  );
  const errorSubscribersRef = useRef<Set<BridgeHostErrorListener>>(new Set());
  const integratorDelegateRef = useRef<BridgeHostDelegate | undefined>(
    delegate,
  );
  integratorDelegateRef.current = delegate;

  // Refreshed each render so host construction (deferred until iframe is
  // non-null) reads the latest props rather than a stale mount snapshot.
  const configRef = useRef({ allowedOrigins, hostVersion, capabilities });
  configRef.current = { allowedOrigins, hostVersion, capabilities };

  const contextValue = useMemo<BridgeHostContextValue>(() => {
    return {
      host,
      subscribeEvent: (action, listener) => {
        const map = eventSubscribersRef.current;
        let set = map.get(action);
        if (!set) {
          set = new Set();
          map.set(action, set);
        }
        set.add(listener);
        return () => {
          set?.delete(listener);
          if (set && set.size === 0) {
            map.delete(action);
          }
        };
      },
      subscribeError: (listener) => {
        errorSubscribersRef.current.add(listener);
        return () => {
          errorSubscribersRef.current.delete(listener);
        };
      },
    };
  }, [host]);

  useEffect(() => {
    if (!iframe) {
      return;
    }
    const snapshot = configRef.current;
    // Isolated delegate / subscriber throws funnel into onError + subscribers.
    const routeErrorToSubscribers = (h: BridgeHost, err: Error): void => {
      try {
        integratorDelegateRef.current?.onError?.(h, err);
      } catch (nested) {
        console.warn('[BridgeHostProvider] integrator onError threw:', nested);
      }
      for (const listener of errorSubscribersRef.current) {
        try {
          listener(err);
        } catch {
          /* nothing to do */
        }
      }
    };
    const newHost = new BridgeHost({
      iframe,
      allowedOrigins: snapshot.allowedOrigins,
      hostVersion: snapshot.hostVersion,
      capabilities: snapshot.capabilities,
      delegate: {
        onMessage: (h, message: BridgeMessage) => {
          // Isolate integrator's onMessage from the event fan-out below.
          try {
            integratorDelegateRef.current?.onMessage?.(h, message);
          } catch (err) {
            routeErrorToSubscribers(h, err as Error);
          }
          if (message.type !== 'event') {
            return;
          }
          const payload = message.payload as EventPayload;
          const subs = eventSubscribersRef.current.get(payload.action);
          if (subs) {
            for (const listener of subs) {
              try {
                listener(payload.data);
              } catch (err) {
                routeErrorToSubscribers(h, err as Error);
              }
            }
          }
        },
        onUnhandledRequest: (h, request) => {
          try {
            integratorDelegateRef.current?.onUnhandledRequest?.(h, request);
          } catch (err) {
            routeErrorToSubscribers(h, err as Error);
          }
        },
        onMessageSent: (h, message) => {
          try {
            integratorDelegateRef.current?.onMessageSent?.(h, message);
          } catch (err) {
            routeErrorToSubscribers(h, err as Error);
          }
        },
        onError: (h, err) => {
          // No routing helper here — nested throws must not recurse.
          try {
            integratorDelegateRef.current?.onError?.(h, err);
          } catch (nested) {
            console.warn(
              '[BridgeHostProvider] integrator onError threw:',
              nested,
            );
          }
          for (const listener of errorSubscribersRef.current) {
            try {
              listener(err);
            } catch {
              /* nothing to do */
            }
          }
        },
      },
    });
    setHost(newHost);
    return () => {
      newHost.detach();
      setHost(null);
    };
  }, [iframe]);

  return (
    <BridgeHostContext.Provider value={contextValue}>
      {children}
    </BridgeHostContext.Provider>
  );
}
