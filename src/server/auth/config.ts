import "server-only";

import { createHash } from "node:crypto";

import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";

import { emailField } from "@/features/identity/validation";
import { authSessionClientTiming } from "@/features/auth/session-policy";
import { getServerEnv } from "@/lib/config/env";
import { logger } from "@/lib/logging/logger";
import { safeNextPath } from "@/lib/security/safe-redirect";
import { normalizeGoogleProfile, resolveSocialSignIn } from "@/server/auth/oauth-accounts";
import { createSocialProviders, GOOGLE_PROVIDER_ID } from "@/server/auth/providers";
import {
  adoptLegacyAuthSession,
  createAuthSession,
  validateAuthSession,
} from "@/server/auth/auth-sessions";
import { findPendingOtpId, getSignInOtpState, issueSignInOtp } from "@/server/auth/sign-in-otp";
import { readSignUpIntent } from "@/server/auth/sign-up-intent";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { getClientAddress, consumeRateLimit } from "@/server/security/rate-limit";
import { getDatabase } from "@/server/db/client";

import { verifyPassword } from "./password";

const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$bPz++my3B+V51cll/U9LAQ$AAQCk0445FXvokrvdYPifa7RlE+Dm3UaaCs1AIK69SU";

/** Stable UUID for a legacy sid-less JWT, derived from immutable claims inside the token. */
export function legacySessionId(userId: string, token: unknown): string {
  const record = token as Record<string, unknown>;
  const digest = createHash("sha256")
    .update(
      [
        "supplyhub-legacy-session",
        userId,
        typeof record.email === "string" ? record.email : "",
        typeof record.iat === "number" ? String(record.iat) : "",
        typeof record.jti === "string" ? record.jti : "",
      ].join(":"),
    )
    .digest("hex")
    .slice(0, 32);
  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    digest.slice(12, 16),
    digest.slice(16, 20),
    digest.slice(20, 32),
  ].join("-");
}

const credentialsSchema = z.object({
  email: emailField,
  password: z.string().min(1).max(128),
});

