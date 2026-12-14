import type { Metadata } from "next";
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock3,
  FileWarning,
  Gauge,
  Inbox,
  LayoutGrid,
  Map as MapIcon,
  Package,
  ShieldCheck,
  Star,
  Truck,
  Wallet,
  Wifi,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ApplicationDossier } from "@/components/delivery/application-dossier";
import { CourierApplicationShell } from "@/components/delivery/courier-application-shell";
import { CourierAvailabilityToggle } from "@/components/delivery/courier-availability-toggle";
import { CourierDeliveryCard } from "@/components/delivery/courier-delivery-card";
import { MatchingHeartbeat } from "@/components/delivery/matching-heartbeat";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
  CourierRatioBar,
  CourierStatTile,
} from "@/components/delivery/courier-ui";
import { CourierWorkspaceShell } from "@/components/delivery/courier-workspace-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
} from "@/features/account/notifications";
import { decimalToCents } from "@/features/catalog/money";
import {
  canCourierAcceptOffers,
  courierApplicationLifecycle,
  courierApplicationStage,
  courierLifecycleLabelKey,
  courierLifecycleTone,
} from "@/features/delivery/courier-status";
import { groupCourierShipments } from "@/features/delivery/courier-queue";
import { CourierOfferCard } from "@/components/delivery/courier-offer-card";
import { computeCourierPerformance } from "@/features/delivery/courier-performance";
import { courierOnboardingHref } from "@/features/delivery/courier-onboarding";
import { courierAcceptanceView } from "@/features/legal/acceptance-view";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { requireCourier } from "@/server/auth/guards";
import { loadCourierOnboardingRow, courierStateOf } from "@/server/delivery/courier-onboarding-row";
import {
  getCourierDeliveryStats,
  getCourierProfileByUser,
  listCourierOffers,
  listCourierShipments,
} from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.nav.courierWorkspace"),
    description: t("delivery.courierApp.home.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierHomePage() {
  return (
    <Suspense fallback={<CourierHomeSkeleton />}>
      <CourierHomeContent />
    </Suspense>
  );
}

