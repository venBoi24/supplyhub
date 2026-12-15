import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Bell,
  ChevronRight,
  FileText,
  PackageX,
  ShieldCheck,
  Store,
  UserRound,
} from "lucide-react";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { StudioProfileForm } from "@/components/vendor/studio-profile-form";
import { listStudioCategoryOptions } from "@/features/catalog/vendor-queries";
import { getVendorForOwner } from "@/features/vendors/queries";
import { needsResubmission } from "@/features/vendors/verification";
import { initialsFor } from "@/lib/utils/initials";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.settings"),
    description: t("studio.profileDescription"),
    robots: { index: false, follow: false },
  };
}

function searchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function StudioSettingsPage({ searchParams }: PageProps<"/vendor/settings">) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SettingsContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/settings">["searchParams"];
}) {
  const [{ t }, { actor, vendorId }, query] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/settings"),
    searchParams,
  ]);

  const [vendor, departments] = await Promise.all([
    getVendorForOwner(actor.id),
    listStudioCategoryOptions(),
  ]);

  if (!vendor || vendor.id !== vendorId) {
    redirect("/vendor");
  }

  const saved = searchParamValue(query.saved) === "1";

  /* Every row is a page that already exists; a setting the platform has no screen for is not listed. */
  const sections = [
    {
      heading: t("studio.settingsRows.groupShop"),
      entries: [
        {
          href: "/vendor/onboarding/company",
          label: t("studio.companyDetails"),
          description: t("studio.settingsCompanyBody"),
          icon: UserRound,
        },
        {
          href: "/vendor/onboarding/shop",
          label: t("studio.shopDetails"),
          description: t("studio.settingsShopBody", { slug: vendor.slug }),
          icon: Store,
        },
        {
          href: "/vendor/onboarding/verification",
          label: t("studio.verification"),
          description:
            vendor.verificationStatus === "APPROVED"
              ? t("studio.settingsVerificationVerified")
              : needsResubmission(vendor)
                ? t("studio.onboarding.resubmissionRequired")
                : vendor.verificationStatus === "REJECTED"
                  ? t("studio.settingsVerificationRejected")
                  : t("studio.settingsVerificationPending"),
          icon: ShieldCheck,
        },
        {
          href: "/vendor/deliveries?shelf=issues",
          label: t("studio.settingsRows.issuesLabel"),
          description: t("studio.settingsRows.issuesBody"),
          icon: PackageX,
        },
      ],
    },
    {
      heading: t("studio.settingsRows.groupAccount"),
      entries: [
        {
          href: "/account/settings",
          label: t("account.settings.title"),
          description: t("account.settings.intro"),
          icon: ShieldCheck,
        },
        {
          href: "/vendor/notifications",
          label: t("studio.nav.notifications"),
          description: t("studio.settingsRows.notificationsBody"),
          icon: Bell,
        },
        {
          href: "/legal",
          label: t("studio.settingsRows.legalLabel"),
          description: t("studio.settingsRows.legalBody"),
          icon: FileText,
        },
      ],
    },
  ];

  return (
    <>
      <StudioPageHead
        title={t("studio.settings")}
        description={t("studio.profileIntro", { slug: vendor.slug })}
      />

      {saved ? (
        <Notice tone="success" className="mb-4">
          {t("studio.profileSaved")}
        </Notice>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        {sections.map((group) => (
          <section
            key={group.heading}
            className="overflow-hidden rounded-xl border border-border bg-surface"
          >
            <h2 className="border-b border-border px-5 py-4 font-display text-base font-medium tracking-[-0.01em] sm:px-7">
              {group.heading}
            </h2>
            <ul>
              {group.entries.map((section) => (
                <li key={section.href} className="border-b border-border last:border-b-0">
                  <Link
                    href={section.href}
                    className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-7"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground"
                    >
                      <section.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{section.label}</span>
                      <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                        {section.description}
                      </span>
                    </span>
                    <ChevronRight
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-5 max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("studio.settingsProfileHeading")}
        </h2>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
          {t("studio.settingsProfileBody")}
        </p>
        <div className="mt-6">
          <StudioProfileForm
            departments={departments}
            defaults={{
              location: vendor.location ?? "",
              city: vendor.city ?? "",
              street: vendor.street ?? "",
              address: vendor.address ?? "",
              latitude: vendor.latitude?.toString() ?? "",
              longitude: vendor.longitude?.toString() ?? "",
              discipline: vendor.discipline ?? "",
              contactPhone: vendor.contactPhone ?? "",
              departmentIds: vendor.departments.map((department) => department.categoryId),
              story: vendor.story ?? vendor.description ?? "",
              monogram: vendor.monogram ?? initialsFor(vendor.name),
            }}
          />
        </div>
      </div>
    </>
  );
}

async function SettingsSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <div className="mb-5">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      </div>
      <Skeleton className="h-44 w-full max-w-3xl rounded-xl" />
      <Skeleton className="mt-5 h-[28rem] w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
