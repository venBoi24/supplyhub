import type { Metadata } from "next";
import { Flag } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveShipmentDisputeAction } from "@/features/delivery/actions";
import { listOpenDisputes } from "@/server/delivery/disputes";
import { requireAdmin } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

import { DeliveryNav, Empty, Section } from "../_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.disputesTitle"),
    description: t("delivery.admin.disputesIntro"),
    robots: { index: false, follow: false },
  };
}

const OUTCOMES = ["RESOLVED", "REJECTED", "CLOSED"] as const;

const OUTCOME_LABEL_KEYS = {
  RESOLVED: "delivery.admin.disputeOutcomeResolved",
  REJECTED: "delivery.admin.disputeOutcomeRejected",
  CLOSED: "delivery.admin.disputeOutcomeClosed",
} as const;

export default function AdminDisputesPage() {
  return (
    <Suspense fallback={<DisputesSkeleton />}>
      <DisputesContent />
    </Suspense>
  );
}

async function DisputesContent() {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const disputes = await listOpenDisputes();

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("delivery.admin.disputesTitle")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("delivery.admin.disputesIntro")}
        </p>
      </div>

      <div className="mt-4">
        <DeliveryNav active="/admin/delivery/disputes" t={t} />
      </div>

      <div className="mt-3">
        <Section icon={Flag} title={t("delivery.admin.disputesCount", { count: disputes.length })}>
          {disputes.length === 0 ? (
            <Empty label={t("delivery.admin.emptyDisputes")} />
          ) : (
            <ul className="divide-y divide-border">
              {disputes.map((dispute) => (
                <li key={dispute.id} className="space-y-3 px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/admin/delivery/shipments/${dispute.shipment.id}`}
                          className="rounded-sm font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          {dispute.shipment.shipmentNumber}
                        </Link>
                        <Badge tone="neutral">
                          {t(`delivery.statuses.disputeParty.${dispute.party}`)}
                        </Badge>
                        <ShipmentStatusBadge status={dispute.shipment.status} t={t} />
                      </p>
                      <p className="mt-1.5 text-sm font-medium">{dispute.reason}</p>
                      {dispute.detail ? (
                        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                          {dispute.detail}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {t("delivery.admin.disputePartyLabel")} ·{" "}
                        {dispute.openedBy?.name ?? dispute.openedBy?.email ?? "—"} ·{" "}
                        {t("delivery.admin.disputeOpenedOn", {
                          date: formatDate(dispute.createdAt),
                        })}
                      </p>
                    </div>
                    <Badge tone="accent">{t(`delivery.statuses.dispute.${dispute.status}`)}</Badge>
                  </div>

                  <ActionForm
                    action={resolveShipmentDisputeAction}
                    submitLabel={t("delivery.admin.disputeSubmit")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                  >
                    <input type="hidden" name="disputeId" value={dispute.id} />
                    <Field
                      label={t("delivery.admin.disputeOutcomeLabel")}
                      htmlFor={`outcome-${dispute.id}`}
                    >
                      <Select id={`outcome-${dispute.id}`} name="outcome" required>
                        {OUTCOMES.map((outcome) => (
                          <option key={outcome} value={outcome}>
                            {t(OUTCOME_LABEL_KEYS[outcome])}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field
                      label={t("delivery.admin.disputeResolutionLabel")}
                      htmlFor={`resolution-${dispute.id}`}
                    >
                      <Input
                        id={`resolution-${dispute.id}`}
                        name="resolution"
                        required
                        minLength={3}
                        maxLength={2000}
                      />
                    </Field>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

async function DisputesSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-3xl" />
      <Skeleton className="mt-3 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