async function CourierHomeContent() {
  const [i18n, { actor }] = await Promise.all([getServerI18n(), requireCourier("/courier")]);
  const { t } = i18n;
  const profile = await getCourierProfileByUser(actor.id);

  if (!profile) {
    return (
      <CourierApplicationShell>
        <CourierPageHeader
          eyebrow={t("delivery.courierApp.application.eyebrow")}
          title={t("delivery.courier.missingProfileBody")}
        />
        <Button asChild>
          <Link href="/courier/register">{t("delivery.courier.goToRegistration")}</Link>
        </Button>
      </CourierApplicationShell>
    );
  }

  const application = profile.applications[0] ?? null;
  const stage = courierApplicationStage(profile.status, application?.status);
  const lifecycle = courierApplicationLifecycle(profile.status, application?.status);
  const canAcceptOffers = canCourierAcceptOffers(profile.status) && stage === "approved";

  if (canAcceptOffers) {
    const [offers, shipments, stats, notifications, unreadCount] = await Promise.all([
      listCourierOffers(profile.id),
      listCourierShipments(profile.id),
      getCourierDeliveryStats(profile.id),
      listAccountNotifications(actor.id, 5),
      countUnreadAccountNotifications(actor.id),
    ]);

    const today = new Date();
    const groups = groupCourierShipments(shipments);
    const activeShipments = groups.queue;
    const completedShipments = groups.completed;
    const standingOffers = offers.filter((offer) => !offer.expiresAt || offer.expiresAt > today);
    const performance = computeCourierPerformance(shipments, today);
    const photo =
      profile.applications[0]?.documents.find((document) => document.type === "PROFILE_PHOTO") ??
      null;
    const managed = profile.registrationSource === "SELLER_MANAGED";
    const sellerName = profile.vendor?.companyName ?? profile.vendor?.name ?? null;
    const todayShipments = completedShipments.filter(
      (shipment) => shipment.deliveredAt && isSameDay(shipment.deliveredAt, today),
    );
    const todayTotals = sumFeeRows(
      todayShipments.map((shipment) => ({
        fee: shipment.deliveryFee,
        currency: shipment.currency,
      })),
    );
    const recentTotals = sumFeeRows(
      completedShipments.map((shipment) => ({
        fee: shipment.deliveryFee,
        currency: shipment.currency,
      })),
    );
    const firstName = profile.legalName.split(/\s+/)[0] ?? profile.legalName;
    const leadActive = activeShipments[0] ?? null;

    return (
      <CourierWorkspaceShell actor={{ id: actor.id, name: actor.name, email: actor.email }}>
        <MatchingHeartbeat />
        <CourierPageHeader
          eyebrow={t("delivery.courierApp.home.eyebrow")}
          title={t("delivery.courierApp.home.title", { name: firstName })}
          description={t("delivery.courierApp.home.description")}
          action={
            <span className="inline-flex items-center gap-2 rounded-full border border-success/25 bg-success/10 px-3 py-1.5 text-xs font-semibold text-success">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />
                <span className="relative inline-flex size-2 rounded-full bg-success" />
              </span>
              {t("delivery.courierApp.home.approved")}
            </span>
          }
        />

        <div className="grid items-start gap-4 lg:grid-cols-[1.15fr_0.85fr]">
          <CourierPanel className="overflow-hidden p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-4">
              {photo ? (
                <img
                  src={`/api/delivery/documents/${photo.id}`}
                  alt=""
                  className="size-16 shrink-0 rounded-2xl border border-border/70 object-cover"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="grid size-16 shrink-0 place-items-center rounded-2xl border border-border/70 bg-surface-muted font-display text-xl font-bold"
                >
                  {initialsOf(profile.legalName)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[0.6875rem] font-semibold tracking-[0.16em] text-accent uppercase">
                  {managed
                    ? t("delivery.courierApp.home.identityManaged")
                    : t("delivery.courierApp.home.identityIndependent")}
                </p>
                <h2 className="mt-1 truncate font-display text-xl leading-tight font-semibold tracking-[-0.03em] sm:text-2xl">
                  {profile.legalName}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="size-3.5 text-success" aria-hidden="true" />
                    {t("delivery.courierApp.home.approved")}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {profile.region}
                    {profile.district ? `, ${profile.district}` : ""}
                  </span>
                  {managed && sellerName ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t("delivery.courierApp.home.managedFor", { seller: sellerName })}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="mt-5 border-t border-border/60 pt-5">
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  {profile.availability === "ONLINE" ? (
                    <Wifi className="size-4 text-success" aria-hidden="true" />
                  ) : profile.availability === "ON_DELIVERY" ? (
                    <Package className="size-4 text-warning" aria-hidden="true" />
                  ) : (
                    <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />
                  )}
                  {t("delivery.courierApp.home.availability")}
                </h3>
                <Badge
                  tone={
                    profile.availability === "ONLINE"
                      ? "success"
                      : profile.availability === "ON_DELIVERY"
                        ? "clay"
                        : "neutral"
                  }
                >
                  {t(`delivery.statuses.availability.${profile.availability}`)}
                </Badge>
              </div>
              <CourierAvailabilityToggle current={profile.availability} />
            </div>
          </CourierPanel>

          <CourierPanel className="p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <CourierStatTile
                icon={CheckCircle2}
                label={t("delivery.courierApp.home.todayDeliveries")}
                value={todayShipments.length}
                meta={formatDateOrDash(i18n, today)}
              />
              <CourierStatTile
                icon={Truck}
                label={t("delivery.courierApp.home.activeDeliveries")}
                value={activeShipments.length}
                meta={`${stats.assigned} ${t("delivery.courier.statsAssigned")} · ${stats.inProgress} ${t("delivery.courier.statsInProgress")}`}
              />
              <CourierStatTile
                icon={Inbox}
                label={t("delivery.courierApp.home.availableOffers")}
                value={standingOffers.length}
                meta={t("delivery.courierApp.home.liveOffers")}
              />
              <CourierStatTile
                icon={Wallet}
                label={t("delivery.courierApp.home.completedDeliveries")}
                value={stats.completed}
                meta={t("delivery.courierApp.home.earningsSummary")}
              />
            </div>
          </CourierPanel>
        </div>

        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-4">
            {leadActive ? (
              <ActiveDeliverySpotlight
                shipment={leadActive}
                remaining={activeShipments.length - 1}
                i18n={i18n}
              />
            ) : null}

            <CourierPanel className="overflow-hidden">
              <CourierPanelHeading
                icon={Inbox}
                title={t("delivery.courierApp.home.liveOffers")}
                meta={
                  standingOffers.length > 0 ? (
                    <Badge tone="accent">{standingOffers.length}</Badge>
                  ) : undefined
                }
              />
              {standingOffers.length === 0 ? (
                <CourierEmptyState
                  icon={Clock3}
                  title={t("delivery.courierApp.home.liveOffers")}
                  body={t("delivery.courierApp.home.noOffers")}
                />
              ) : (
                <>
                  <ul className="grid gap-3 p-4 sm:p-5">
                    {standingOffers.slice(0, 3).map((offer) => (
                      <CourierOfferCard
                        key={offer.id}
                        offer={offer}
                        expired={offer.expiresAt !== null && offer.expiresAt <= today}
                        t={t}
                        locale={i18n.locale}
                      />
                    ))}
                  </ul>
                  {standingOffers.length > 3 ? (
                    <div className="border-t border-border/60 p-4 sm:p-5">
                      <Button asChild variant="secondary" size="sm" className="w-full">
                        <Link href="/courier/offers">
                          {t("delivery.courierApp.home.allOffers", {
                            count: standingOffers.length,
                          })}
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </CourierPanel>

            {activeShipments.length > 1 ? (
              <CourierPanel className="overflow-hidden">
                <CourierPanelHeading
                  icon={Truck}
                  title={t("delivery.courierApp.home.alsoActive")}
                  meta={
                    <Button asChild variant="ghost" size="sm" className="text-xs">
                      <Link href="/courier/deliveries">
                        {t("delivery.courierApp.home.openDeliveries")}
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  }
                />
                <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
                  {activeShipments.slice(1, 5).map((shipment) => (
                    <CourierDeliveryCard
                      key={shipment.id}
                      shipmentId={shipment.id}
                      shipmentNumber={shipment.shipmentNumber}
                      orderNumber={shipment.order.orderNumber}
                      vendorName={shipment.vendor.name}
                      pickupCity={shipment.pickupCity}
                      dropoffCity={shipment.dropoffCity}
                      dropoffRegion={shipment.dropoffRegion}
                      status={shipment.status}
                      fee={shipment.deliveryFee}
                      currency={shipment.currency}
                      locale={i18n.locale}
                      packageLabel={t("delivery.common.packages", {
                        count: shipment.items.reduce((total, item) => total + item.quantity, 0),
                      })}
                      t={t}
                    />
                  ))}
                </div>
              </CourierPanel>
            ) : null}

            <CourierPanel className="overflow-hidden">
              <CourierPanelHeading
                icon={CheckCircle2}
                title={t("delivery.courierApp.home.recentCompleted")}
                meta={
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {completedShipments.length}
                  </span>
                }
              />
              {completedShipments.length === 0 ? (
                <CourierEmptyState
                  icon={CheckCircle2}
                  title={t("delivery.courierApp.home.recentCompleted")}
                  body={t("delivery.courierApp.home.noCompleted")}
                />
              ) : (
                <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
                  {completedShipments.slice(0, 4).map((shipment) => (
                    <CourierDeliveryCard
                      key={shipment.id}
                      shipmentId={shipment.id}
                      shipmentNumber={shipment.shipmentNumber}
                      orderNumber={shipment.order.orderNumber}
                      vendorName={shipment.vendor.name}
                      pickupCity={shipment.pickupCity}
                      dropoffCity={shipment.dropoffCity}
                      dropoffRegion={shipment.dropoffRegion}
                      status={shipment.status}
                      fee={shipment.deliveryFee}
                      currency={shipment.currency}
                      locale={i18n.locale}
                      dateLabel={
                        shipment.deliveredAt ? formatDateOrDash(i18n, shipment.deliveredAt) : null
                      }
                      t={t}
                    />
                  ))}
                </div>
              )}
            </CourierPanel>
          </div>

          <div className="space-y-4">
            <CourierPanel className="overflow-hidden">
              <CourierPanelHeading
                icon={Wallet}
                title={t("delivery.courierApp.home.earningsSummary")}
              />
              <div className="space-y-3 p-4 sm:p-5">
                <div className="rounded-2xl border border-border/70 bg-surface-sunken/40 p-4">
                  <p className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    {t("delivery.courierApp.home.earningsToday")}
                  </p>
                  <p className="mt-1.5 font-display text-2xl leading-none font-semibold tracking-[-0.03em] break-words tabular-nums">
                    {formatTotals(i18n, todayTotals)}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    {t("delivery.fee.payDirectNote")}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2.5">
                    <dt className="text-muted-foreground">
                      {t("delivery.courierApp.home.completedDeliveries")}
                    </dt>
                    <dd className="mt-1 font-display text-xl font-semibold tabular-nums">
                      {stats.completed}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2.5">
                    <dt className="text-muted-foreground">
                      {t("delivery.courierApp.earnings.total")}
                    </dt>
                    <dd className="mt-1 font-display text-lg leading-tight font-semibold break-words tabular-nums">
                      {formatTotals(i18n, recentTotals)}
                    </dd>
                  </div>
                </dl>
                <p className="text-[0.6875rem] leading-4 text-muted-foreground">
                  {t("delivery.courierApp.earnings.recentBasis", {
                    count: String(completedShipments.length),
                  })}
                </p>
                <Button asChild variant="secondary" size="sm" className="w-full">
                  <Link href="/courier/earnings">
                    {t("delivery.courierApp.home.openEarnings")}
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </CourierPanel>

            <CourierPanel className="overflow-hidden">
              <CourierPanelHeading
                icon={Gauge}
                title={t("delivery.courierApp.home.performanceTitle")}
              />
              <div className="space-y-4 p-4 sm:p-5">
                {performance.completionRate === null ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t("delivery.courierApp.performance.ratesEmpty")}
                  </p>
                ) : (
                  <CourierRatioBar
                    share={performance.completionRate}
                    label={t("delivery.courierApp.performance.completionRate")}
                    caption={t("delivery.courierApp.performance.completionBasis", {
                      done: performance.delivered,
                      total: performance.closed,
                    })}
                  />
                )}
                <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-surface-sunken/40 p-3">
                  <Star className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium">{t("delivery.courierApp.home.rating")}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {t("delivery.courierApp.home.ratingUnavailable")}
                    </p>
                  </div>
                </div>
                <Button asChild variant="secondary" size="sm" className="w-full">
                  <Link href="/courier/performance">
                    {t("delivery.courierApp.home.openPerformance")}
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </CourierPanel>

            <CourierPanel className="overflow-hidden">
              <CourierPanelHeading
                icon={LayoutGrid}
                title={t("delivery.courierApp.home.quickActions")}
              />
              <div className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-3 sm:p-5">
                <QuickAction
                  href="/courier/deliveries"
                  icon={Package}
                  label={t("delivery.courierApp.home.openDeliveries")}
                />
                <QuickAction href="/courier/offers" icon={Inbox} label={t("delivery.nav.offers")} />
                <QuickAction
                  href="/courier/map"
                  icon={MapIcon}
                  label={t("delivery.courierApp.home.openMap")}
                />
                <QuickAction
                  href="/courier/earnings"
                  icon={Wallet}
                  label={t("delivery.courierApp.home.openEarnings")}
                />
                <QuickAction
                  href="/courier/notifications"
                  icon={Bell}
                  label={t("delivery.nav.notifications")}
                />
                <QuickAction
                  href="/courier/settings"
                  icon={ShieldCheck}
                  label={t("delivery.courierApp.home.openSettings")}
                />
              </div>
            </CourierPanel>

            <CourierPanel className="overflow-hidden">
              <CourierPanelHeading
                icon={Bell}
                title={t("delivery.courierApp.home.notifications")}
                meta={
                  unreadCount > 0 ? (
                    <Badge tone="accent">
                      {t("delivery.courier.notificationsUnread", { count: unreadCount })}
                    </Badge>
                  ) : undefined
                }
              />
              {notifications.length === 0 ? (
                <CourierEmptyState
                  icon={Bell}
                  title={t("delivery.courierApp.home.notifications")}
                  body={t("delivery.courierApp.home.noNotifications")}
                />
              ) : (
                <>
                  <ul className="divide-y divide-border/60">
                    {notifications.map((notification) => {
                      const body = resolveMessage(
                        t,
                        notification.bodyKey,
                        t("account.notifications.genericBody"),
                      );
                      return (
                        <li key={notification.id} className="px-4 py-3 sm:px-5">
                          <p
                            className={
                              notification.readAt === null
                                ? "text-xs font-semibold text-foreground"
                                : "text-xs font-medium text-muted-foreground"
                            }
                          >
                            {resolveMessage(
                              t,
                              notification.titleKey,
                              t("account.notifications.genericTitle"),
                            )}
                          </p>
                          {body.includes("{") ? null : (
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">{body}</p>
                          )}
                          <p className="mt-1 text-[0.6875rem] text-muted-foreground tabular-nums">
                            {i18n.formatDate(notification.createdAt)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="border-t border-border/60 p-3 sm:px-4">
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                      className="w-full justify-between text-xs"
                    >
                      <Link href="/courier/notifications">
                        {t("delivery.courierApp.home.openNotifications")}
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                </>
              )}
            </CourierPanel>
          </div>
        </div>
      </CourierWorkspaceShell>
    );
  }

  const onboardingRow = await loadCourierOnboardingRow(actor.id);
  const reviewNote = application?.rejectionReason ?? application?.reviewNote ?? null;
  const sellerManaged = profile.registrationSource === "SELLER_MANAGED";
  const showDossier =
    onboardingRow &&
    (lifecycle === "not_submitted" ||
      lifecycle === "submitted" ||
      lifecycle === "resubmission" ||
      lifecycle === "rejected");
  const acceptance =
    showDossier && onboardingRow && !sellerManaged && lifecycle === "not_submitted"
      ? await courierAcceptanceView(actor.id)
      : null;

  const statusCopy = applicationStatusCopy(lifecycle, t);
  const canContinue = lifecycle === "not_submitted";
  const canOpenApplication =
    lifecycle === "submitted" || lifecycle === "resubmission" || lifecycle === "rejected";

  return (
    <CourierApplicationShell>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.application.eyebrow")}
        title={statusCopy.title}
        description={statusCopy.body}
        action={
          <Badge tone={courierLifecycleTone(lifecycle)}>
            {t(courierLifecycleLabelKey(lifecycle, profile.registrationSource))}
          </Badge>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-4">
          {onboardingRow ? (
            <CourierOnboardingStepper state={courierStateOf(onboardingRow)} active={null} />
          ) : null}

          {application?.submittedAt ? (
            <p className="text-xs text-muted-foreground tabular-nums">
              {t("delivery.courierApp.application.submittedOn")}:{" "}
              {i18n.formatDate(application.submittedAt)}
            </p>
          ) : null}

          {canContinue || canOpenApplication ? (
            <div className="flex flex-wrap gap-2">
              {canContinue ? (
                <Button asChild>
                  <Link href={courierOnboardingHref("account")}>
                    {t("delivery.courierApp.application.continueApplication")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
              {canOpenApplication ? (
                <Button asChild variant={lifecycle === "submitted" ? "secondary" : "accent"}>
                  <Link href="/courier/register/review">
                    {lifecycle === "submitted"
                      ? t("delivery.courierApp.application.reviewApplication")
                      : t("delivery.courierApp.application.continueApplication")}
                  </Link>
                </Button>
              ) : null}
            </div>
          ) : null}

          {showDossier && onboardingRow ? (
            <ApplicationDossier
              row={onboardingRow}
              lifecycle={lifecycle}
              acceptance={acceptance?.controls ?? []}
              t={t}
              formatDate={i18n.formatDate}
            />
          ) : null}
        </div>

        <div className="space-y-4">
          <CourierPanel className="p-5">
            <div className="flex items-start gap-3">
              {lifecycle === "suspended" || lifecycle === "deactivated" ? (
                <FileWarning className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
              ) : lifecycle === "rejected" || lifecycle === "resubmission" ? (
                <FileWarning className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
              ) : lifecycle === "submitted" ? (
                <Clock3 className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
              ) : (
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">{statusCopy.title}</h2>
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{statusCopy.body}</p>
                {reviewNote && (lifecycle === "rejected" || lifecycle === "resubmission") ? (
                  <Notice tone="warning" className="mt-3">
                    <span className="font-medium">
                      {t("delivery.courierApp.application.reviewerNote")}
                    </span>
                    <span className="mt-1 block">{reviewNote}</span>
                  </Notice>
                ) : null}
                {profile.suspensionReason &&
                (lifecycle === "suspended" || lifecycle === "deactivated") ? (
                  <Notice tone="danger" className="mt-3">
                    <span className="font-medium">
                      {t("delivery.courierApp.application.suspensionReason")}
                    </span>
                    <span className="mt-1 block">{profile.suspensionReason}</span>
                  </Notice>
                ) : null}
              </div>
            </div>
          </CourierPanel>

          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={ShieldCheck}
              title={t("delivery.courier.applicationHeading")}
            />
            <dl className="divide-y divide-border/60 px-4 text-xs sm:px-5">
              <ProfileRow label={t("delivery.common.name")} value={profile.legalName} />
              <ProfileRow label={t("delivery.common.phone")} value={profile.phone} />
              <ProfileRow
                label={t("delivery.common.area")}
                value={`${profile.region}${profile.district ? `, ${profile.district}` : ""}`}
              />
              <ProfileRow
                label={t("delivery.courier.applicationStatusLabel")}
                value={t(courierLifecycleLabelKey(lifecycle, profile.registrationSource))}
              />
              {profile.approvedAt ? (
                <ProfileRow
                  label={t("delivery.common.approvedOn")}
                  value={i18n.formatDate(profile.approvedAt)}
                />
              ) : null}
            </dl>
          </CourierPanel>

          <CourierPanel className="p-5">
            <h2 className="text-sm font-semibold">{t("delivery.courierApp.home.profileTitle")}</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {t("delivery.courierApp.home.profileBody")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild variant="secondary" size="sm">
                <Link href="/courier/details">
                  {t("delivery.courierApp.application.viewDetails")}
                </Link>
              </Button>
            </div>
          </CourierPanel>
        </div>
      </div>
    </CourierApplicationShell>
  );
}

function QuickAction({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: typeof Package;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="group flex min-h-20 flex-col justify-between gap-2 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 transition-colors hover:border-accent/45 hover:bg-surface-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="grid size-8 place-items-center rounded-lg border border-border/70 bg-surface-muted/70 text-accent">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="text-xs leading-4 font-medium">{label}</span>
    </Link>
  );
}

/**
 * The job that needs the courier this minute, stated first: the queue already ranks by what is standing at
 * a door, so the head of the queue is the delivery to act on. Everything on the card is stored data — the
 * reference, the two ends of the trip, the fee the courier collects, and the stage the server recorded.
 */
function ActiveDeliverySpotlight({
  shipment,
  remaining,
  i18n,
}: {
  shipment: Awaited<ReturnType<typeof listCourierShipments>>[number];
  remaining: number;
  i18n: ServerI18n;
}) {
  const { t, formatCurrency } = i18n;
  const fee = shipment.deliveryFee
    ? formatCurrency(decimalToCents(shipment.deliveryFee), shipment.currency)
    : null;
  const packages = shipment.items.reduce((total, item) => total + item.quantity, 0);

  return (
    <CourierPanel className="overflow-hidden">
      <CourierPanelHeading
        icon={Truck}
        title={t("delivery.courierApp.home.activeNow")}
        meta={
          <span className="text-xs text-muted-foreground tabular-nums">
            {remaining > 0
              ? t("delivery.courierApp.home.alsoActiveCount", { count: remaining })
              : t("delivery.courierApp.home.singleActive")}
          </span>
        }
      />
      <div className="p-4 sm:p-5">
        <div className="rounded-[1rem] border border-accent/30 bg-accent-soft/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-sm font-semibold tabular-nums">
                {shipment.shipmentNumber}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {shipment.vendor.name} · {shipment.order.orderNumber}
              </p>
            </div>
            <Badge tone="accent">{t(`delivery.statuses.shipment.${shipment.status}`)}</Badge>
          </div>

          <p className="mt-3 text-sm font-medium">
            {shipment.pickupCity ?? shipment.vendor.name}
            <span className="mx-1.5 text-muted-foreground" aria-hidden="true">
              →
            </span>
            {shipment.dropoffCity}
            {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {fee ? `${fee} · ` : ""}
            {t("delivery.common.packages", { count: packages })}
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`/courier/shipments/${shipment.id}`}>
                {t("delivery.courierApp.home.openActive")}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link href={`/courier/map?shipment=${shipment.id}`}>
                <MapIcon className="size-4" aria-hidden="true" />
                {t("delivery.courierApp.home.navigate")}
              </Link>
            </Button>
            {remaining > 0 ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/courier/deliveries">{t("delivery.nav.deliveries")}</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </CourierPanel>
  );
}

function ProfileRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

function applicationStatusCopy(
  lifecycle: ReturnType<typeof courierApplicationLifecycle>,
  t: (key: string) => string,
): { title: string; body: string } {
  switch (lifecycle) {
    case "not_submitted":
      return {
        title: t("delivery.courierApp.application.draftTitle"),
        body: t("delivery.courierApp.application.draftBody"),
      };
    case "submitted":
      return {
        title: t("delivery.courierApp.application.pendingTitle"),
        body: t("delivery.courierApp.application.pendingBody"),
      };
    case "resubmission":
      return {
        title: t("delivery.courierApp.application.resubmitTitle"),
        body: t("delivery.courierApp.application.resubmitBody"),
      };
    case "rejected":
      return {
        title: t("delivery.courierApp.application.rejectedTitle"),
        body: t("delivery.courierApp.application.rejectedBody"),
      };
    case "suspended":
      return {
        title: t("delivery.courierApp.application.suspendedTitle"),
        body: t("delivery.courierApp.application.suspendedBody"),
      };
    case "deactivated":
      return {
        title: t("delivery.courierApp.application.deactivatedTitle"),
        body: t("delivery.courierApp.application.deactivatedBody"),
      };
    default:
      return {
        title: t("delivery.courierApp.application.restrictedTitle"),
        body: t("delivery.courierApp.application.restrictedBody"),
      };
  }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase() || "S";
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDateOrDash(i18n: ServerI18n, value: Date): string {
  return i18n.formatDate(value, { day: "numeric", month: "short" });
}

function formatTotals(i18n: ServerI18n, totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals.entries())
    .map(([currency, cents]) => i18n.formatCurrency(cents, currency))
    .join(" · ");
}

function sumFeeRows(rows: Array<{ fee: { toString(): string }; currency: string }>) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + decimalToCents(row.fee));
  }
  return totals;
}

function resolveMessage(t: (key: string) => string, key: string, fallback: string): string {
  const value = t(key);
  return value === key ? fallback : value;
}

async function CourierHomeSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="courier-app min-h-dvh p-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
