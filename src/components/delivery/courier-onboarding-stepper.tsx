import { Check } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { getServerI18n } from "@/i18n/server";
import {
  COURIER_ONBOARDING_STEP_COUNT,
  COURIER_ONBOARDING_STEPS,
  completedCourierStepCount,
  currentCourierOnboardingStep,
  courierOnboardingHref,
  isCourierStepComplete,
  stepIndexOf,
  type CourierOnboardingState,
  type CourierOnboardingStep,
} from "@/features/delivery/courier-onboarding";

/**
 * Progress across the courier registration pages.
 *
 * The labels collapse below `sm` into one "Step 2 of 5 — Personal details" line for the same reason
 * the seller stepper does it: five labelled columns do not fit a 320px screen, and a stepper you have
 * to scroll sideways to read is not progress.
 */
export async function CourierOnboardingStepper({
  state,
  active,
}: {
  state: CourierOnboardingState;
  active: CourierOnboardingStep | "review";
}) {
  const { t } = await getServerI18n();

  const total = COURIER_ONBOARDING_STEP_COUNT;
  const done = completedCourierStepCount(state);
  const resume = currentCourierOnboardingStep(state);
  const position = active === "review" ? total : stepIndexOf(active) + 1;
  // Review is the last position, not an extra step, so the bar still reports the steps actually
  // saved: an applicant who jumps to the review page early sees 4 of 5 filled, not a full bar.
  const filled = Math.min(done + 1, total);
  const labelKey =
    active === "review"
      ? "delivery.courierOnboarding.steps.review"
      : (COURIER_ONBOARDING_STEPS.find((entry) => entry.id === active)?.labelKey ?? "");

  return (
    <div className="mb-6">
      <p className="text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        {t("delivery.courierOnboarding.stepOf", {
          current: String(position),
          total: String(total),
          step: t(labelKey),
        })}
      </p>

      <div
        role="progressbar"
        aria-label={t("delivery.courierOnboarding.progressAria", {
          done: String(done),
          total: String(total),
        })}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={filled}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-muted"
      >
        <span
          className="block h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
          style={{ width: `${Math.min(100, (filled / total) * 100)}%` }}
        />
      </div>

      <ol
        className="mt-3 flex items-center gap-1.5"
        aria-label={t("delivery.courierOnboarding.stepsAria")}
      >
        {COURIER_ONBOARDING_STEPS.map((step, offset) => {
          const complete = isCourierStepComplete(step.id, state);

          return (
            <StepperItem
              key={step.id}
              index={offset + 1}
              label={t(step.labelKey)}
              complete={complete}
              active={active === step.id}
              // A finished step can be reopened to correct an answer; an unreached one has
              // nothing to show, and the server refuses it too.
              href={
                active === step.id
                  ? null
                  : complete || resume === step.id
                    ? courierOnboardingHref(step.id)
                    : null
              }
            />
          );
        })}
      </ol>
    </div>
  );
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
