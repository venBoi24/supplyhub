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
  identitySubmitByUser: { limit: 6, windowMs: 60 * 60 * 1000 },
  checkoutByUser: { limit: 10, windowMs: 10 * 60 * 1000 },
  paymentByUser: { limit: 12, windowMs: 10 * 60 * 1000 },
  paymentStatusByUser: { limit: 120, windowMs: 10 * 60 * 1000 },
  refundByAdmin: { limit: 20, windowMs: 10 * 60 * 1000 },
  payoutByAdmin: { limit: 20, windowMs: 10 * 60 * 1000 },
} satisfies Record<string, RateLimitRule>;
