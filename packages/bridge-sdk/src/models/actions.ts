// Mirrors libs/native-bridge/src/types/actions.ts — keep in sync.

export const BridgeActions = {
  // Journey lifecycle (web → host)
  JOURNEY_STARTED: 'journey.started',
  JOURNEY_COMPLETED: 'journey.completed',
  JOURNEY_FAILED: 'journey.failed',
  JOURNEY_ABANDONED: 'journey.abandoned',
  JOURNEY_ERROR: 'journey.error',
  JOURNEY_PAGE_CHANGED: 'journey.page.changed',
  JOURNEY_SUBMISSION_STARTED: 'journey.submission.started',
  JOURNEY_SUBMISSION_COMPLETED: 'journey.submission.completed',
  JOURNEY_SUBMISSION_FAILED: 'journey.submission.failed',

  // Capture lifecycle (web → host)
  CAPTURE_STARTED: 'capture.started',
  CAPTURE_COMPLETED: 'capture.completed',
  CAPTURE_FAILED: 'capture.failed',
  CAPTURE_RETRIED: 'capture.retried',

  // Host commands (host → web)
  HOST_NAVIGATION_BACK: 'host.navigation.back',
  HOST_NAVIGATION_CLOSE: 'host.navigation.close',
  HOST_THEME_UPDATE: 'host.theme.update',
  HOST_LOCALE_UPDATE: 'host.locale.update',
} as const;

export type BridgeAction = (typeof BridgeActions)[keyof typeof BridgeActions];
