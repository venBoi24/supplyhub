import type { RateLimitRule } from "./rate-limiter";

export const AUTH_RATE_LIMITS = {
  signInByEmail: { limit: 10, windowMs: 15 * 60 * 1000 },
  signInByAddress: { limit: 40, windowMs: 15 * 60 * 1000 },
  signUpByEmail: { limit: 3, windowMs: 60 * 60 * 1000 },
  signUpByAddress: { limit: 8, windowMs: 60 * 60 * 1000 },
  recoveryByEmail: { limit: 5, windowMs: 60 * 60 * 1000 },
  recoveryByAddress: { limit: 20, windowMs: 60 * 60 * 1000 },
  resetByAddress: { limit: 20, windowMs: 60 * 60 * 1000 },
  verificationByAddress: { limit: 40, windowMs: 60 * 60 * 1000 },
  resendByUser: { limit: 3, windowMs: 60 * 60 * 1000 },
  // Settings writes are self-service and cheap, but a scripted client could hammer them,
  // so each gets a modest per-account budget.
  profileUpdateByUser: { limit: 10, windowMs: 15 * 60 * 1000 },
  passwordChangeByUser: { limit: 5, windowMs: 60 * 60 * 1000 },
  // Social sign-in starts a provider redirect and an email, so it gets its own budget
  // separate from the password path. The email side is additionally capped inside
  // issueSignInOtp, which counts rows rather than trusting one process's memory.
  socialStartByAddress: { limit: 10, windowMs: 15 * 60 * 1000 },
  otpSendByAddress: { limit: 10, windowMs: 60 * 60 * 1000 },
  otpVerifyByEmail: { limit: 10, windowMs: 15 * 60 * 1000 },
  otpVerifyByAddress: { limit: 30, windowMs: 15 * 60 * 1000 },
  vendorApplyByUser: { limit: 5, windowMs: 60 * 60 * 1000 },
  // Auto-save is a different shape of traffic from a submit: one seller typing for ten minutes
  // produces a bounded trickle of small writes, and the tight submit budget above would fail it.
  // The limit is still per account and still an order of magnitude below a hammer.
  onboardingDraftByUser: { limit: 300, windowMs: 60 * 60 * 1000 },
  documentUploadByUser: { limit: 20, windowMs: 60 * 60 * 1000 },
  // Seller verification saves one capture per request, so a seller who re-takes a blurry card
  // photo a handful of times is normal traffic, not a hammer. Still bounded per account.
  verificationUploadByUser: { limit: 40, windowMs: 60 * 60 * 1000 },
  // Each mint throws away the previous handoff link, so the budget only has to outpace somebody
  // who keeps tapping "continue on phone" while the phone is out of reach.
  verificationHandoffByUser: { limit: 10, windowMs: 60 * 60 * 1000 },
  // One scanned link may be asked about a handful of times per window — a phone that reloads the
  // page, a tablet and a phone both opening the same QR — before the row stops answering.
  verificationHandoffRedeemByToken: { limit: 12, windowMs: 10 * 60 * 1000 },
  // The courier QR handoff mirrors the seller budgets one for one.
  courierVerificationHandoffByUser: { limit: 10, windowMs: 60 * 60 * 1000 },
  courierVerificationHandoffRedeemByToken: { limit: 12, windowMs: 10 * 60 * 1000 },
  // The camera-open beat fires once per handoff; the budget only has to outpace a reload loop.
  courierVerificationHandoffBeatByToken: { limit: 30, windowMs: 10 * 60 * 1000 },
  // Courier verification saves one capture per request, mirroring the seller upload budget.
  courierVerificationUploadByUser: { limit: 40, windowMs: 60 * 60 * 1000 },
  // The desktop panel polls its own watch every few seconds; the budget outruns a healthy panel
  // many times over and only trips on a scripted flood.
  courierVerificationHandoffWatchByUser: { limit: 60, windowMs: 60 * 1000 },
  // Retiring a code pairs with minting one; the budget covers deliberate re-mints without a wait.
  courierVerificationHandoffCancelByUser: { limit: 30, windowMs: 10 * 60 * 1000 },
  identitySubmitByUser: { limit: 6, windowMs: 60 * 60 * 1000 },
  checkoutByUser: { limit: 10, windowMs: 10 * 60 * 1000 },
  paymentByUser: { limit: 12, windowMs: 10 * 60 * 1000 },
  paymentStatusByUser: { limit: 120, windowMs: 10 * 60 * 1000 },
  refundByAdmin: { limit: 20, windowMs: 10 * 60 * 1000 },
  payoutByAdmin: { limit: 20, windowMs: 10 * 60 * 1000 },
  // Legal acceptance is authenticated, tiny in volume (a person accepts each document once per
  // version per capacity) and append-only, so the budget only has to outpace somebody scripting
  // inserts against the table.
  legalAcceptanceByUser: { limit: 12, windowMs: 60 * 60 * 1000 },
} satisfies Record<string, RateLimitRule>;
