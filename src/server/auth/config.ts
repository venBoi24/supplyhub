import "server-only";

import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";

import { emailField } from "@/features/identity/validation";
import { getServerEnv } from "@/lib/config/env";
import { logger } from "@/lib/logging/logger";
import { safeNextPath } from "@/lib/security/safe-redirect";
import { normalizeGoogleProfile, resolveSocialSignIn } from "@/server/auth/oauth-accounts";
import { createSocialProviders, GOOGLE_PROVIDER_ID } from "@/server/auth/providers";
import {
  findPendingOtpId,
  getSignInOtpState,
  issueSignInOtp,
} from "@/server/auth/sign-in-otp";
import { readSignUpIntent } from "@/server/auth/sign-up-intent";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { getClientAddress, consumeRateLimit } from "@/server/security/rate-limit";
import { getDatabase } from "@/server/db/client";

import { verifyPassword } from "./password";

const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$bPz++my3B+V51cll/U9LAQ$AAQCk0445FXvokrvdYPifa7RlE+Dm3UaaCs1AIK69SU";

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
        const resolution = await resolveSocialSignIn(
          normalized.profile,
          intent?.role ?? null,
        );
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

      if (token.socialProvider) {
        token.name = account.name;
        token.email = account.email;

        // Re-checked on every read until the code lands, which is what keeps a social
        // session unusable even if a page forgets to ask.
        if (!token.otpVerifiedAt && token.otpId) {
          const state = await getSignInOtpState(token.otpId);
          if (state.state === "verified") token.otpVerifiedAt = state.verifiedAt.getTime();
        }
      }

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

      return session;
    },
  },
});
