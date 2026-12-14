import { AlertCircle, CheckCircle2, ClipboardCheck, FileText, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { ActionForm } from "@/components/delivery/action-form";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { resubmitCourierApplicationAction } from "@/features/delivery/actions";
import {
  COURIER_ONBOARDING_STEPS,
  isCourierStepComplete,
  requiredDocumentSlotStates,
  type CourierDocumentSlotState,
} from "@/features/delivery/courier-onboarding";
import { courierReviewStepAction } from "@/features/delivery/courier-onboarding-actions";
import {
  courierLifecycleLabelKey,
  courierLifecycleTone,
  type CourierLifecycle,
} from "@/features/delivery/courier-status";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { LegalAcceptanceChecks } from "@/features/legal/legal-acceptance-form";
import type { LegalAcceptanceControl } from "@/features/legal/ticks";
import type { Translator } from "@/i18n/dictionary";
import { cn } from "@/lib/utils/cn";
import {
  courierStateOf,
  type CourierOnboardingRow,
} from "@/server/delivery/courier-onboarding-row";

/**
 * The courier's application dossier: what is on file, what is still outstanding, and the one
 * decision the courier owns — handing the application in. Status shown here is derived from the
 * same lifecycle the header badge and the administrator read, so "7 of 7 fields" can never be
 * mistaken for "submitted".
 */
export function ApplicationDossier({
  row,
  lifecycle,
  acceptance = [],
  t,
  formatDate,
}: {
  row: CourierOnboardingRow;
  lifecycle: CourierLifecycle;
  acceptance?: readonly LegalAcceptanceControl[];
  t: Translator;
  formatDate: (value: Date | number | string) => string;
}) {
  const sellerManaged = row.registrationSource === "SELLER_MANAGED";
  const state = courierStateOf(row);
  const steps = COURIER_ONBOARDING_STEPS.map((step) => ({
    ...step,
    complete: isCourierStepComplete(step.id, state),
  }));
  const completedSteps = steps.filter((step) => step.complete).length;
  const firstIncomplete = steps.find((step) => !step.complete) ?? null;
  const slots = requiredDocumentSlotStates({
    documents: row.documents,
    vehicleType: row.vehicle?.type ?? null,
    ownerType: row.vehicle?.ownerType ?? null,
    registrationSource: row.registrationSource,
    selfieSkipped: Boolean(row.verificationSkippedAt),
  });
  const blockedSlots = slots.filter((slot) => !slot.satisfied);
  const detailsDone = firstIncomplete === null && blockedSlots.length === 0;

  const isDraft = lifecycle === "not_submitted";
  const isSubmitted = lifecycle === "submitted";
  const isReturned = lifecycle === "resubmission" || lifecycle === "rejected";

  const rail: Array<{
    key: string;
    index: number;
    label: string;
    sub: string | null;
    tone: "done" | "current" | "waiting" | "returned";
  }> = [
    {
      key: "details",
      index: 1,
      label: t("delivery.courier.dossier.stepDetails"),
      sub: t("delivery.courier.dossier.stepDetailsProgress", {
        completed: completedSteps,
        total: COURIER_ONBOARDING_STEPS.length,
      }),
      tone: detailsDone ? "done" : isDraft ? "current" : "returned",
    },
    {
      key: "review",
      index: 2,
      label: t("delivery.courier.dossier.stepReview"),
      sub: isDraft
        ? t("delivery.courier.dossier.stepReviewNotYet")
        : isSubmitted
          ? sellerManaged
            ? t("delivery.lifecycle.submittedForSeller")
            : t("delivery.courier.dossier.stepReviewWaiting")
          : t("delivery.courier.dossier.stepReviewDecided"),
      tone: isDraft ? "waiting" : isSubmitted ? "current" : "done",
    },
    {
      key: "decision",
      index: 3,
      label: t("delivery.courier.dossier.stepDecision"),
      sub: isSubmitted
        ? t("delivery.courier.dossier.stepDecisionPending")
        : isReturned
          ? lifecycle === "rejected"
            ? t("delivery.lifecycle.rejected")
            : t("delivery.courier.dossier.stepDecisionRejected")
          : null,
      tone: isSubmitted ? "waiting" : isReturned ? "returned" : "waiting",
    },
  ];

  const outstanding: Array<{ key: string; label: string }> = [];
  if (isDraft) {
    for (const step of steps) {
      if (!step.complete) {
        outstanding.push({ key: `step-${step.id}`, label: t(step.labelKey) });
      }
    }
  }
  for (const slot of blockedSlots) {
    outstanding.push({ key: `doc-${slot.type}`, label: slotLabel(slot, t) });
  }

  return (
    <section
      aria-labelledby="application-dossier-heading"
      className="courier-glass mb-3 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="size-4 text-accent" aria-hidden="true" />
          <h2 id="application-dossier-heading" className="text-[0.8125rem] font-semibold">
            {t("delivery.courier.dossier.heading")}
          </h2>
        </div>
        <Badge tone={courierLifecycleTone(lifecycle)}>
          {t(courierLifecycleLabelKey(lifecycle, row.registrationSource))}
        </Badge>
      </div>

      <div className="space-y-4 px-4 py-4">
        <p className="max-w-3xl text-xs leading-5 text-muted-foreground">
          {isDraft
            ? t("delivery.courier.dossier.introDraft")
            : isReturned
              ? t("delivery.courier.dossier.introReturned")
              : t("delivery.courier.dossier.introReview")}
        </p>

        <ol className="grid gap-2 sm:grid-cols-3">
          {rail.map((node) => (
            <li
              key={node.key}
              className={cn(
                "flex items-start gap-2.5 rounded-xl border px-3 py-2.5",
                node.tone === "done" && "border-success/30 bg-success/10",
                node.tone === "current" && "border-accent/40 bg-accent-soft/60",
                node.tone === "waiting" && "border-border/70 bg-surface-sunken/40",
                node.tone === "returned" && "border-clay/40 bg-clay-soft/50",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[0.625rem] tabular-nums",
                  node.tone === "done" && "text-success",
                  node.tone === "current" && "bg-accent text-primary-foreground",
                  node.tone === "waiting" && "bg-surface-muted text-muted-foreground",
                  node.tone === "returned" && "text-clay",
                )}
                aria-hidden="true"
              >
                {node.tone === "done" ? (
                  <CheckCircle2 className="size-4" />
                ) : node.tone === "returned" ? (
                  <AlertCircle className="size-4" />
                ) : (
                  node.index
                )}
              </span>
              <div className="min-w-0">
                <p className="text-xs leading-5 font-semibold">{node.label}</p>
                {node.sub ? (
                  <p className="text-[0.6875rem] leading-4 text-muted-foreground">{node.sub}</p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>

        {isDraft ? (
          <>
            <div>
              <h3 className="text-xs font-semibold">
                {t("delivery.courier.dossier.detailsTitle")}
              </h3>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {steps.map((step) => {
                  const lines = dossierLines(step.id, row, t);
                  return (
                    <div
                      key={step.id}
                      className={cn(
                        "rounded-xl border p-3",
                        step.complete
                          ? "border-border/70 bg-surface-sunken/40"
                          : "border-danger/40 bg-surface-muted",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold">{t(step.labelKey)}</p>
                        <Badge tone={step.complete ? "success" : "clay"}>
                          {step.complete
                            ? t("delivery.courier.dossier.stepDone")
                            : t("delivery.courier.dossier.stepMissing")}
                        </Badge>
                      </div>
                      <ul className="mt-2 space-y-1 text-xs leading-5 text-muted-foreground">
                        {(lines.length > 0 ? lines : [t("common.empty")]).map((line) => (
                          <li key={line} className="break-words">
                            {line}
                          </li>
                        ))}
                      </ul>
                      <Link
                        href={step.href}
                        className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-accent underline underline-offset-4 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {t("delivery.courier.dossier.editStep")}
                      </Link>
                    </div>
                  );
                })}

                <DocumentsCard slots={slots} blockedCount={blockedSlots.length} t={t} wide />
              </div>
            </div>

            <div className="rounded-xl border border-border/70 bg-surface-sunken/35 p-3">
              {outstanding.length === 0 ? (
                <p className="flex items-start gap-2 text-xs leading-5">
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-success"
                    aria-hidden="true"
                  />
                  <span>
                    <span className="font-semibold">
                      {t("delivery.courier.dossier.outstandingTitle")}:{" "}
                    </span>
                    <span className="text-muted-foreground">
                      {t("delivery.courier.dossier.outstandingComplete")}
                    </span>
                  </span>
                </p>
              ) : (
                <>
                  <p className="text-xs font-semibold">
                    {t("delivery.courier.dossier.outstandingTitle")}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.dossier.outstandingHint")}
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {outstanding.map((item) => (
                      <li
                        key={item.key}
                        className="flex items-center gap-2 rounded-lg border border-border/70 bg-surface-sunken/40 px-3 py-2 text-xs"
                      >
                        <AlertCircle className="size-4 shrink-0 text-clay" aria-hidden="true" />
                        <span className="break-words">{item.label}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            {!sellerManaged && firstIncomplete === null && blockedSlots.length === 0 ? (
              <div className="rounded-xl border border-accent/30 bg-accent-soft/30 p-4">
                <p className="font-display text-sm font-semibold tracking-[-0.01em]">
                  {t("delivery.courier.dossier.confirmTitle")}
                </p>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
                  {t("delivery.courier.dossier.confirmIntro")}
                </p>
                <div className="mt-4">
                  <ActionForm
                    action={courierReviewStepAction}
                    submitLabel={t("delivery.courierOnboarding.confirmSubmit")}
                    pendingLabel={t("delivery.courierOnboarding.submitting")}
                    size="md"
                  >
                    <label className="flex items-start gap-3 text-xs leading-5">
                      <input
                        id="dossier-consent"
                        name="consent"
                        type="checkbox"
                        value="true"
                        required
                        className="mt-0.5 size-4 shrink-0 rounded border-border"
                      />
                      <span>{t("delivery.courierOnboarding.consent")}</span>
                    </label>
                    <LegalAcceptanceChecks
                      documents={acceptance}
                      heading={t("legal.acceptHeading")}
                    />
                  </ActionForm>
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        {isSubmitted ? (
          <div className="space-y-2">
            <Notice tone="info">
              <span className="font-medium">{t("delivery.courier.dossier.waitingTitle")}</span>
              <span className="mt-1 block">{t("delivery.courier.dossier.waitingBody")}</span>
            </Notice>
            {row.submittedAt ? (
              <p className="text-xs text-muted-foreground tabular-nums">
                {t("delivery.courier.dossier.submittedOnLabel")}: {formatDate(row.submittedAt)}
              </p>
            ) : null}
          </div>
        ) : null}

        {isReturned ? (
          <>
            <Notice tone="danger">
              <span className="font-medium">{t("delivery.courier.dossier.rejectedHeading")}</span>
              <span className="mt-1 block">
                {row.rejectionReason ??
                  row.reviewNote ??
                  t("delivery.courier.dossier.rejectedBody")}
              </span>
            </Notice>

            <div className="grid gap-2 sm:grid-cols-2">
              <DocumentsCard slots={slots} blockedCount={blockedSlots.length} t={t} />
              <div className="rounded-xl border border-accent/30 bg-accent-soft/30 p-4">
                <p className="font-display text-sm font-semibold tracking-[-0.01em]">
                  {t("delivery.courier.dossier.resubmitTitle")}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("delivery.courier.dossier.resubmitHint")}
                </p>
                <div className="mt-3">
                  <ActionForm
                    action={resubmitCourierApplicationAction}
                    submitLabel={t("delivery.courier.resubmit")}
                    pendingLabel={t("delivery.common.saving")}
                    size="md"
                  />
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

function DocumentsCard({
  slots,
  blockedCount,
  t,
  wide = false,
}: {
  slots: readonly CourierDocumentSlotState[];
  blockedCount: number;
  t: Translator;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border/70 bg-surface-sunken/40 p-3",
        wide && "sm:col-span-2",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="size-4 text-accent" aria-hidden="true" />
          <p className="text-xs font-semibold">{t("delivery.courier.dossier.documentsTitle")}</p>
        </div>
        <Badge tone={blockedCount === 0 ? "success" : "clay"}>
          {blockedCount === 0
            ? t("delivery.courier.dossier.stepDone")
            : t("delivery.courier.dossier.stepMissing")}
        </Badge>
      </div>
      <ul className="mt-2 divide-y divide-border/60">
        {slots.map((slot) => (
          <li
            key={slot.type}
            className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
          >
            <span className="text-xs">{t(`delivery.documentTypes.${slot.type}`)}</span>
            {slot.deferred ? (
              <Badge tone="neutral">{t("delivery.courier.dossier.selfieDeferred")}</Badge>
            ) : slot.status === null ? (
              <Badge tone="clay">{t("delivery.courier.dossier.notUploaded")}</Badge>
            ) : (
              <Badge tone={documentStatusTone(slot.status)}>
                {t(DOCUMENT_STATUS_LABEL_KEYS[slot.status])}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      <Link
        href="/courier/documents"
        className="mt-1 inline-flex min-h-11 items-center gap-2 text-xs font-medium text-accent underline underline-offset-4 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ShieldCheck className="size-4" aria-hidden="true" />
        {t("delivery.courier.dossier.viewDocuments")}
      </Link>
    </div>
  );
}

function slotLabel(slot: CourierDocumentSlotState, t: Translator): string {
  const name = t(`delivery.documentTypes.${slot.type}`);
  if (slot.deferred) return `${name} — ${t("delivery.courier.dossier.selfieDeferred")}`;
  if (slot.status === null) return `${name} — ${t("delivery.courier.dossier.notUploaded")}`;
  return `${name} — ${t(DOCUMENT_STATUS_LABEL_KEYS[slot.status])}`;
}

function dossierLines(
  step: (typeof COURIER_ONBOARDING_STEPS)[number]["id"],
  row: CourierOnboardingRow,
  t: Translator,
): string[] {
  switch (step) {
    case "account":
      return [
        row.legalName,
        row.phone,
        `${row.region}${row.district ? ` · ${row.district}` : ""}`,
      ].filter(Boolean);
    case "personal":
      return [
        row.residentialAddress ?? "",
        [row.emergencyContactName, row.emergencyContactPhone].filter(Boolean).join(" · "),
      ].filter(Boolean);
    case "verification": {
      const vehicle = row.vehicle
        ? [
            t(`delivery.statuses.vehicle.${row.vehicle.type}`),
            [row.vehicle.make, row.vehicle.model].filter(Boolean).join(" "),
            row.vehicle.plateNumber
              ? `${t("auth.vehiclePlateNumber")}: ${row.vehicle.plateNumber}`
              : "",
            row.vehicle.ownerType
              ? [t(`delivery.ownerTypes.${row.vehicle.ownerType}`), row.vehicle.ownerName ?? ""]
                  .filter(Boolean)
                  .join(" ")
              : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "";
      return [
        vehicle || t("delivery.courier.dossier.noVehicle"),
        row.nationalIdNumber ? `${t("auth.nationalIdNumber")}: ${row.nationalIdNumber}` : "",
        row.licenceNumber
          ? `${t("auth.drivingLicenceNumber")}: ${row.licenceNumber}${
              row.licenceClass ? ` (${row.licenceClass})` : ""
            }`
          : "",
      ].filter(Boolean);
    }
    case "service":
      return [
        row.serviceAreas.length > 0
          ? row.serviceAreas
              .map((area) => (area.district ? `${area.region}, ${area.district}` : area.region))
              .join(" · ")
          : t("delivery.courier.dossier.noServiceAreas"),
      ].filter(Boolean);
  }
}
