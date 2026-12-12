import type { Metadata } from "next";
import Link from "next/link";
import { cache, Suspense } from "react";
import { ChevronLeft } from "lucide-react";

import { ClearCourierHandoffParam } from "@/components/delivery/clear-courier-handoff-param";
import { CourierSlotCard } from "@/components/delivery/courier-verification-slot";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { Notice } from "@/components/ui/notice";
import { searchParamValue } from "@/features/admin/filters";
import { COURIER_VERIFICATION_SLOTS } from "@/features/delivery/verification-rules";
import { getServerI18n } from "@/i18n/server";
import type { Translator } from "@/i18n/dictionary";
import { requireCourierOnboardingAccess } from "@/server/auth/guards";
import { redeemCourierHandoff } from "@/server/delivery/courier-verification-handoff";

import type { DeliveryDocumentType } from "@/generated/prisma/enums";

/**
 * Where a scanned courier handoff link lands, on the phone.
 *
 * The token is spent by this render, never by a redirect, and it is not a login: a signed-out phone
 * is sent to the normal sign-in page with this exact URL (token included) as its `next`, so the same
 * courier account that minted the code lands back here after authenticating. A stranger's device
 * that scans the same QR gets a refusal and cannot tell whether the code was real.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.verification.handoff.title"),
    robots: { index: false, follow: false },
  };
}

const claimHandoff = cache(async (token: string, actorId: string) =>
  redeemCourierHandoff({ token, actorId }),
);

export default function CourierHandoffPage({
  searchParams,
}: PageProps<"/courier/register/verification/handoff">) {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <HandoffContent searchParams={searchParams} />
    </Suspense>
  );
}

async function HandoffContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/register/verification/handoff">["searchParams"];
}) {
  const { t } = await getServerI18n();
  const query = await searchParams;
  const token = searchParamValue(query.handoff);

  if (!token) {
    const stale = searchParamValue(query.handoffState);
    return (
      <HandoffRefusal
        t={t}
        state={stale === "claimed" || stale === "other-account" ? stale : "invalid"}
      />
    );
  }

  const access = await requireCourierOnboardingAccess(
    "verification",
    `/courier/register/verification/handoff?handoff=${encodeURIComponent(token)}`,
  );
  const outcome = await claimHandoff(token, access.actor.id);

  if (outcome.status !== "claimed") {
    return <HandoffRefusal t={t} state={outcome.status} />;
  }

  const row = access.row;
  if (!row) return <HandoffRefusal t={t} state="invalid" />;

  const type = String(outcome.slot) as DeliveryDocumentType;
  const slot = COURIER_VERIFICATION_SLOTS.find((entry) => entry.type === type);
  if (!slot) return <HandoffRefusal t={t} state="invalid" />;

  let latest: (typeof row.documents)[number] | null = null;
  for (const document of row.documents) {
    if (document.type === type) latest = document;
  }

  return (
    <>
      <ClearCourierHandoffParam state="claimed" />

      <CourierStepHead
        title={t("delivery.verification.handoff.title")}
        description={t("delivery.verification.handoff.intro", {
          courierName: outcome.courierName,
        })}
      />

      <Notice tone="info" className="mb-4">
        {t("delivery.verification.handoff.deskHint")}
      </Notice>

      <div className="max-w-md space-y-4">
        <CourierSlotCard
          slot={slot.type}
          label={t(slot.labelKey)}
          hint={t(slot.hintKey)}
          cameraOnly={slot.cameraOnly}
          acceptsPdf={slot.acceptsPdf}
          required
          frozen={row.applicationStatus !== "DRAFT"}
          allowHandoff={false}
          handoffToken={token}
          document={
            latest
              ? {
                  id: latest.id,
                  status: latest.status,
                  previewUrl:
                    latest.contentType === "application/pdf"
                      ? null
                      : `/api/delivery/documents/${latest.id}`,
                  takenAt: latest.createdAt.toISOString(),
                  byteSize: latest.byteSize,
                }
              : null
          }
        />

        <p className="text-xs leading-5 text-muted-foreground">
          {t("delivery.verification.handoff.finishHint")}
        </p>
      </div>
    </>
  );
}

function HandoffRefusal({
  t,
  state,
}: {
  t: Translator;
  state: "claimed" | "other-account" | "invalid";
}) {
  return (
    <div className="max-w-md">
      <ClearCourierHandoffParam state={state} />
      <Notice tone={state === "claimed" ? "info" : "danger"}>
        {t(`delivery.verification.handoff.${state}`)}
      </Notice>
      <p className="mt-4">
        <Link
          href="/courier/register/verification"
          className="inline-flex items-center gap-1 rounded text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          {t("delivery.verification.handoff.backToVerification")}
        </Link>
      </p>
    </div>
  );
}

export const instant = false;
