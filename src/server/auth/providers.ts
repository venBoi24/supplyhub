import "server-only";

import Google from "next-auth/providers/google";

import type { ServerEnv } from "@/lib/config/env";
import { getServerEnv } from "@/lib/config/env";

export const GOOGLE_PROVIDER_ID = "google";

export type SocialProviderId = typeof GOOGLE_PROVIDER_ID;

export interface SocialSignInProvider {
  id: SocialProviderId;
  /** i18n key for the button label, resolved by the UI in the visitor's locale. */
  labelKey: string;
}

/**
 * Pure so the pairing rule can be tested without a Next.js runtime or a real
 * environment. A provider appears only when both of its credentials are present;
 * half a configuration would otherwise render a button that fails on the first click.
 */
export function listEnabledSocialProviders(env: ServerEnv): SocialSignInProvider[] {
  if (env.AUTH_GOOGLE_CLIENT_ID && env.AUTH_GOOGLE_CLIENT_SECRET) {
    return [{ id: GOOGLE_PROVIDER_ID, labelKey: "auth.continueWithGoogle" }];
  }

  return [];
}

export function getEnabledSocialProviders(): SocialSignInProvider[] {
  return listEnabledSocialProviders(getServerEnv());
}

export function isSocialProviderEnabled(id: string): boolean {
  return getEnabledSocialProviders().some((provider) => provider.id === id);
}

/**
 * Auth.js providers appended after the credentials provider. Returning an empty
 * array is the whole "unset credentials disable social sign-in" story: the route
 * handler, the pages, and the guards stay identical either way.
 */
export function createSocialProviders(env: ServerEnv): Array<ReturnType<typeof Google>> {
  const providers: Array<ReturnType<typeof Google>> = [];

  if (env.AUTH_GOOGLE_CLIENT_ID && env.AUTH_GOOGLE_CLIENT_SECRET) {
    providers.push(
      Google({
        clientId: env.AUTH_GOOGLE_CLIENT_ID,
        clientSecret: env.AUTH_GOOGLE_CLIENT_SECRET,
      }),
    );
  }

  return providers;
}