const env = getServerEnv();

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: env.AUTH_SECRET,
  // An explicit false would override Auth.js detection of Vercel/AUTH_URL and reject every
  // production request with UntrustedHost.
  trustHost: env.NODE_ENV !== "production" || Boolean(env.AUTH_URL) || Boolean(process.env.VERCEL),
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60,
    updateAge: 24 * 60 * 60,
  },
  pages: {
    signIn: "/sign-in",
  },
  providers: [
    Credentials({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(rawCredentials) {
        const parsed = credentialsSchema.safeParse(rawCredentials);

        if (!parsed.success) {
          return null;
        }

        const user = await getDatabase().user.findUnique({
          where: { email: parsed.data.email },
          select: {
            id: true,
            email: true,
            name: true,
            passwordHash: true,
            status: true,
          },
        });

        const passwordMatches = await verifyPassword(
          user?.passwordHash ?? DUMMY_PASSWORD_HASH,
          parsed.data.password,
        );

        if (!user || !user.passwordHash || !passwordMatches || user.status !== "ACTIVE") {
          return null;
        }

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
    // Empty until AUTH_GOOGLE_CLIENT_ID and AUTH_GOOGLE_CLIENT_SECRET are configured.
    ...createSocialProviders(env),
  ],
  callbacks: {
    /**
     * Google identities are validated, provisioned and emailed a code here, because this
     * callback is the one place that may abort the sign-in with a redirect of its own.
     * Returning a string stops Auth.js before it mints the session cookie, so a refused
     * profile never produces a half-valid session.
     */
    async signIn({ user, account, profile }) {
      if (account?.provider !== GOOGLE_PROVIDER_ID) {
        // Credentials sign-ins keep their existing behaviour untouched.
        return true;
      }

      const rawProfile = (profile ?? {}) as {
        email?: unknown;
        email_verified?: unknown;
        name?: unknown;
      };
      const normalized = normalizeGoogleProfile({
        providerAccountId: account.providerAccountId || user.id,
        email: typeof rawProfile.email === "string" ? rawProfile.email : (user.email ?? null),
        emailVerified: rawProfile.email_verified === true,
        name: typeof rawProfile.name === "string" ? rawProfile.name : (user.name ?? null),
      });

      if (!normalized.ok) {
        logger.warn("auth.social.profile_refused", { reason: normalized.error });
        return `/sign-in?error=${normalized.error === "email_not_verified" ? "social-unverified-email" : "social-incomplete"}`;
      }

      const address = await getClientAddress();
      if (
        address !== "unknown" &&
        !consumeRateLimit(`social:address:${address}`, AUTH_RATE_LIMITS.socialStartByAddress)
      ) {
        logger.warn("auth.social.rate_limited", { provider: normalized.profile.provider });
        return "/sign-in?error=social-rate-limited";
      }

      try {
        // Consumed here so the hint cannot be replayed on a later login.
        const intent = await readSignUpIntent();
        const resolution = await resolveSocialSignIn(normalized.profile, intent?.role ?? null);
        const issued = await issueSignInOtp({
          userId: resolution.userId,
          provider: normalized.profile.provider,
          providerAccountId: normalized.profile.providerAccountId,
          email: normalized.profile.email,
          intentRole: intent?.role ?? null,
          nextPath: intent?.next ? safeNextPath(intent.next, "") : null,
        });

        if (!issued.ok) {
          return `/sign-in?error=${issued.error === "rate_limited" ? "social-rate-limited" : "social-email-failed"}`;
        }
      } catch (error) {
        logger.error("auth.social.provisioning_failed", { error });
        return "/sign-in?error=social-failed";
      }

      return true;
    },
    async jwt({ token, user, account: providerAccount }) {
      // Auth.js hands over the provider profile as the "user" here, so `token.sub` still
      // holds Google's subject id until this block replaces it with the local account id.
      if (providerAccount?.provider === GOOGLE_PROVIDER_ID) {
        const database = getDatabase();
        const email = (token.email ?? "").trim().toLowerCase();
        const providerAccountId = providerAccount.providerAccountId;

        const linked =
          providerAccountId && email
            ? await database.oAuthAccount.findUnique({
                where: {
                  provider_providerAccountId: {
                    provider: GOOGLE_PROVIDER_ID,
                    providerAccountId,
                  },
                },
                select: { userId: true },
              })
            : null;

        const byEmail =
          linked || !email
            ? null
            : await database.user.findUnique({ where: { email }, select: { id: true } });

        const localUserId = linked?.userId ?? byEmail?.id;
        // The code was issued by the signIn callback above. Without one there is nothing
        // to verify, so the session is dropped rather than minted as an open door.
        const pendingOtpId = localUserId ? await findPendingOtpId(localUserId) : null;

        if (!localUserId || !pendingOtpId) {
          logger.warn("auth.social.session_aborted", { provider: GOOGLE_PROVIDER_ID });
          return null;
        }

        token.sub = localUserId;
        token.socialProvider = GOOGLE_PROVIDER_ID;
        token.otpId = pendingOtpId;
        token.otpVerifiedAt = null;
      }

      if (!token.sub) {
        return null;
      }

      const account = await getDatabase().user.findUnique({
        where: { id: token.sub },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          sessionVersion: true,
          vendor: { select: { id: true, status: true, verificationStatus: true } },
        },
      });

      if (!account || account.status !== "ACTIVE") {
        return null;
      }

      if (!user && token.sessionVersion !== account.sessionVersion) {
        return null;
      }

      let socialJustVerified = false;
      if (token.socialProvider) {
        token.name = account.name;
        token.email = account.email;

        // Re-checked on every read until the code lands, which is what keeps a social
        // session unusable even if a page forgets to ask.
        if (!token.otpVerifiedAt && token.otpId) {
          const state = await getSignInOtpState(token.otpId);
          if (state.state === "verified") {
            token.otpVerifiedAt = state.verifiedAt.getTime();
            socialJustVerified = true;
          }
        }
      }

      const pending = Boolean(token.socialProvider) && !token.otpVerifiedAt;
      let sessionId = typeof token.sid === "string" && token.sid ? token.sid : null;

      // A new sign-in always gets a fresh row. A pre-migration cookie without `sid` is adopted
      // once under a stable derived id, so repeated reads share one row and revoking it ends that
      // token for good.
      if (user) {
        const created = await createAuthSession({
          userId: account.id,
          sessionVersion: account.sessionVersion,
        });
        sessionId = created.id;
        token.sid = sessionId;
      } else if (!sessionId) {
        const adopted = await adoptLegacyAuthSession({
          id: legacySessionId(account.id, token),
          userId: account.id,
          sessionVersion: account.sessionVersion,
        });
        sessionId = adopted.id;
        token.sid = sessionId;
      }

      const validation = await validateAuthSession({
        sessionId,
        userId: account.id,
        sessionVersion: account.sessionVersion,
        pending,
        activate: socialJustVerified,
      });

      if (!validation.valid) {
        return null;
      }

      token.sessionIdleExpiresAt = validation.session.idleExpiresAt.getTime();
      token.sessionVersion = account.sessionVersion;
      token.role = account.role;
      token.status = account.status;
      token.vendorId = account.vendor?.id ?? null;
      token.vendorStatus = account.vendor?.status ?? null;
      token.vendorVerificationStatus = account.vendor?.verificationStatus ?? null;

      return token;
    },
    session({ session, token }) {
      session.user.id = token.sub ?? "";
      session.user.role = token.role ?? "CUSTOMER";
      session.user.status = token.status ?? "SUSPENDED";
      session.user.vendorId = token.vendorId ?? null;
      session.user.vendorStatus = token.vendorStatus ?? null;
      session.user.vendorVerificationStatus = token.vendorVerificationStatus ?? null;
      session.user.socialProvider = token.socialProvider ?? null;
      // A social session is real but incomplete: it exists so /verify-sign-in can name
      // the account it is waiting on, and nothing else.
      session.user.signInPending = Boolean(token.socialProvider) && !token.otpVerifiedAt;

      Object.defineProperty(session, "sessionId", {
        value: token.sid ?? null,
        enumerable: false,
        configurable: true,
      });
      Object.defineProperty(session, "sessionTiming", {
        value:
          typeof token.sessionIdleExpiresAt === "number"
            ? authSessionClientTiming(new Date(token.sessionIdleExpiresAt), Date.now())
            : null,
        enumerable: false,
        configurable: true,
      });

      return session;
    },
  },
});
