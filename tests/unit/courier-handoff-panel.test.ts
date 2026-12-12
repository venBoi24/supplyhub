import { describe, expect, it } from "vitest";

import {
  decideHandoffPanelState,
  type HandoffPanelSignals,
} from "@/features/delivery/handoff-panel";

/**
 * The six states the desktop QR panel may show, and the precedence between them.
 *
 * The panel must never claim a capture the database has not recorded, and it must never hide one
 * the database has: a landed document outranks every later signal about the code that carried it.
 */

const none: HandoffPanelSignals = {
  issued: false,
  cancelled: false,
  expired: false,
  redeemed: false,
  started: false,
  captured: false,
};

const issued = { ...none, issued: true };

describe("decideHandoffPanelState", () => {
  it("shows nothing before a code is minted", () => {
    expect(decideHandoffPanelState(none)).toBe("idle");
  });

  it("waits in Pending once the QR is on screen", () => {
    expect(decideHandoffPanelState(issued)).toBe("pending");
  });

  it("moves to Scanned when the phone opens the link", () => {
    expect(decideHandoffPanelState({ ...issued, redeemed: true })).toBe("scanned");
  });

  it("moves to Capturing when the phone's camera stream is live", () => {
    expect(decideHandoffPanelState({ ...issued, redeemed: true, started: true })).toBe("capturing");
  });

  it("moves to Completed when the slot's document row lands", () => {
    expect(
      decideHandoffPanelState({ ...issued, redeemed: true, started: true, captured: true }),
    ).toBe("completed");
  });

  it("shows Expired when the code's lifetime ran out unused", () => {
    expect(decideHandoffPanelState({ ...issued, expired: true })).toBe("expired");
  });

  it("shows Cancelled when the desktop retired the code", () => {
    expect(decideHandoffPanelState({ ...issued, cancelled: true })).toBe("cancelled");
  });

  it("keeps Completed over Cancelled and Expired, because the capture exists", () => {
    expect(decideHandoffPanelState({ ...issued, captured: true, cancelled: true })).toBe(
      "completed",
    );
    expect(decideHandoffPanelState({ ...issued, captured: true, expired: true })).toBe("completed");
  });

  it("prefers an explicit Cancel over a silent expiry", () => {
    expect(decideHandoffPanelState({ ...issued, cancelled: true, expired: true })).toBe(
      "cancelled",
    );
  });
});
