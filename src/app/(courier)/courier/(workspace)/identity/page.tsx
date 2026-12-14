import type { Metadata } from "next";
import { ArrowLeft, BellRing, Camera, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { IdentityCapture } from "@/components/courier/identity-capture";
import {
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  isIdentitySlotType,
  identityReviewState,
  supersededIdentityDocumentIds,
} from "@/features/delivery/identity-rules";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { getIdentityCycleForCourier, type IdentityCycle } from "@/server/delivery/identity";
import {
  getCourierProfileByUser,
  listCourierDocuments,
  listCourierNotifications,
} from "@/server/delivery/queries";
import { requireCourier } from "@/server/auth/guards";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.identity.title"),
    description: t("delivery.identity.intro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierIdentityPage() {
  return (
    <Suspense fallback={<IdentitySkeleton />}>
      <IdentityContent />
    </Suspense>
  );
}

async function IdentityContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireCourier("/courier/identity"),
  ]);
  const profile = await getCourierProfileByUser(actor.id);
  if (!profile) return null;

  const documents = await listCourierDocuments(profile.id);
  const captures = documents.filter((document) => isIdentitySlotType(document.type));
  const state = identityReviewState(captures);
  const awaitingDecision = state === "pending_review";
  const verified = state === "verified";
  const captureNeeded = state === "not_started" || state === "needs_attention";
  const cycle = await getIdentityCycleForCourier(profile.id);
  const superseded = supersededIdentityDocumentIds(captures);
  const replacementsExhausted = cycle !== null && cycle.remaining === 0;

  return (
    <>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.verificationTitle")}
        title={t("delivery.identity.title")}
        description={t("delivery.identity.intro")}
        action={
          <>
            <IdentityStatusBanner state={state} t={t} />
            <Button asChild variant="ghost" size="sm">
              <Link href="/courier/settings/verification">
                <ArrowLeft className="size-4" aria-hidden="true" />
                {t("delivery.courierApp.settings.title")}
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="grid gap-4">
          {awaitingDecision || verified ? (
            <CourierPanel className="p-4 sm:p-5">
              <IdentityConfirmation verified={verified} t={t} />
              {/* A newer capture always supersedes an approved one, so the courier is
                never locked out of replacing a document an administrator asked to see again. */}
              {replacementsExhausted ? (
                <div className="mt-4">
                  <ReplacementLimitNotice t={t} />
                </div>
              ) : (
                <details className="mt-4 rounded-xl border border-border/70 bg-surface-sunken/35">
                  <summary className="cursor-pointer px-3 py-2.5 text-[0.8125rem] font-medium">
                    {t("delivery.identity.replaceHeading")}
                  </summary>
                  <div className="grid gap-3 border-t border-border/60 px-3 py-3">
                    <IdentityCapture intro={t("delivery.identity.replaceIntro")} />
                    <ReplacementAllowance cycle={cycle} t={t} />
                  </div>
                </details>
              )}
            </CourierPanel>
          ) : null}

          {captureNeeded ? (
            <CourierPanel className="overflow-hidden">
              <CourierPanelHeading icon={Camera} title={t("delivery.identity.captureHeading")} />
              <div className="p-4 sm:p-5">
                {replacementsExhausted ? (
                  <ReplacementLimitNotice t={t} />
                ) : (
                  <div className="grid gap-3">
                    <IdentityCapture
                      intro={
                        state === "needs_attention"
                          ? t("delivery.identity.resubmitIntro")
                          : t("delivery.identity.captureIntro")
                      }
                    />
                    <ReplacementAllowance cycle={cycle} t={t} />
                  </div>
                )}
              </div>
            </CourierPanel>
          ) : null}
        </div>

        <div className="grid gap-4">
          <IdentityDecisions userId={actor.id} t={t} formatDate={formatDate} />

          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={ShieldCheck}
              title={t("delivery.identity.historyHeading", { count: captures.length })}
            />
            {captures.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                {t("delivery.identity.noCaptures")}
              </p>
            ) : (
              <ul className="divide-y divide-border/60">
                {captures.map((document) => (
                  <li
                    key={document.id}
                    className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 py-3.5 sm:px-5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium">
                        {t(`delivery.documentTypes.${document.type}`)}
                      </p>
                      <p className="mt-0.5 text-[0.6875rem] text-muted-foreground tabular-nums">
                        {formatDate(document.createdAt)} · {Math.ceil(document.byteSize / 1024)} KB
                      </p>
                      {document.reviewNote ? (
                        <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                          {document.reviewNote}
                        </p>
                      ) : null}
                    </div>
                    {superseded.has(document.id) ? (
                      <div className="grid shrink-0 justify-items-end gap-1">
                        <Badge tone="neutral">{t("delivery.identity.superseded")}</Badge>
                        <p className="text-[0.6875rem] text-muted-foreground">
                          {t("delivery.identity.earlierDecision", {
                            status: t(DOCUMENT_STATUS_LABEL_KEYS[document.status]),
                          })}
                        </p>
                      </div>
                    ) : (
                      <Badge tone={documentStatusTone(document.status)}>
                        {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CourierPanel>
        </div>
      </div>
    </>
  );
}

/**
 * The notification interface for identity decisions: what an administrator
 * decided, which capture it concerned, and the explanation they were required
 * to give. Payloads hold references only, never a link into private storage.
 */
async function IdentityDecisions({
  userId,
  t,
  formatDate,
}: {
  userId: string;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const notices = await listCourierNotifications(userId);
  // Stored keys are plain strings; the dictionary lookup is the typed boundary.
  const label = (key: string) => t(key as Parameters<typeof t>[0]);

  return (
    <CourierPanel className="overflow-hidden">
      <CourierPanelHeading
        icon={BellRing}
        title={label("delivery.notifications.courierNotificationsTitle")}
      />
      <p className="px-4 pt-3 text-[0.6875rem] leading-5 text-muted-foreground sm:px-5">
        {label("delivery.notifications.courierNotificationsAbout")}
      </p>
      {notices.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">
          {label("delivery.notifications.courierNotificationsEmpty")}
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {notices.map((notice) => {
            const data = noticePayload(notice.data);
            return (
              <li key={notice.id} className="px-4 py-3.5 sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-xs font-medium">{label(notice.titleKey)}</p>
                  <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                    {formatDate(notice.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 text-[0.6875rem] leading-5 text-muted-foreground">
                  {label(notice.bodyKey)}
                </p>
                {data.documentType ? (
                  <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                    {label(`delivery.documentTypes.${data.documentType}`)}
                  </p>
                ) : null}
                {data.note ? (
                  <p className="mt-1 rounded-lg border border-border/70 bg-surface-sunken/40 p-2 text-[0.6875rem] leading-5">
                    {data.note}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </CourierPanel>
  );
}

/** Notification payloads are untrusted JSON; only these two fields are read. */
function noticePayload(data: unknown): { documentType?: string; note?: string } {
  if (typeof data !== "object" || data === null) return {};
  const record = data as Record<string, unknown>;
  return {
    documentType: typeof record.documentType === "string" ? record.documentType : undefined,
    note: typeof record.note === "string" ? record.note : undefined,
  };
}

const STATE_LABEL_KEYS = {
  not_started: "delivery.identity.states.not_started",
  pending_review: "delivery.identity.states.pending_review",
  needs_attention: "delivery.identity.states.needs_attention",
  verified: "delivery.identity.states.verified",
} as const;

/** The exact post-submission message an administrator's decision is measured against. */
function ReplacementAllowance({ cycle, t }: { cycle: IdentityCycle | null; t: ServerI18n["t"] }) {
  if (!cycle || cycle.initialPending) return null;
  return (
    <p className="text-[0.6875rem] leading-5 text-muted-foreground">
      {t("delivery.identity.replacementsRemaining", {
        count: cycle.remaining,
        limit: cycle.limit,
      })}{" "}
      {t("delivery.identity.limitRule")}
    </p>
  );
}

function ReplacementLimitNotice({ t }: { t: ServerI18n["t"] }) {
  return (
    <div
      role="status"
      className="rounded-xl border border-border/70 bg-surface-sunken/40 p-3 text-xs leading-5"
    >
      <p className="flex items-center gap-2 font-medium">
        <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {t("delivery.identity.limitReachedHeading")}
      </p>
      <p className="mt-1 text-muted-foreground">{t("delivery.identity.limitReachedBody")}</p>
    </div>
  );
}

function IdentityStatusBanner({
  state,
  t,
}: {
  state: ReturnType<typeof identityReviewState>;
  t: ServerI18n["t"];
}) {
  const tone =
    state === "verified"
      ? "success"
      : state === "needs_attention"
        ? "clay"
        : state === "pending_review"
          ? "accent"
          : "neutral";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge tone={tone}>{t(STATE_LABEL_KEYS[state])}</Badge>
      <p className="min-w-0 text-[0.6875rem] leading-5 text-muted-foreground">
        {t(`delivery.identity.stateNotes.${state}`)}
      </p>
    </div>
  );
}

/** The exact post-submission message an administrator's decision is measured against. */
function IdentityConfirmation({ verified, t }: { verified: boolean; t: ServerI18n["t"] }) {
  const lines = [
    t("delivery.identity.confirmation.submitted"),
    verified
      ? t("delivery.identity.confirmation.approved")
      : t("delivery.identity.confirmation.review"),
    t("delivery.identity.confirmation.reviewTime"),
    t("delivery.identity.confirmation.continue"),
  ];

  return (
    <div>
      <h2 className="text-[0.8125rem] font-semibold">
        {t("delivery.identity.confirmation.heading")}
      </h2>
      <ul className="mt-2 space-y-1.5">
        {lines.map((line) => (
          <li key={line} className="flex gap-2 text-xs leading-5">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span>{line}</span>
          </li>
        ))}
      </ul>
      {verified ? null : (
        <p className="mt-2 text-[0.6875rem] leading-5 text-muted-foreground">
          {t("delivery.identity.confirmation.estimateNote")}
        </p>
      )}
    </div>
  );
}

async function IdentitySkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-8 w-52" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export const instant = false;
