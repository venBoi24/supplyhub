import type { Metadata } from "next";
import {
  ArrowRight,
  Bell,
  Heart,
  PackageSearch,
  Scale,
  Settings,
  ShoppingCart,
  Store,
  Truck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { AccountPanel } from "@/components/account/account-panel";
import { AccountPageHead } from "@/components/account/account-page-head";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { StatTile } from "@/components/account/stat-tile";
import { WishlistStatTile, WishlistSummary } from "@/components/account/wishlist-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { VendorStatusBadge } from "@/components/vendors/vendor-status-badge";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
} from "@/features/account/notifications";
import { getCartView } from "@/features/cart/service";
import { formatMoney } from "@/features/catalog/money";
import { listCustomerOrders } from "@/features/checkout/queries";
import { ORDER_STATUS_LABEL_KEYS, ORDER_STATUS_TONES } from "@/features/checkout/status";
import { getAccountProfile } from "@/features/identity/queries";
import { studioNotificationMessage } from "@/features/vendors/studio-notifications";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { logger } from "@/lib/logging/logger";
import { requireActor } from "@/server/auth/guards";
import { listBuyerShipments } from "@/server/delivery/queries";

/** Shipment states that no longer need a buyer's attention. */
const CLOSED_SHIPMENT_STATUSES = new Set(["DELIVERED", "CANCELLED", "RETURNED", "FAILED"]);

const DENIED_NOTICE_KEYS: Record<string, string> = {
  admin: "account.noticeAdminOnly",
  vendor: "account.noticeVendorApplyOnly",
  checkout: "account.noticeCheckoutCustomerOnly",
  courier: "account.noticeCourierOnly",
};

type CustomerOrders = Awaited<ReturnType<typeof listCustomerOrders>>;
type BuyerShipments = Awaited<ReturnType<typeof listBuyerShipments>>;
type CartView = Awaited<ReturnType<typeof getCartView>>;
type AccountNotifications = Awaited<ReturnType<typeof listAccountNotifications>>;

/**
 * One read, one outcome. A source that fails is marked as failed instead of being
 * reported as empty, so the dashboard never shows "0 orders" when the question could
 * not be answered.
 */
type LoadResult<T> = { ok: true; value: T } | { ok: false };

function notLoaded<T>(): LoadResult<T> {
  return { ok: false };
}

