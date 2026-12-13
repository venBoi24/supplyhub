import { Check } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { getServerI18n } from "@/i18n/server";
import {
  VERIFICATION_STEPS,
  VERIFICATION_SUMMARY_HREF,
  canOpenVerificationStep,
  isVerificationStepComplete,
  type VerificationFlowStep,
  type VerificationProgress,
} from "@/features/vendors/verification";

/**
 * Where step four is, and how much of it is done.
 *
 * Step four is four screens, so the seller needs two answers on every one of them: which capture is
 * on screen now, and how many of the three are actually on file. `done` comes from the stored
 * `vendor_documents` rows rather than from anything the browser remembers, which is why a refresh, a
 * different device, or a phone that died mid-capture all show the same bar.
 *
 * Labels collapse below `sm` into the "Verification · capture 2 of 3" line above the bar for the same
 * reason the outer stepper does it: three labelled columns do not fit a 320px screen, and a
 * progress indicator you have to scroll sideways to read is not one.
 */
export async function VerificationStepTracker({
  progress,
  active,
}: {
  progress: VerificationProgress;
  active: VerificationFlowStep;
}) {
  const { t } = await getServerI18n();

  const total = VERIFICATION_STEPS.length;
  const done = progress.completedSteps;
  const index = VERIFICATION_STEPS.findIndex((entry) => entry.id === active);
  const position = index === -1 ? total : index + 1;

  return (
    <div className="mb-5">
      <p className="text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        {t("studio.onboarding.stepOfCaptures", {
          current: String(position),
          total: String(total),
          done: String(done),
        })}
      </p>

      <div
        role="progressbar"
        aria-label={t("studio.onboarding.captureProgressAria", {
          done: String(done),
          total: String(total),
        })}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-muted"
      >
        <span
          className="block h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
          style={{ width: `${(done / total) * 100}%` }}
        />
      </div>

      <ol
        className="mt-3 flex items-center gap-1.5"
        aria-label={t("studio.onboarding.captureStepsAria")}
      >
        {VERIFICATION_STEPS.map((step) => {
          const complete = isVerificationStepComplete(step.id, progress);
          const isActive = active === step.id;
          const reopenable = !isActive && canOpenVerificationStep(step.id, progress);

          const body = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full text-[0.625rem] font-semibold",
                  complete && !isActive
                    ? "bg-accent text-primary-foreground"
                    : isActive
                      ? "border-2 border-accent text-accent"
                      : "border border-border text-muted-foreground",
                )}
              >
                {complete && !isActive ? <Check className="size-3" /> : step.order}
              </span>
              <span
                className={cn(
                  "hidden truncate text-xs sm:inline",
                  isActive ? "font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                {t(step.labelKey)}
              </span>
            </>
          );

          return (
            <li key={step.id} className="flex min-w-0 flex-1 items-center gap-1.5 last:flex-none">
              {reopenable ? (
                <a
                  href={step.href}
                  className="flex min-w-0 items-center gap-1.5 rounded-full px-1 py-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                >
                  {body}
                </a>
              ) : (
                <span
                  className="flex min-w-0 items-center gap-1.5 px-1 py-0.5"
                  aria-current={isActive ? "step" : undefined}
                >
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {/* The summary is the end of the sequence rather than a fourth capture, so it earns a text
          link only once nothing is owed — the same `ready` rule the server guard applies. */}
      {active !== "summary" && progress.ready ? (
        <p className="mt-3 text-xs">
          <a
            href={VERIFICATION_SUMMARY_HREF}
            className="rounded text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {t("studio.onboarding.reviewCaptures")}
          </a>
        </p>
      ) : null}
    </div>
  );
}
