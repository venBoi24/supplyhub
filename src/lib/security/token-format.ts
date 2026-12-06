export const ACCOUNT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Emailed sign-in code: exactly six digits, matching issueSignInOtp's generator. */
export const SIGN_IN_OTP_PATTERN = /^\d{6}$/;
