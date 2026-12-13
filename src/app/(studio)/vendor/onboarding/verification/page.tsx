import { redirect } from "next/navigation";

import { searchParamValue } from "@/features/admin/filters";
import { verificationStepHref } from "@/features/vendors/verification";
import { requireVerificationStepAccess } from "@/server/auth/guards";

/**
 * The entry point of step four holds no content of its own.
 *
 * It reads which capture is genuinely owed and sends the seller there, which is what keeps the step
 * resumable now that its three captures are three pages: a bookmark, the studio's setup card, or the
 * link in a sign-in redirect all still land on the right form instead of a hub that has to be clicked
 * through a second time.
 *
 * A `?handoff=` code goes to the face-capture page specifically. The token is single-use and exists
 * only to move that one photo from a phone to the server, so a code printed before the split — or
 * pasted into a browser by hand — is still spent on the screen that knows what to do with it, rather
 * than dropped by a redirect to a card the seller never asked for.
 */
export default async function SellerVerificationIndexPage({
  searchParams,
}: PageProps<"/vendor/onboarding/verification">) {
  const query = await searchParams;
  const token = searchParamValue(query.handoff);
  const queryState = searchParamValue(query.handoffState);

  const access = await requireVerificationStepAccess(
    "nida",
    // The handoff token travels with the sign-in redirect, otherwise a visitor who is not signed in
    // on the phone never reaches the capture page with the code it came to spend.
    token ? `/vendor/onboarding/verification?handoff=${encodeURIComponent(token)}` : undefined,
  );

  const params = new URLSearchParams();
  if (token) params.set("handoff", token);
  else if (queryState) params.set("handoffState", queryState);
  const search = params.toString();
  const href = verificationStepHref(token ? "selfie" : access.resume);

  redirect(search ? `${href}?${search}` : href);
}

export const instant = false;
