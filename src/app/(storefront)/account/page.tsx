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
import { Suspense, type ReactNode } from "react";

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
        <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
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
        </dl>
      ) : null}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.35fr_1fr] lg:gap-8">
        <div className="space-y-6">
          {isBuyer ? (
            <ActiveDeliveryPanel
              shipments={openShipments}
              hasAnyShipment={shipmentsResult.ok && shipments.length > 0}
              unavailable={!shipmentsResult.ok}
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

              {ordersResult.ok ? (
                recentOrders.length > 0 ? (
                  <ul className="divide-y divide-border border-t border-border">
                    {recentOrders.map((order) => (
                      <li key={order.orderNumber}>
                        <Link
                          href={`/orders/${order.orderNumber}`}
                          className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-medium tabular-nums">
                                {order.orderNumber}
                              </p>
                              <Badge tone={ORDER_STATUS_TONES[order.status]}>
                                {t(ORDER_STATUS_LABEL_KEYS[order.status])}
                              </Badge>
                            </div>
                            <p className="mt-1 truncate text-xs text-muted-foreground">
                              {formatDate(order.placedAt)} ·{" "}
                              {order.vendorNames.slice(0, 2).join(", ")}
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
                )
              ) : (
                <UnavailableRow label={t("account.panelUnavailable")} />
              )}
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
              <div className="space-y-3 border-t border-border px-5 py-4">
                <Notice tone="warning">{t("account.unverifiedNotice")}</Notice>
                {/* Sending the verification mail is a setting, so it lives in settings. */}
                <Button asChild variant="secondary" size="sm" className="w-fit">
                  <Link href="/account/settings#email">{t("account.reviewEmailSettings")}</Link>
                </Button>
              </div>
            ) : null}
          </section>
        </div>

        <div className="space-y-6">
          {isBuyer ? (
            <section
              aria-labelledby="account-cart"
              className="overflow-hidden rounded-xl border border-border bg-surface"
            >
              <PanelHeader id="account-cart" title={t("account.cartHeading")} icon={ShoppingCart} />
              {cartResult.ok && cart ? (
                cart.itemCount > 0 ? (
                  <div className="space-y-2 border-t border-border px-5 py-4">
                    <p className="text-sm text-muted-foreground">
                      {t("account.cartItems", { count: cart.itemCount })}
                    </p>
                    <p className="flex items-baseline justify-between gap-4 text-sm">
                      <span className="text-muted-foreground">{t("common.subtotal")}</span>
                      <span className="font-medium tabular-nums">
                        {formatMoney(cart.subtotalCents, cart.currency)}
                      </span>
                    </p>
                    <Button asChild size="sm" className="mt-2 w-fit">
                      <Link href="/cart">{t("orders.reviewYourCart")}</Link>
                    </Button>
                  </div>
                ) : (
                  <div className="border-t border-border px-5 py-4">
                    <p className="text-sm leading-6 text-muted-foreground">
                      {t("account.cartEmpty")}
                    </p>
                    <Button asChild variant="secondary" size="sm" className="mt-3 w-fit">
                      <Link href="/products">{t("common.browseCatalog")}</Link>
                    </Button>
                  </div>
                )
              ) : (
                <UnavailableRow label={t("account.panelUnavailable")} />
              )}
            </section>
          ) : null}

          {isBuyer ? (
            <section
              aria-labelledby="account-wishlist"
              className="overflow-hidden rounded-xl border border-border bg-surface"
            >
              <PanelHeader id="account-wishlist" title={t("account.wishlistHeading")} />
              <div className="border-t border-border px-5 py-4">
                <WishlistSummary />
              </div>
            </section>
          ) : null}

          {isBuyer ? (
            <section
              aria-labelledby="account-latest-updates"
              className="overflow-hidden rounded-xl border border-border bg-surface"
            >
              <PanelHeader
                id="account-latest-updates"
                title={t("account.notificationsHeading")}
                icon={Bell}
                action={
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/account/notifications">
                      {t("common.viewAll")}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                }
              />
              {notificationsResult.ok ? (
                notifications.length > 0 ? (
                  <ul className="divide-y divide-border border-t border-border">
                    {notifications.map((notification) => (
                      <li key={notification.id}>
                        <Link
                          href={`/account/notifications/${notification.id}`}
                          className="flex items-start gap-3 px-5 py-3 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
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
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {formatDate(notification.createdAt)}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="border-t border-border px-5 py-4 text-sm leading-6 text-muted-foreground">
                    {t("account.notificationsEmpty")}
                  </p>
                )
              ) : (
                <UnavailableRow label={t("account.panelUnavailable")} />
              )}
            </section>
          ) : null}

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
        </div>
      </div>

      <section
        aria-labelledby="account-quick-links"
        className="mt-6 overflow-hidden rounded-xl border border-border bg-surface lg:mt-8"
      >
        <PanelHeader id="account-quick-links" title={t("account.quickActionsHeading")} />
        <div className="grid grid-cols-2 gap-2 border-t border-border p-4 sm:grid-cols-3 lg:grid-cols-6">
          <QuickAction href="/account/orders" icon={PackageSearch} label={t("account.myOrders")} />
          <QuickAction
            href="/account/deliveries"
            icon={Truck}
            label={t("account.shell.deliveries")}
          />
          <QuickAction href="/account/wishlist" icon={Heart} label={t("account.shell.wishlist")} />
          <QuickAction
            href="/account/notifications"
            icon={Bell}
            label={t("account.shell.notifications")}
          />
          <QuickAction
            href="/account/settings"
            icon={Settings}
            label={t("account.shell.settings")}
          />
          <QuickAction href="/legal" icon={Scale} label={t("account.shell.legal")} />
        </div>
      </section>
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

/** Shown where a number would be, when the read behind it did not come back. */
function UnavailableRow({ label }: { label: string }) {
  return (
    <p className="border-t border-border px-5 py-4 text-sm leading-6 text-muted-foreground">
      {label}
    </p>
  );
}

/** One shortcut into a destination the buyer already owns. */
function QuickAction({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="flex min-h-16 flex-col justify-between gap-2 rounded-lg border border-border px-3 py-2.5 transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 text-xs font-medium">{label}</span>
    </Link>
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
      ) : unavailable ? (
        <UnavailableRow label={t("account.panelUnavailable")} />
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
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.35fr_1fr] lg:gap-8">
        <div className="space-y-6">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-52 rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
