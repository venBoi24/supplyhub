import type { Metadata } from "next";
import {
  ArrowRight,
  Bell,
  Heart,
  PackageSearch,
  Settings,
  ShoppingCart,
  Store,
  Truck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { VendorStatusBadge } from "@/components/vendors/vendor-status-badge";
import { getCartItemCount } from "@/features/cart/service";
import { formatMoney } from "@/features/catalog/money";
import { listCustomerOrders } from "@/features/checkout/queries";
import { ORDER_STATUS_LABEL_KEYS, ORDER_STATUS_TONES } from "@/features/checkout/status";
import { countUnreadAccountNotifications } from "@/features/account/notifications";
import { resendVerificationAction } from "@/features/identity/actions";
import { getAccountProfile } from "@/features/identity/queries";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";
import { listBuyerShipments } from "@/server/delivery/queries";

/** Shipment states that no longer need a buyer's attention. */
const CLOSED_SHIPMENT_STATUSES = new Set(["DELIVERED", "CANCELLED", "RETURNED", "FAILED"]);

const DENIED_NOTICE_KEYS: Record<string, string> = {
  admin: "account.noticeAdminOnly",
  vendor: "account.noticeVendorApplyOnly",
  checkout: "account.noticeCheckoutCustomerOnly",
  courier: "account.noticeCourierOnly",
  company: "account.noticeCompanyOnly",
};

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("account.metaTitle"),
    description: t("account.metaDescription"),
    robots: { index: false, follow: false },
  };
}

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard searchParams={searchParams} />
    </Suspense>
  );
}

function searchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function Dashboard({
  searchParams,
}: {
  searchParams: PageProps<"/account">["searchParams"];
}) {
  const [{ t, formatDate }, actor] = await Promise.all([getServerI18n(), requireActor("/account")]);
  const [params, profile] = await Promise.all([searchParams, getAccountProfile(actor.id)]);

  if (!profile) {
    return <AccountMissing message={t("account.signInAgain")} />;
  }

  const isBuyer = profile.role === "CUSTOMER";
  // The studio card follows the vendor row, not the role. `role` only becomes VENDOR when an
  // administrator approves the shop, so an applicant mid-onboarding would otherwise lose the
  // only in-app link back to the step they were working on.
  const studio = profile.vendor;
  const firstName = profile.name.split(/\s+/)[0] || profile.name;

  const [orders, shipments, cartCount, unreadCount] = isBuyer
    ? await Promise.all([
        listCustomerOrders(profile.id),
        listBuyerShipments(profile.id),
        getCartItemCount(),
        countUnreadAccountNotifications(profile.id),
      ])
    : [[], [], 0, 0];

  const openShipments = shipments.filter((shipment) => {
    return !CLOSED_SHIPMENT_STATUSES.has(shipment.status);
  });
  const recentOrders = orders.slice(0, 3);

  const verified = searchParamValue(params.verified) === "1";
  const verification = searchParamValue(params.verification);
  const denied = searchParamValue(params.denied);
  const passwordChanged = searchParamValue(params.password) === "changed";

  return (
    <div>
      <section className="border-b border-border pb-6">
        <p className="eyebrow text-muted-foreground">{t("account.eyebrow")}</p>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="font-display text-3xl leading-none font-medium tracking-[-0.04em] text-balance sm:text-4xl">
              {t("account.greeting", { name: firstName })}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
              {studio ? t("account.subtitleWithStudio") : t("account.subtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary" size="sm">
              <Link href="/products">{t("common.browseCatalog")}</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/cart">{t("account.openYourCart")}</Link>
            </Button>
          </div>
        </div>
      </section>

      <div className="mt-6 space-y-3">
        {verified ? <Notice tone="success">{t("account.noticeVerifiedEmail")}</Notice> : null}
        {passwordChanged ? (
          <Notice tone="success">{t("account.settings.passwordChangedNotice")}</Notice>
        ) : null}
        {verification === "sent" ? (
          <Notice tone="success">{t("account.noticeEmailSent")}</Notice>
        ) : null}
        {verification === "slow-down" ? (
          <Notice tone="warning">{t("account.noticeTooManyEmails")}</Notice>
        ) : null}
        {verification === "invalid" ? (
          <Notice tone="warning">{t("account.noticeLinkInvalid")}</Notice>
        ) : null}
        {denied && DENIED_NOTICE_KEYS[denied] ? (
          <Notice tone="warning">{t(DENIED_NOTICE_KEYS[denied])}</Notice>
        ) : null}
      </div>

      {isBuyer ? (
        <dl className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            href="/account/orders"
            icon={PackageSearch}
            label={t("account.statOrders")}
            value={orders.length}
          />
          <StatTile
            href="/account/deliveries"
            icon={Truck}
            label={t("account.statDeliveries")}
            value={openShipments.length}
          />
          <StatTile
            href="/cart"
            icon={ShoppingCart}
            label={t("account.statCart")}
            value={cartCount}
          />
          <StatTile
            href="/account/notifications"
            icon={Bell}
            label={t("account.statAlerts")}
            value={unreadCount}
          />
        </dl>
      ) : null}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.35fr_1fr] lg:gap-8">
        <div className="space-y-6">
          {isBuyer ? (
            <ActiveDeliveryPanel
              shipments={openShipments}
              hasAnyShipment={shipments.length > 0}
              i18n={{ t, formatDate }}
            />
          ) : null}

          {isBuyer ? (
            <section
              aria-labelledby="account-recent-orders"
              className="overflow-hidden rounded-xl border border-border bg-surface"
            >
              <PanelHeader
                id="account-recent-orders"
                title={t("account.recentOrdersHeading")}
                action={
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/account/orders">
                      {t("account.viewAllOrders")}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                }
              />

              {recentOrders.length > 0 ? (
                <ul className="divide-y divide-border border-t border-border">
                  {recentOrders.map((order) => (
                    <li key={order.orderNumber}>
                      <Link
                        href={`/orders/${order.orderNumber}`}
                        className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-medium tabular-nums">{order.orderNumber}</p>
                            <Badge tone={ORDER_STATUS_TONES[order.status]}>
                              {t(ORDER_STATUS_LABEL_KEYS[order.status])}
                            </Badge>
                          </div>
                          <p className="mt-1 truncate text-xs text-muted-foreground">
                            {formatDate(order.placedAt)} · {order.vendorNames.slice(0, 2).join(", ")}
                          </p>
                        </div>
                        <p className="text-sm font-medium tabular-nums">
                          {formatMoney(order.totalCents, order.currency)}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="border-t border-border px-5 py-5">
                  <EmptyState
                    className="border-none bg-transparent px-0 py-2"
                    icon={<PackageSearch className="size-5" aria-hidden="true" />}
                    title={t("orders.emptyTitle")}
                    description={t("orders.emptyBody")}
                  >
                    <Button asChild>
                      <Link href="/products">{t("common.browseCatalog")}</Link>
                    </Button>
                  </EmptyState>
                </div>
              )}
            </section>
          ) : null}
        </div>

        <div className="space-y-6">
          {studio ? (
            <section
              aria-labelledby="account-workspace"
              className="overflow-hidden rounded-xl border border-border bg-surface"
            >
              <PanelHeader id="account-workspace" title={t("account.studioHeading")} icon={Store} />
              <div className="space-y-3 border-t border-border px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{studio.name}</p>
                  <VendorStatusBadge status={studio.status} />
                </div>
                <p className="text-xs leading-5 text-muted-foreground">{t("account.studioBody")}</p>
                <Button asChild variant="secondary" size="sm" className="w-full">
                  <Link href="/vendor">{t("account.openStudioWorkspace")}</Link>
                </Button>
              </div>
            </section>
          ) : null}

          <section
            aria-labelledby="account-health"
            className="overflow-hidden rounded-xl border border-border bg-surface"
          >
            <PanelHeader id="account-health" title={t("account.healthHeading")} />

            <dl className="space-y-3 border-t border-border px-5 py-4 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">{t("account.emailStatusLabel")}</dt>
                <dd className="text-right font-medium">
                  {profile.emailVerifiedAt
                    ? t("account.confirmedOn", { date: formatDate(profile.emailVerifiedAt) })
                    : t("account.notVerified")}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">{t("account.phoneLabel")}</dt>
                <dd className="truncate font-medium">{profile.phone || t("account.notAdded")}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">{t("account.memberSinceLabel")}</dt>
                <dd className="font-medium">{formatDate(profile.createdAt)}</dd>
              </div>
            </dl>

            {!profile.emailVerifiedAt ? (
              <form action={resendVerificationAction} className="border-t border-border px-5 py-4">
                <Notice tone="warning">{t("account.unverifiedNotice")}</Notice>
                <SubmitButton
                  pendingLabel={t("account.sendingEmail")}
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                >
                  {t("account.sendVerificationEmail")}
                </SubmitButton>
              </form>
            ) : null}
          </section>

          <section
            aria-labelledby="account-quick-links"
            className="overflow-hidden rounded-xl border border-border bg-surface"
          >
            <PanelHeader id="account-quick-links" title={t("account.quickActionsHeading")} />
            <ul className="divide-y divide-border border-t border-border">
              <QuickLink href="/account/orders" icon={PackageSearch} label={t("account.myOrders")} />
              <QuickLink
                href="/account/deliveries"
                icon={Truck}
                label={t("account.shell.deliveries")}
              />
              <QuickLink
                href="/account/wishlist"
                icon={Heart}
                label={t("account.shell.wishlist")}
              />
              <QuickLink
                href="/account/notifications"
                icon={Bell}
                label={t("account.shell.notifications")}
              />
              <QuickLink
                href="/account/settings"
                icon={Settings}
                label={t("account.shell.settings")}
              />
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function AccountMissing({ message }: { message: string }) {
  return (
    <Notice tone="warning" className="my-10">
      {message}
    </Notice>
  );
}

function PanelHeader({
  id,
  title,
  icon: Icon,
  action,
}: {
  id: string;
  title: string;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-5 py-3">
      <h2
        id={id}
        className="flex items-center gap-2 text-[0.8125rem] font-semibold tracking-[-0.01em]"
      >
        {Icon ? <Icon className="size-4 text-muted-foreground" aria-hidden="true" /> : null}
        {title}
      </h2>
      {action}
    </div>
  );
}

function StatTile({
  href,
  icon: Icon,
  label,
  value,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface transition-colors hover:border-border-strong">
      <Link
        href={href}
        className="flex h-full flex-col gap-3 p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <dt className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="size-3.5 text-accent" aria-hidden="true" />
          {label}
        </dt>
        <dd className="font-display text-2xl leading-none font-semibold tracking-[-0.03em] tabular-nums">
          {value}
        </dd>
      </Link>
    </div>
  );
}

function QuickLink({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-11 items-center gap-3 px-5 text-sm text-foreground transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
      >
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  );
}

function ActiveDeliveryPanel({
  shipments,
  hasAnyShipment,
  i18n,
}: {
  shipments: Awaited<ReturnType<typeof listBuyerShipments>>;
  hasAnyShipment: boolean;
  i18n: Pick<ServerI18n, "t" | "formatDate">;
}) {
  const { t, formatDate } = i18n;
  const shipment = shipments[0];

  return (
    <section
      aria-labelledby="account-active-delivery"
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <PanelHeader
        id="account-active-delivery"
        title={t("account.activeDeliveryHeading")}
        icon={Truck}
        action={
          shipments.length > 1 ? (
            <Badge tone="accent">
              {t("account.activeDeliveryCount", { count: shipments.length })}
            </Badge>
          ) : null
        }
      />

      {shipment ? (
        <Link
          href={`/account/deliveries/${shipment.id}`}
          className="block border-t border-border px-5 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium tabular-nums">{shipment.shipmentNumber}</p>
            <ShipmentStatusBadge status={shipment.status} t={t} />
          </div>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
            {t("delivery.buyer.lineSummary", {
              vendor: shipment.vendor.name,
              order: shipment.order.orderNumber,
              date: formatDate(shipment.updatedAt),
            })}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {shipment.estimatedDeliveryAt
              ? t("account.expectedBy", { date: formatDate(shipment.estimatedDeliveryAt) })
              : t("delivery.buyer.noCourier")}
          </p>
          <p className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent">
            {t("account.viewTracking")}
            <ArrowRight className="size-4" aria-hidden="true" />
          </p>
        </Link>
      ) : (
        <div className="border-t border-border px-5 py-5">
          <p className="text-sm leading-6 text-muted-foreground">
            {hasAnyShipment ? t("account.noActiveDelivery") : t("account.noDeliveriesYet")}
          </p>
          <Button asChild variant="secondary" size="sm" className="mt-3 w-fit">
            <Link href="/products">{t("common.browseCatalog")}</Link>
          </Button>
        </div>
      )}
    </section>
  );
}

async function DashboardSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("account.loadingAccount")}>
      <div className="border-b border-border pb-6">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="mt-4 h-10 w-72 max-w-full" />
        <Skeleton className="mt-3 h-4 w-full max-w-lg" />
      </div>
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.35fr_1fr] lg:gap-8">
        <div className="space-y-6">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-56 rounded-xl" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-52 rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
