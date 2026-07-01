// Mirrors libs/native-bridge/src/types/errors.ts — keep in sync.

export enum BridgeErrorCode {
  UNSUPPORTED = 'UNSUPPORTED',
  PERMISSION_DENIED = 'PERMISSION_DENIED',
  CANCELLED = 'CANCELLED',
  TIMEOUT = 'TIMEOUT',
  BUSY = 'BUSY',
  INVALID_REQUEST = 'INVALID_REQUEST',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  VERSION_MISMATCH = 'VERSION_MISMATCH',
}

const BRIDGE_ERROR_CODE_VALUES = new Set<string>(
  Object.values(BridgeErrorCode),
);

/** Validate that a string is a known BridgeErrorCode, falling back to INTERNAL_ERROR. */
export function toBridgeErrorCode(code: string | undefined): BridgeErrorCode {
  if (code !== undefined && BRIDGE_ERROR_CODE_VALUES.has(code)) {
    return code as BridgeErrorCode;
  }
  return BridgeErrorCode.INTERNAL_ERROR;
}

export class BridgeError extends Error {
  readonly code: BridgeErrorCode;
  readonly recoverable: boolean;
  readonly correlationId?: string;

  constructor(
    code: BridgeErrorCode,
    message: string,
    options?: { recoverable?: boolean; correlationId?: string },
  ) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
    this.recoverable = options?.recoverable ?? false;
    this.correlationId = options?.correlationId;
  }
}
