import { Check, Circle } from "lucide-react";

import {
  courierPresentationSteps,
  type CourierPresentationStepStatus,
} from "@/features/delivery/courier-presentation";
import type {
  CourierOnboardingState,
  CourierOnboardingStep,
} from "@/features/delivery/courier-onboarding";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";

const STATUS_LABEL_KEYS: Record<CourierPresentationStepStatus, string> = {
  done: "delivery.courierApp.application.stepStatusDone",
  current: "delivery.courierApp.application.stepStatusCurrent",
  pending: "delivery.courierApp.application.stepStatusPending",
};

/**
 * Progress across the courier application, shown as the six-step journey the applicant is walked
 * through. Links only point at backend steps the guard already permits.
 */
export async function CourierOnboardingStepper({
  state,
  active = null,
  className,
}: {
  state: CourierOnboardingState;
  active?: CourierOnboardingStep | "review" | null;
  className?: string;
}) {
  const { t } = await getServerI18n();
  const steps = courierPresentationSteps(state, active);
  const total = steps.length;
  const done = steps.filter((step) => step.status === "done").length;
  const current = steps.find((step) => step.status === "current") ?? null;
  const position = current ? current.index : Math.min(done + 1, total);
  const filled = Math.max(done, position);
  const heading = current ? t(current.labelKey) : t("delivery.courierApp.application.steps.review");

  return (
    <section
      className={cn("mb-6", className)}
      aria-label={t("delivery.courierApp.application.stepsHeading")}
    >
      <div className="courier-glass p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[0.6875rem] font-semibold tracking-[0.16em] text-accent uppercase">
              {t("delivery.courierApp.application.stepsHeading")}
            </p>
            <p className="mt-1 font-display text-lg leading-tight font-semibold tracking-[-0.02em] text-balance">
              {t("delivery.courierOnboarding.stepOf", {
                current: String(position),
                total: String(total),
                step: heading,
              })}
            </p>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {t("delivery.courierApp.application.stepsSummary", {
              done: String(done),
              total: String(total),
            })}
          </p>
        </div>

        <div
          role="progressbar"
          aria-label={t("delivery.courierOnboarding.progressAria", {
            done: String(done),
            total: String(total),
          })}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={filled}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-muted"
        >
          <span
            className="block h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
            style={{ width: `${Math.min(100, (filled / total) * 100)}%` }}
          />
        </div>

        <ol
          className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6"
          aria-label={t("delivery.courierOnboarding.stepsAria")}
        >
          {steps.map((step) => (
            <StepperItem
              key={step.key}
              index={step.index}
              label={t(step.labelKey)}
              statusLabel={t(STATUS_LABEL_KEYS[step.status])}
              status={step.status}
              href={step.href}
            />
          ))}
        </ol>
      </div>
    </section>
  );
}

function StepperItem({
  index,
  label,
  statusLabel,
  status,
  href,
}: {
  index: number;
  label: string;
  statusLabel: string;
  status: CourierPresentationStepStatus;
  href: string | null;
}) {
  const body = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold",
          status === "done"
            ? "bg-success/15 text-success ring-1 ring-success/35"
            : status === "current"
              ? "bg-accent text-accent-foreground"
              : "bg-surface-muted text-muted-foreground ring-1 ring-border/80",
        )}
      >
        {status === "done" ? (
          <Check className="size-3.5" />
        ) : status === "current" ? (
          index
        ) : (
          <Circle className="size-1.5 fill-current" />
        )}
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            "block text-[0.75rem] leading-4 font-medium text-balance",
            status === "current"
              ? "text-foreground"
              : status === "done"
                ? "text-foreground/80"
                : "text-muted-foreground",
          )}
        >
          {label}
        </span>
        <span
          className={cn(
            "mt-0.5 block text-[0.625rem] leading-3 font-medium tracking-wide uppercase",
            status === "done"
              ? "text-success/80"
              : status === "current"
                ? "text-accent"
                : "text-muted-foreground/70",
          )}
        >
          {statusLabel}
        </span>
      </span>
    </>
  );

  const baseClass = cn(
    "flex h-full min-w-0 items-start gap-2 rounded-xl border px-2.5 py-2.5 transition-colors",
    status === "done"
      ? "border-success/20 bg-success/5"
      : status === "current"
        ? "border-accent/45 bg-accent-soft"
        : "border-border/60 bg-surface-sunken/35",
  );

  return (
    <li className="min-w-0">
      {href ? (
        <a
          href={href}
          className={cn(
            baseClass,
            "hover:border-accent/60 hover:bg-surface-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
          )}
        >
          {body}
        </a>
      ) : (
        <span className={baseClass} aria-current={status === "current" ? "step" : undefined}>
          {body}
        </span>
      )}
    </li>
  );
}
