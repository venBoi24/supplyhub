import { Check } from "lucide-react";

import { getServerI18n } from "@/i18n/server";
import {
  SELLER_ONBOARDING_STEPS,
  completedStepCount,
  currentOnboardingStep,
  isStepComplete,
  onboardingHref,
  type OnboardingState,
} from "@/features/vendors/onboarding";
import { cn } from "@/lib/utils/cn";

/**
 * Progress for the seller onboarding sequence.
 *
 * Step one is the account page itself, so it is a step like any other: on that page it is the active
 * one and nothing else is reachable, and once an account exists it is shown finished because nobody
 * reaches the later surfaces without one.
 *
 * The labels are deliberately hidden below `sm` and replaced by a single "Step 2 of 4 —
 * Company details" line. Four labelled columns do not fit 320px, and a stepper that needs
 * horizontal scrolling on a phone is not a stepper.
 */
export async function OnboardingStepper({
  state,
  active,
}: {
  state: OnboardingState;
  active: "account" | "company" | "shop" | "verification" | "review";
}) {
  const { t } = await getServerI18n();

  const done = completedStepCount(state);
  const resume = currentOnboardingStep(state);
  const position =
    active === "account"
      ? 1
      : active === "review"
        ? SELLER_ONBOARDING_STEPS.length + 1
        : stepPosition(active);
  const total = SELLER_ONBOARDING_STEPS.length + 1;
  const stepLabel =
    active === "account"
      ? t("studio.onboarding.steps.account")
      : active === "review"
        ? t("studio.onboarding.steps.review")
        : t(labelKeyFor(active));

  return (
    <div className="mb-6">
      <p className="text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        {t("studio.onboarding.stepOf", {
          current: String(position),
          total: String(total),
          step: stepLabel,
        })}
      </p>

      <div
        role="progressbar"
        aria-label={t("studio.onboarding.progressAria", {
          done: String(done),
          total: String(total),
        })}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done + 1}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-muted"
      >
        <span
          className="block h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
          style={{ width: `${Math.min(100, ((done + 1) / total) * 100)}%` }}
        />
      </div>

      <ol className="mt-3 flex items-center gap-1.5" aria-label={t("studio.onboarding.stepsAria")}>
        <StepperItem
          index={1}
          label={t("studio.onboarding.steps.account")}
          complete={active !== "account"}
          active={active === "account"}
          href={null}
        />
        {SELLER_ONBOARDING_STEPS.map((step, offset) => (
          <StepperItem
            key={step.id}
            index={offset + 2}
            label={t(step.labelKey)}
            complete={isStepComplete(step.id, state)}
            active={active === step.id}
            // Only a finished step may be revisited; an unreached one has nothing to show yet. On the
            // account page nothing is reached: someone with no account cannot open a step the server
            // would only answer with a sign-in redirect.
            href={
              active === "account" || active === step.id
                ? null
                : isStepComplete(step.id, state) || resume === step.id
                  ? onboardingHref(step.id)
                  : null
            }
          />
        ))}
      </ol>
    </div>
  );
}

function stepPosition(step: "company" | "shop" | "verification"): number {
  return SELLER_ONBOARDING_STEPS.findIndex((entry) => entry.id === step) + 2;
}

function labelKeyFor(step: "company" | "shop" | "verification"): string {
  return SELLER_ONBOARDING_STEPS.find((entry) => entry.id === step)?.labelKey ?? "";
}

function StepperItem({
  index,
  label,
  complete,
  active,
  href,
}: {
  index: number;
  label: string;
  complete: boolean;
  active: boolean;
  href: string | null;
}) {
  const body = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-full text-[0.625rem] font-semibold",
          complete && !active
            ? "bg-accent text-primary-foreground"
            : active
              ? "border-2 border-accent text-accent"
              : "border border-border text-muted-foreground",
        )}
      >
        {complete && !active ? <Check className="size-3" /> : index}
      </span>
      <span
        className={cn(
          "hidden truncate text-xs sm:inline",
          active ? "font-semibold text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
    </>
  );

  return (
    <li className="flex min-w-0 flex-1 items-center gap-1.5 last:flex-none">
      {href ? (
        <a
          href={href}
          className="flex min-w-0 items-center gap-1.5 rounded-full px-1 py-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          {body}
        </a>
      ) : (
        <span
          className="flex min-w-0 items-center gap-1.5 px-1 py-0.5"
          aria-current={active ? "step" : undefined}
        >
          {body}
        </span>
      )}
    </li>
  );
}