async function load<T>(source: string, run: () => Promise<T>): Promise<LoadResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    // A framework bailout is not a failure of the query and has to keep travelling.
    unstable_rethrow(error);
    logger.error("account.dashboard_source_failed", { source, error: String(error) });
    return notLoaded<T>();
  }
}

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

  const [ordersResult, shipmentsResult, cartResult, notificationsResult] = await Promise.all([
    isBuyer ? load("orders", () => listCustomerOrders(profile.id)) : notLoaded<CustomerOrders>(),
    isBuyer ? load("shipments", () => listBuyerShipments(profile.id)) : notLoaded<BuyerShipments>(),
    isBuyer ? load("cart", () => getCartView()) : notLoaded<CartView>(),
    isBuyer
      ? load("notifications", () => listAccountNotifications(profile.id, 3))
      : notLoaded<AccountNotifications>(),
  ]);

  const orders = ordersResult.ok ? ordersResult.value : [];
  const shipments = shipmentsResult.ok ? shipmentsResult.value : [];
  const cart = cartResult.ok ? cartResult.value : null;
  const notifications = notificationsResult.ok ? notificationsResult.value : [];

  const openShipments = shipments.filter((shipment) => {
    return !CLOSED_SHIPMENT_STATUSES.has(shipment.status);
  });
  const recentOrders = orders.slice(0, 3);

  // The unread count is a second read of the same inbox; it is only asked for when the
  // inbox itself came back with an answer, and it fails on its own rather than taking
  // the dashboard down with it.
  const unreadResult = notificationsResult.ok
    ? await load("unread", () => countUnreadAccountNotifications(profile.id))
    : notLoaded<number>();
  const unreadCount = unreadResult.ok ? unreadResult.value : null;

  const verified = searchParamValue(params.verified) === "1";
  const verification = searchParamValue(params.verification);
  const denied = searchParamValue(params.denied);
  const passwordChanged = searchParamValue(params.password) === "changed";

  const hasNotice =
    verified ||
    passwordChanged ||
    verification === "sent" ||
    verification === "slow-down" ||
    verification === "invalid" ||
    Boolean(denied && DENIED_NOTICE_KEYS[denied]);

  return (
    <div>
      <AccountPageHead
        title={t("account.greeting", { name: firstName })}
        description={studio ? t("account.subtitleWithStudio") : t("account.subtitle")}
        action={
          <>
            <Button asChild variant="secondary" size="sm">
              <Link href="/products">{t("common.browseCatalog")}</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/cart">{t("account.openYourCart")}</Link>
            </Button>
          </>
        }
      />

      {hasNotice ? (
        <div className="mb-4 space-y-3">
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
      ) : null}

      {isBuyer ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatTile
            href="/account/orders"
            icon={PackageSearch}
            label={t("account.statOrders")}
            value={ordersResult.ok ? orders.length : null}
            unavailableLabel={t("account.statUnavailable")}
          />
          <StatTile
            href="/account/deliveries"
            icon={Truck}
            label={t("account.statDeliveries")}
            value={shipmentsResult.ok ? openShipments.length : null}
            unavailableLabel={t("account.statUnavailable")}
          />
          <StatTile
            href="/cart"
            icon={ShoppingCart}
            label={t("account.statCart")}
            value={cartResult.ok ? cartResult.value.itemCount : null}
            unavailableLabel={t("account.statUnavailable")}
          />
          <StatTile
            href="/account/notifications"
            icon={Bell}
            label={t("account.statAlerts")}
            value={unreadCount}
            unavailableLabel={t("account.statUnavailable")}
          />
          <WishlistStatTile />
        </div>
      ) : null}

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          {isBuyer ? (
            <ActiveDeliveryPanel
              shipments={openShipments}
              hasAnyShipment={shipmentsResult.ok && shipments.length > 0}
              unavailable={!shipmentsResult.ok}
              i18n={{ t, formatDate }}
            />
          ) : null}

          {isBuyer ? (
            <AccountPanel
              id="account-recent-orders"
              title={t("account.recentOrdersHeading")}
              bodyClassName="p-0"
              action={
                <Link
                  href="/account/orders"
                  className="rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {t("account.viewAllOrders")}
                </Link>
              }
            >
              {ordersResult.ok ? (
                recentOrders.length > 0 ? (
                  <ul className="divide-y divide-border">
                    {recentOrders.map((order) => (
                      <li key={order.orderNumber}>
                        <Link
                          href={`/orders/${order.orderNumber}`}
                          className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-mono text-xs font-medium tabular-nums">
                                {order.orderNumber}
                              </p>
                              <Badge tone={ORDER_STATUS_TONES[order.status]}>
                                {t(ORDER_STATUS_LABEL_KEYS[order.status])}
                              </Badge>
                            </div>
                            <p className="mt-1 truncate text-[0.6875rem] text-muted-foreground">
                              {formatDate(order.placedAt)} ·{" "}
                              {order.vendorNames.slice(0, 2).join(", ")}
                            </p>
                          </div>
                          <p className="font-mono text-sm font-medium tabular-nums">
                            {formatMoney(order.totalCents, order.currency)}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="px-4 py-5 sm:px-5">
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
                )
              ) : (
                <UnavailableRow label={t("account.panelUnavailable")} />
              )}
            </AccountPanel>
          ) : null}

          <AccountPanel id="account-health" title={t("account.healthHeading")}>
            <dl className="space-y-3 text-sm">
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
              <div className="mt-4 space-y-3 border-t border-border pt-4">
                <Notice tone="warning">{t("account.unverifiedNotice")}</Notice>
                {/* Sending the verification mail is a setting, so it lives in settings. */}
                <Button asChild variant="secondary" size="sm" className="w-fit">
                  <Link href="/account/settings#email">{t("account.reviewEmailSettings")}</Link>
                </Button>
              </div>
            ) : null}
          </AccountPanel>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          {isBuyer ? (
            <AccountPanel id="account-cart" title={t("account.cartHeading")} icon={ShoppingCart}>
              {cartResult.ok && cart ? (
                cart.itemCount > 0 ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">
                      {t("account.cartItems", { count: cart.itemCount })}
                    </p>
                    <p className="flex items-baseline justify-between gap-4 text-sm">
                      <span className="text-muted-foreground">{t("common.subtotal")}</span>
                      <span className="font-mono font-medium tabular-nums">
                        {formatMoney(cart.subtotalCents, cart.currency)}
                      </span>
                    </p>
                    <Button asChild size="sm" className="mt-2 w-fit">
                      <Link href="/cart">{t("orders.reviewYourCart")}</Link>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm leading-6 text-muted-foreground">
                      {t("account.cartEmpty")}
                    </p>
                    <Button asChild variant="secondary" size="sm" className="w-fit">
                      <Link href="/products">{t("common.browseCatalog")}</Link>
                    </Button>
                  </div>
                )
              ) : (
                <UnavailableRow label={t("account.panelUnavailable")} />
              )}
            </AccountPanel>
          ) : null}

          {isBuyer ? (
            <AccountPanel id="account-wishlist" title={t("account.wishlistHeading")}>
              <WishlistSummary />
            </AccountPanel>
          ) : null}

          {isBuyer ? (
            <AccountPanel
              id="account-latest-updates"
              title={t("account.notificationsHeading")}
              icon={Bell}
              bodyClassName="p-0"
              action={
                <Link
                  href="/account/notifications"
                  className="rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {t("common.viewAll")}
                </Link>
              }
            >
              {notificationsResult.ok ? (
                notifications.length > 0 ? (
                  <ul className="divide-y divide-border">
                    {notifications.map((notification) => (
                      <li key={notification.id}>
                        <Link
                          href={`/account/notifications/${notification.id}`}
                          className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                        >
                          <span
                            aria-hidden="true"
                            className={`mt-2 size-2 shrink-0 rounded-full ${
                              notification.readAt === null ? "bg-accent" : "bg-border-strong/70"
                            }`}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {
                                studioNotificationMessage(
                                  t,
                                  notification,
                                  t("account.notifications.genericTitle"),
                                ).title
                              }
                            </span>
                            <span className="mt-0.5 block text-[0.6875rem] text-muted-foreground">
                              {formatDate(notification.createdAt)}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-4 text-sm leading-6 text-muted-foreground sm:px-5">
                    {t("account.notificationsEmpty")}
                  </p>
                )
              ) : (
                <UnavailableRow label={t("account.panelUnavailable")} />
              )}
            </AccountPanel>
          ) : null}

          {studio ? (
            <AccountPanel id="account-workspace" title={t("account.studioHeading")} icon={Store}>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{studio.name}</p>
                  <VendorStatusBadge status={studio.status} />
                </div>
                <p className="text-xs leading-5 text-muted-foreground">{t("account.studioBody")}</p>
                <Button asChild variant="secondary" size="sm" className="w-full">
                  <Link href="/vendor">{t("account.openStudioWorkspace")}</Link>
                </Button>
              </div>
            </AccountPanel>
          ) : null}
        </div>
      </div>

      {await QuickActionsPanel()}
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

/** Shown where a number would be, when the read behind it did not come back. */
function UnavailableRow({ label }: { label: string }) {
  return <p className="px-4 py-4 text-sm leading-6 text-muted-foreground sm:px-5">{label}</p>;
}

/**
 * The buyer's own version of the seller studio's desk strip: one panel, hairline-divided cells,
 * each cell a way into a destination the buyer already owns.
 */
async function QuickActionsPanel() {
  const { t } = await getServerI18n();

  const cells: { href: string; icon: LucideIcon; label: string }[] = [
    { href: "/account/orders", icon: PackageSearch, label: t("account.myOrders") },
    { href: "/account/deliveries", icon: Truck, label: t("account.shell.deliveries") },
    { href: "/account/wishlist", icon: Heart, label: t("account.shell.wishlist") },
    { href: "/account/notifications", icon: Bell, label: t("account.shell.notifications") },
    { href: "/account/settings", icon: Settings, label: t("account.shell.settings") },
    { href: "/legal", icon: Scale, label: t("account.shell.legal") },
  ];

  return (
    <section
      aria-labelledby="account-quick-links"
      className="mt-3 overflow-hidden rounded-xl border border-border bg-surface"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <h2 id="account-quick-links" className="eyebrow text-muted-foreground">
          {t("account.quickActionsHeading")}
        </h2>
      </header>

      <ul className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3 lg:grid-cols-6">
        {cells.map((cell) => {
          const Icon = cell.icon;

          return (
            <li key={cell.href} className="bg-surface">
              <Link
                href={cell.href}
                className="flex min-h-[5.5rem] flex-col gap-1.5 p-4 transition-colors hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="mt-auto text-[0.6875rem] leading-4 font-medium text-muted-foreground">
                  {cell.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ActiveDeliveryPanel({
  shipments,
  hasAnyShipment,
  unavailable,
  i18n,
}: {
  shipments: BuyerShipments;
  hasAnyShipment: boolean;
  unavailable: boolean;
  i18n: Pick<ServerI18n, "t" | "formatDate">;
}) {
  const { t, formatDate } = i18n;
  const shipment = shipments[0];

  return (
    <AccountPanel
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
    >
      {shipment ? (
        <Link
          href={`/account/deliveries/${shipment.id}`}
          className="block rounded-lg transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-xs font-medium tabular-nums">{shipment.shipmentNumber}</p>
            <ShipmentStatusBadge status={shipment.status} t={t} />
          </div>
          <p className="mt-1.5 text-[0.6875rem] leading-5 text-muted-foreground">
            {t("delivery.buyer.lineSummary", {
              vendor: shipment.vendor.name,
              order: shipment.order.orderNumber,
              date: formatDate(shipment.updatedAt),
            })}
          </p>
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            {shipment.estimatedDeliveryAt
              ? t("account.expectedBy", { date: formatDate(shipment.estimatedDeliveryAt) })
              : t("delivery.buyer.noCourier")}
          </p>
          <p className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent">
            {t("account.viewTracking")}
            <ArrowRight className="size-4" aria-hidden="true" />
          </p>
        </Link>
      ) : unavailable ? (
        <UnavailableRow label={t("account.panelUnavailable")} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm leading-6 text-muted-foreground">
            {hasAnyShipment ? t("account.noActiveDelivery") : t("account.noDeliveriesYet")}
          </p>
          <Button asChild variant="secondary" size="sm" className="w-fit">
            <Link href="/products">{t("common.browseCatalog")}</Link>
          </Button>
        </div>
      )}
    </AccountPanel>
  );
}

async function DashboardSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("account.loadingAccount")}>
      <div className="mb-5">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Skeleton className="h-[6.5rem] w-full rounded-xl" />
        <Skeleton className="h-[6.5rem] w-full rounded-xl" />
        <Skeleton className="h-[6.5rem] w-full rounded-xl" />
        <Skeleton className="h-[6.5rem] w-full rounded-xl" />
        <Skeleton className="h-[6.5rem] w-full rounded-xl" />
      </div>
      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
