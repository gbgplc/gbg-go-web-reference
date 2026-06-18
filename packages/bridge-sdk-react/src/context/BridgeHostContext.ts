import { createContext } from 'react';
import type { BridgeHost } from '@gbg/go-bridge-web';

export type BridgeHostEventListener = (data: Record<string, unknown>) => void;
export type BridgeHostErrorListener = (error: Error) => void;

export interface BridgeHostContextValue {
  host: BridgeHost | null;
  subscribeEvent(action: string, listener: BridgeHostEventListener): () => void;
  subscribeError(listener: BridgeHostErrorListener): () => void;
}

const noopUnsubscribe = (): void => undefined;

// Marks the default context so hooks can detect "used outside <Provider>".
export const BRIDGE_HOST_DEFAULT_CONTEXT_MARKER = Symbol(
  'BridgeHostContext.default',
);

export interface BridgeHostContextValueInternal extends BridgeHostContextValue {
  readonly [BRIDGE_HOST_DEFAULT_CONTEXT_MARKER]?: true;
}

const defaultContextValue: BridgeHostContextValueInternal = {
  host: null,
  subscribeEvent: () => noopUnsubscribe,
  subscribeError: () => noopUnsubscribe,
  [BRIDGE_HOST_DEFAULT_CONTEXT_MARKER]: true,
};

export const BridgeHostContext =
  createContext<BridgeHostContextValueInternal>(defaultContextValue);

const warnedHooks = new Set<string>();

export function warnIfOutsideProvider(
  ctx: BridgeHostContextValueInternal,
  hookName: string,
): void {
  if (!ctx[BRIDGE_HOST_DEFAULT_CONTEXT_MARKER]) return;
  if (warnedHooks.has(hookName)) return;
  warnedHooks.add(hookName);
  console.warn(
    `[bridge-sdk-react] ${hookName} was used outside <BridgeHostProvider>. ` +
      `The hook will no-op; wrap your tree in <BridgeHostProvider> to receive ` +
      `bridge events or capabilities.`,
  );
}
