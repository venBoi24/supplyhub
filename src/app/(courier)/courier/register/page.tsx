import type { Metadata } from "next";
import { redirect } from "next/navigation";

import {
  courierOnboardingHref,
  currentCourierOnboardingStep,
} from "@/features/delivery/courier-onboarding";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";
import { courierStateOf, loadCourierOnboardingRow } from "@/server/delivery/courier-onboarding-row";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courier.registerTitle"),
    description: t("delivery.courier.registerIntro"),
    robots: { index: false, follow: false },
  };
}

/**
 * The registration entry point holds no content of its own, exactly like the seller one.
 *
 * It reads the applicant's real rows and sends them to the step they are actually on, which is what
 * makes the flow resumable: closing a tab, signing out, or days passing cannot put someone in the
 * wrong place, and a bookmark of `/courier/register` always lands on the page that still needs an
 * answer. There is deliberately no form here — the seven-field wizard that used to live on this page
 * kept its step position in component state, so a late server error threw the whole application away.
 */
export default async function CourierRegisterPage() {
  // An anonymous visitor has nowhere to sign in to yet: the account page is the one step that creates
  // the login, so the entry point sends them there instead of bouncing them through /sign-in.
  const actor = await getSessionActor();
  if (!actor) redirect("/courier/register/account");

  // Being able to register is a role question, and the answer is the same one every step gives:
  // an account that already sells or administers does not also apply to deliver.
  if (actor.role === "ADMIN" || actor.role === "VENDOR" || actor.role === "DELIVERY_COMPANY") {
    redirect("/account?denied=courier");
  }

  const row = await loadCourierOnboardingRow(actor.id);
  if (!row) redirect("/courier/register/account");
  if (row.applicationStatus !== "DRAFT") redirect("/courier/register/review");

  redirect(courierOnboardingHref(currentCourierOnboardingStep(courierStateOf(row))));
}

export const instant = false;
