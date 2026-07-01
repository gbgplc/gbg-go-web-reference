// Mirrors libs/native-bridge/src/types/capabilities.ts — keep in sync.
// Hosts identify their own platform; iframe-side `'iframe'` is not used here.

export type Environment = 'ios' | 'android' | 'web' | 'standalone';

export interface CapabilityInfo {
  supported: boolean;
  version?: string;
  constraints?: Record<string, unknown>;
  permissionState?: string;
}

export type CapabilityMap = Record<string, CapabilityInfo>;

export const CAPABILITY_IDS = {
  /** Native document capture (SmartCapture SDK) */
  CAMERA_DOCUMENT: 'camera.document',
  /** Native selfie/liveness capture */
  CAMERA_SELFIE: 'camera.selfie',
  /** NFC document reading (e-Passport, etc.) */
  NFC_READ: 'nfc.read',
  /** Face ID / Touch ID / Fingerprint */
  BIOMETRIC_AUTH: 'biometric.auth',
  /** Device integrity verification */
  DEVICE_ATTESTATION: 'device.attestation',
  /** GPS coordinates */
  LOCATION_GPS: 'location.gps',
  /** Secure enclave storage */
  STORAGE_SECURE: 'storage.secure',
  /** Forward analytics to host */
  ANALYTICS_FORWARD: 'analytics.forward',
} as const;

export type CapabilityId = (typeof CAPABILITY_IDS)[keyof typeof CAPABILITY_IDS];
