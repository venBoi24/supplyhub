/**
 * The desktop's QR panel state machine.
 *
 * Every input is an observation the desktop is allowed to make — what the server's handoff row and
 * document rows actually say — never a claim from the phone's page. The panel is presentation; the
 * database rows remain the only authority over whether a capture counts.
 *
 * Precedence, top down: a document that landed is Completed even if the code later expired or was
 * cancelled (the work exists); an explicit Cancel beats a silent expiry; a phone that reported a
 * live camera stream is Capturing; one that merely opened the link is Scanned.
 */

export type HandoffPanelState =
  "idle" | "pending" | "scanned" | "capturing" | "completed" | "expired" | "cancelled";

export interface HandoffPanelSignals {
  /** A code was minted for this slot in this session. */
  issued: boolean;
  /** The desktop pressed Cancel, which retired the row server-side. */
  cancelled: boolean;
  /** The server says the code's lifetime has run out. */
  expired: boolean;
  /** The phone opened the handoff page (`redeemed_at` stamped by the spend). */
  redeemed: boolean;
  /** The phone reported its camera stream started (`started_at` on the handoff row). */
  started: boolean;
  /** A live document row now exists for this slot. */
  captured: boolean;
}

export function decideHandoffPanelState(signals: HandoffPanelSignals): HandoffPanelState {
  if (!signals.issued) return "idle";
  if (signals.captured) return "completed";
  if (signals.cancelled) return "cancelled";
  if (signals.expired) return "expired";
  if (signals.started) return "capturing";
  if (signals.redeemed) return "scanned";
  return "pending";
}
