/**
 * Which verification surface the courier page renders on this device.
 *
 * The rule is capability-based, deliberately not screen width and not a user-agent string: a phone
 * is a device you touch with no way to hover, a desktop is a device that can hover. Foldables,
 * tablets with detachable keyboards, and small laptop windows all classify by what the hardware
 * actually offers, and the page re-reads the signals when they change mid-session.
 *
 * Phones get the direct capture form and never see a QR code. Anything else gets the desktop
 * handoff surface, because the QR exists only to move a capture from a desk to the phone in
 * somebody's hand — a job that is meaningless on the phone itself.
 */

export type CaptureSurface = "direct" | "handoff";

export interface CaptureSurfaceSignals {
  /** True when the best pointer is a finger (`pointer: coarse`). */
  coarsePointer: boolean;
  /** True when some pointer can hover — a mouse or trackpad is attached. */
  hoverCapable: boolean;
  /** True when the browser exposes the camera API at all. */
  hasCameraApi: boolean;
  /** True on https or loopback; getUserMedia is unavailable without it. */
  secureContext: boolean;
}

export const CAPTURE_SURFACE_MEDIA_QUERIES = {
  coarsePointer: "(pointer: coarse)",
  hover: "(hover: hover)",
} as const;

/**
 * Direct capture needs the whole phone profile: touch, no hover, a camera API, and a secure
 * context. A touch-screen laptop hovers, so it is a desk. A device too old to report hover is
 * treated as a desk rather than promised a camera flow that would fail.
 */
export function decideCaptureSurface(signals: CaptureSurfaceSignals): CaptureSurface {
  const isPhoneLike =
    signals.coarsePointer && !signals.hoverCapable && signals.hasCameraApi && signals.secureContext;
  return isPhoneLike ? "direct" : "handoff";
}

/** The browser adapter, kept apart from the decision so the rule stays unit-testable in Node. */
export function readCaptureSurfaceSignals(): CaptureSurfaceSignals {
  return {
    coarsePointer:
      window.matchMedia?.(CAPTURE_SURFACE_MEDIA_QUERIES.coarsePointer).matches ?? false,
    hoverCapable: window.matchMedia?.(CAPTURE_SURFACE_MEDIA_QUERIES.hover).matches ?? true,
    hasCameraApi: Boolean(navigator.mediaDevices?.getUserMedia),
    secureContext: window.isSecureContext === true,
  };
}
