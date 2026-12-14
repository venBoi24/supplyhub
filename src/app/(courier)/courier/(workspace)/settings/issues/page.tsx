import type { Metadata } from "next";
import { AlertTriangle, MessageSquareWarning, Siren } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import {
  CourierBackLink,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { openShipmentDisputeAction } from "@/features/delivery/actions";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { listCourierShipments } from "@/server/delivery/queries";

/** The categories SupplyHub support can act on. Each one is stored as the report's reason. */
const ISSUE_TYPES = [
  "deliveryIssue",
  "buyerUnavailable",
  "addressProblem",
  "accident",
  "vehicleBreakdown",
  "damagedParcel",
  "paymentDispute",
  "other",
] as const;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settingsIssues.title"),
    description: t("delivery.courierApp.settingsIssues.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsIssuesPage() {
  return (
    <Suspense fallback={<IssuesSkeleton />}>
      <IssuesContent />
    </Suspense>
  );
}

async function IssuesContent() {
  const [{ t }, { courierId }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings/issues"),
  ]);
  const shipments = await listCourierShipments(courierId);
  /** A report is attached to the live assignment, so only an open job can carry a new one. */
  const reportable = shipments.filter((shipment) => shipment.assignments.length > 0);

  const ns = "delivery.courierApp.settingsIssues";

  return (
    <>
      <CourierBackLink
        href="/courier/settings"
        label={t("delivery.courierApp.settings.backSettings")}
      />
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.title")}
        title={t(`${ns}.title`)}
        description={t(`${ns}.description`)}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={MessageSquareWarning}
            title={t(`${ns}.formTitle`)}
            meta={
              <span className="text-xs text-muted-foreground tabular-nums">
                {reportable.length}
              </span>
            }
          />
          <div className="p-4 sm:p-5">
            {reportable.length === 0 ? (
              <Notice tone="info">{t(`${ns}.noOpenDeliveries`)}</Notice>
            ) : (
              <ActionForm
                action={openShipmentDisputeAction}
                submitLabel={t(`${ns}.submitAction`)}
                pendingLabel={t("delivery.common.saving")}
                variant="accent"
                size="md"
              >
                <Field label={t(`${ns}.shipmentLabel`)} htmlFor="issue-shipment">
                  <Select id="issue-shipment" name="shipmentId" required>
                    <option value="">{t("common.selectPlaceholder")}</option>
                    {reportable.map((shipment) => (
                      <option key={shipment.id} value={shipment.id}>
                        {`${shipment.shipmentNumber} · ${shipment.vendor.name} · ${t(
                          `delivery.statuses.shipment.${shipment.status}`,
                        )}`}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t(`${ns}.typeLabel`)} htmlFor="issue-type">
                  <Select id="issue-type" name="reason" required>
                    <option value="">{t("common.selectPlaceholder")}</option>
                    {ISSUE_TYPES.map((type) => (
                      <option key={type} value={t(`delivery.courierApp.issueTypes.${type}`)}>
                        {t(`delivery.courierApp.issueTypes.${type}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t(`${ns}.detailLabel`)} htmlFor="issue-detail">
                  <Textarea
                    id="issue-detail"
                    name="detail"
                    rows={4}
                    maxLength={2000}
                    placeholder={t(`${ns}.detailPlaceholder`)}
                  />
                </Field>
                <p className="text-[0.6875rem] leading-4 text-muted-foreground">
                  {t(`${ns}.evidenceNote`)}
                </p>
              </ActionForm>
            )}
          </div>
        </CourierPanel>

        <div className="space-y-4">
          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading icon={Siren} title={t(`${ns}.emergencyTitle`)} />
            <div className="space-y-3 p-4 sm:p-5">
              <Notice tone="danger">
                <span className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{t(`${ns}.emergencyBody`)}</span>
                </span>
              </Notice>
              <p className="text-xs leading-5 text-muted-foreground">
                {t(`${ns}.emergencyFollowUp`)}
              </p>
              {reportable.length > 0 ? (
                <Button asChild variant="secondary" size="sm" className="w-fit">
                  <Link href="/courier/settings/issues#issue-shipment">
                    {t(`${ns}.emergencyAction`)}
                  </Link>
                </Button>
              ) : null}
            </div>
          </CourierPanel>

          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading icon={MessageSquareWarning} title={t(`${ns}.historyTitle`)} />
            <div className="space-y-3 p-4 sm:p-5">
              <p className="text-xs leading-5 text-muted-foreground">{t(`${ns}.historyBody`)}</p>
              <ul className="space-y-2 text-xs leading-5 text-muted-foreground">
                <li className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent"
                  />
                  {t(`${ns}.historyPoint1`)}
                </li>
                <li className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent"
                  />
                  {t(`${ns}.historyPoint2`)}
                </li>
              </ul>
              <Button asChild variant="secondary" size="sm" className="w-fit">
                <Link href="/courier/deliveries">{t(`${ns}.openDeliveries`)}</Link>
              </Button>
            </div>
          </CourierPanel>
        </div>
      </div>
    </>
  );
}

function IssuesSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-52" />
      <div className="mt-5 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <Skeleton className="h-80 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
