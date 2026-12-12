import { describe, expect, it } from "vitest";

import {
  CAPTURE_SURFACE_MEDIA_QUERIES,
  decideCaptureSurface,
  type CaptureSurfaceSignals,
} from "@/features/delivery/capture-surface";

/**
 * The phone-direct / desktop-QR split for courier verification, tested on capabilities only.
 * Nothing here is a viewport size or a user-agent string, because the rule is never allowed to
 * become "small screen means phone" again.
 */

const phone: CaptureSurfaceSignals = {
  coarsePointer: true,
  hoverCapable: false,
  hasCameraApi: true,
  secureContext: true,
};

describe("decideCaptureSurface", () => {
  it("gives a phone the direct capture surface", () => {
    expect(decideCaptureSurface(phone)).toBe("direct");
  });

  it("gives a desktop the handoff surface", () => {
    expect(
      decideCaptureSurface({
        coarsePointer: false,
        hoverCapable: true,
        hasCameraApi: true,
        secureContext: true,
      }),
    ).toBe("handoff");
  });

  it("treats a touch-screen laptop as a desk because it can hover", () => {
    expect(decideCaptureSurface({ ...phone, hoverCapable: true })).toBe("handoff");
  });

  it("treats a touch device with no camera API as a desk", () => {
    expect(decideCaptureSurface({ ...phone, hasCameraApi: false })).toBe("handoff");
  });

  it("refuses direct capture outside a secure context, where getUserMedia cannot run anyway", () => {
    expect(decideCaptureSurface({ ...phone, secureContext: false })).toBe("handoff");
  });

  it("falls back to the desk when the device cannot report hover at all", () => {
    // The adapter defaults hoverCapable to true for browsers without matchMedia, so an unknown
    // device is shown the QR flow, which works even when its own camera surface would not.
    expect(
      decideCaptureSurface({
        coarsePointer: true,
        hoverCapable: true,
        hasCameraApi: false,
        secureContext: false,
      }),
    ).toBe("handoff");
  });

  it("queries pointer capability, never width", () => {
    expect(CAPTURE_SURFACE_MEDIA_QUERIES.coarsePointer).toBe("(pointer: coarse)");
    expect(CAPTURE_SURFACE_MEDIA_QUERIES.hover).toBe("(hover: hover)");
  });
});
