import type { Metadata } from "next";
import { Store } from "lucide-react";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCOUNT_STATUS_LABEL_KEYS, LINK_STATUS_LABEL_KEYS } from "@/features/delivery/status";
import { requireAdmin } from "@/server/auth/guards";
import { listCourierDirectory, listManagedDriverVendors } from "@/server/delivery/queries";
import { getServerI18n } from "@/i18n/server";

import { DIRECTORY_LINK_VALUES, DIRECTORY_STATUS_VALUES, DirectoryRow } from "../../_ui/directory";
import { DeliveryNav, Empty, Section } from "../../_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.sellerManagedDriversTitle"),
    description: t("delivery.admin.sellerManagedDriversIntro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminSellerManagedDriversPage(
  props: PageProps<"/admin/delivery/drivers/seller-managed">,
) {
  return (
    <Suspense fallback={<DriversSkeleton />}>
      <DriversContent searchParams={props.searchParams} />
    </Suspense>
  );
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function DriversContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/delivery/drivers/seller-managed">["searchParams"];
}) {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const params = await searchParams;
  const q = (firstParam(params.q) ?? "").trim().slice(0, 120);
  const status = DIRECTORY_STATUS_VALUES.find((value) => value === firstParam(params.status));
  const linkStatus = DIRECTORY_LINK_VALUES.find((value) => value === firstParam(params.link));
  const managedVendors = await listManagedDriverVendors();
  const vendorId = managedVendors.find((vendor) => vendor.id === firstParam(params.seller))?.id;
  const couriers = await listCourierDirectory({
    registrationSource: "SELLER_MANAGED",
    status,
    vendorId,
    linkStatus,
    q: q || undefined,
  });

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("delivery.admin.sellerManagedDriversTitle")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("delivery.admin.sellerManagedDriversIntro")}
        </p>
      </div>

      <div className="mt-4">
        <DeliveryNav active="/admin/delivery/drivers/seller-managed" t={t} />
      </div>

      <div className="mt-4">
        <Section icon={Store} title={t("delivery.admin.driversCount", { count: couriers.length })}>
          <form
            method="get"
            className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3"
          >
            <Field label={t("delivery.admin.filterSearch")} htmlFor="driver-q">
              <Input
                id="driver-q"
                name="q"
                defaultValue={q}
                maxLength={120}
                placeholder={t("delivery.admin.filterSearchPlaceholder")}
              />
            </Field>
            <Field label={t("delivery.admin.filterSeller")} htmlFor="driver-seller">
              <Select id="driver-seller" name="seller" defaultValue={vendorId ?? ""}>
                <option value="">{t("delivery.admin.filterAllSellers")}</option>
                {managedVendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.companyName || vendor.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("delivery.admin.filterActivation")} htmlFor="driver-link">
              <Select id="driver-link" name="link" defaultValue={linkStatus ?? ""}>
                <option value="">{t("delivery.admin.filterAll")}</option>
                {DIRECTORY_LINK_VALUES.map((value) => (
                  <option key={value} value={value}>
                    {t(LINK_STATUS_LABEL_KEYS[value])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("delivery.admin.filterStatus")} htmlFor="driver-status">
              <Select id="driver-status" name="status" defaultValue={status ?? ""}>
                <option value="">{t("delivery.admin.filterAll")}</option>
                {DIRECTORY_STATUS_VALUES.map((value) => (
                  <option key={value} value={value}>
                    {t(ACCOUNT_STATUS_LABEL_KEYS[value])}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="secondary" size="sm">
              {t("delivery.admin.applyFilters")}
            </Button>
          </form>
          {couriers.length === 0 ? (
            <Empty label={t("delivery.admin.emptyManagedDrivers")} />
          ) : (
            <ul className="divide-y divide-border">
              {couriers.map((courier) => (
                <DirectoryRow key={courier.id} courier={courier} t={t} formatDate={formatDate} />
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

async function DriversSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-2xl" />
      <Skeleton className="mt-4 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
