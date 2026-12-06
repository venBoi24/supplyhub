import type { Metadata } from "next";
import { ArrowLeft, MapPin, Truck, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  inviteManagedCourierAction,
  setManagedCourierAvailabilityAction,
  setManagedCourierStatusAction,
  updateManagedCourierAreaAction,
} from "@/features/delivery/actions";
import { listVendorCourierAssignments, listVendorCouriers } from "@/server/delivery/queries";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import {
  ACCOUNT_STATUS_LABEL_KEYS,
  ASSIGNMENT_STATUS_LABEL_KEYS,
  AVAILABILITY_LABEL_KEYS,
  accountStatusTone,
  assignmentStatusTone,
} from "@/features/delivery/status";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.seller.couriersTitle"),
    description: t("delivery.seller.couriersIntro"),
    robots: { index: false, follow: false },
  };
}

export default function VendorCouriersPage() {
  return (
    <Suspense fallback={<CouriersSkeleton />}>
      <CouriersContent />
    </Suspense>
  );
}

async function CouriersContent() {
  const [{ t, formatDate }, { vendorId }] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/couriers"),
  ]);
  const [couriers, assignments] = await Promise.all([
    listVendorCouriers(vendorId),
    listVendorCourierAssignments(vendorId),
  ]);

  const coverage = Array.from(
    couriers
      .reduce((map, courier) => {
        const key = `${courier.region}|${courier.district}`;
        const entry = map.get(key) ?? {
          region: courier.region,
          district: courier.district,
          total: 0,
          approved: 0,
        };
        entry.total += 1;
        if (courier.status === "APPROVED") entry.approved += 1;
        map.set(key, entry);
        return map;
      }, new Map<string, { region: string; district: string; total: number; approved: number }>())
      .values(),
  ).sort((a, b) => a.region.localeCompare(b.region) || a.district.localeCompare(b.district));

  return (
    <>
      <Link
        href="/vendor/deliveries"
        className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("delivery.seller.title")}
      </Link>

      <StudioPageHead
        title={t("delivery.seller.couriersTitle")}
        description={t("delivery.seller.couriersIntro")}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <UserPlus className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">{t("delivery.seller.inviteCourier")}</h2>
          </div>
          <div className="px-4 py-4">
            <p className="mb-3 text-xs leading-5 text-muted-foreground">
              {t("delivery.seller.inviteHint")}
            </p>
            <ActionForm
              action={inviteManagedCourierAction}
              submitLabel={t("delivery.seller.inviteSubmit")}
              pendingLabel={t("delivery.common.saving")}
            >
              <Field label={t("delivery.common.email")} htmlFor="courier-email">
                <Input id="courier-email" name="email" type="email" required />
              </Field>
              <Field label={t("delivery.common.name")} htmlFor="courier-name">
                <Input id="courier-name" name="legalName" required minLength={3} maxLength={160} />
              </Field>
              <Field label={t("delivery.common.phone")} htmlFor="courier-phone">
                <Input id="courier-phone" name="phone" required minLength={7} maxLength={20} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("delivery.common.region")} htmlFor="courier-region">
                  <Input id="courier-region" name="region" required minLength={2} maxLength={80} />
                </Field>
                <Field label={t("delivery.common.district")} htmlFor="courier-district">
                  <Input
                    id="courier-district"
                    name="district"
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </Field>
              </div>
            </ActionForm>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <Users className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.seller.courierCount", { count: couriers.length })}
            </h2>
          </div>

          {couriers.length === 0 ? (
            <div className="px-4 py-8">
              <EmptyState
                title={t("delivery.seller.noCouriersTitle")}
                description={t("delivery.seller.noCouriersBody")}
                className="border-0 bg-transparent px-0 py-0"
              />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {couriers.map((courier) => (
                <li key={courier.id} className="px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{courier.legalName}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {courier.user.email} · {courier.phone}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {courier.region}
                        {courier.district ? `, ${courier.district}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={accountStatusTone(courier.status)}>
                        {t(ACCOUNT_STATUS_LABEL_KEYS[courier.status])}
                      </Badge>
                      <Badge tone="neutral">
                        {t(AVAILABILITY_LABEL_KEYS[courier.availability])}
                      </Badge>
                    </div>
                  </div>

                  {courier.applications[0]?.reviewNote ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {courier.applications[0].reviewNote}
                    </p>
                  ) : null}

                  <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                    <ActionForm
                      action={setManagedCourierStatusAction}
                      submitLabel={t("delivery.common.save")}
                      pendingLabel={t("delivery.common.saving")}
                      variant="secondary"
                      hideMessage
                    >
                      <input type="hidden" name="courierId" value={courier.id} />
                      <Field label={t("delivery.common.status")} htmlFor={`status-${courier.id}`}>
                        <Select
                          id={`status-${courier.id}`}
                          name="status"
                          defaultValue={courier.status}
                        >
                          <option value="APPROVED">
                            {t("delivery.statuses.account.APPROVED")}
                          </option>
                          <option value="SUSPENDED">
                            {t("delivery.statuses.account.SUSPENDED")}
                          </option>
                          <option value="DEACTIVATED">
                            {t("delivery.statuses.account.DEACTIVATED")}
                          </option>
                        </Select>
                      </Field>
                    </ActionForm>

                    <ActionForm
                      action={updateManagedCourierAreaAction}
                      submitLabel={t("delivery.seller.updateArea")}
                      pendingLabel={t("delivery.common.saving")}
                      variant="secondary"
                      hideMessage
                    >
                      <input type="hidden" name="courierId" value={courier.id} />
                      <div className="grid grid-cols-2 gap-2">
                        <Field label={t("delivery.common.region")} htmlFor={`region-${courier.id}`}>
                          <Input
                            id={`region-${courier.id}`}
                            name="region"
                            defaultValue={courier.region}
                            required
                          />
                        </Field>
                        <Field
                          label={t("delivery.common.district")}
                          htmlFor={`district-${courier.id}`}
                        >
                          <Input
                            id={`district-${courier.id}`}
                            name="district"
                            defaultValue={courier.district}
                            required
                          />
                        </Field>
                      </div>
                    </ActionForm>
                  </div>

                  <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-border pt-3">
                    <ActionForm
                      action={setManagedCourierAvailabilityAction}
                      submitLabel={t("delivery.common.update")}
                      pendingLabel={t("delivery.common.saving")}
                      variant="ghost"
                      hideMessage
                      className="flex-1"
                    >
                      <input type="hidden" name="courierId" value={courier.id} />
                      <Field
                        label={t("delivery.common.availability")}
                        htmlFor={`availability-${courier.id}`}
                      >
                        <Select
                          id={`availability-${courier.id}`}
                          name="availability"
                          defaultValue={courier.availability}
                        >
                          <option value="OFFLINE">
                            {t("delivery.statuses.availability.OFFLINE")}
                          </option>
                          <option value="ONLINE">
                            {t("delivery.statuses.availability.ONLINE")}
                          </option>
                          <option value="ON_DELIVERY">
                            {t("delivery.statuses.availability.ON_DELIVERY")}
                          </option>
                        </Select>
                      </Field>
                    </ActionForm>
                    <p className="pb-3 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.seller.addedOn", { date: formatDate(courier.createdAt) })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">{t("delivery.seller.coverageTitle")}</h2>
          </div>
          <div className="px-4 py-4">
            <p className="text-xs leading-5 text-muted-foreground">
              {t("delivery.seller.coverageIntro")}
            </p>
            {coverage.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                {t("delivery.seller.coverageEmpty")}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {coverage.map((area) => (
                  <li
                    key={`${area.region}-${area.district}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <span className="font-medium">
                      {area.region}
                      {area.district ? `, ${area.district}` : ""}
                    </span>
                    <span className="text-muted-foreground">
                      {t("delivery.seller.coverageSummary", {
                        approved: area.approved,
                        total: area.total,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[0.6875rem] leading-5 text-muted-foreground">
              {t("delivery.seller.coverageNote")}
            </p>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.seller.teamAssignmentsTitle")}
            </h2>
          </div>
          {assignments.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">
              {t("delivery.seller.teamAssignmentsEmpty")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {assignments.map((assignment) => (
                <li
                  key={assignment.id}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/vendor/deliveries/${assignment.shipment.id}`}
                      className="font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline"
                    >
                      {assignment.shipment.shipmentNumber}
                    </Link>
                    <p className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground">
                      {assignment.courier?.legalName ?? t("delivery.seller.unassigned")}
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.seller.assignmentOfferedAt", {
                        date: formatDate(assignment.createdAt),
                      })}
                    </p>
                    {assignment.declineReason ? (
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {t("delivery.seller.assignmentDeclinedReason", {
                          reason: assignment.declineReason,
                        })}
                      </p>
                    ) : null}
                  </div>
                  <Badge tone={assignmentStatusTone(assignment.status)}>
                    {t(ASSIGNMENT_STATUS_LABEL_KEYS[assignment.status])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

async function CouriersSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-44" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
