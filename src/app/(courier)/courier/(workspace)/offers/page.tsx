import type { Metadata } from "next";
import { Inbox, Package, Truck } from "lucide-react";
import Link from "next/link";

import { CourierAvailabilityToggle } from "@/components/delivery/courier-availability-toggle";
import { CourierOfferCard } from "@/components/delivery/courier-offer-card";
import { MatchingHeartbeat } from "@/components/delivery/matching-heartbeat";
import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getCourierProfileByUser, listCourierOffers } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.offers.title"),
    description: t("delivery.courierApp.offers.description"),
    robots: { index: false, follow: false },
  };
}

/**
 * The offer board. SupplyHub's matcher decides who is asked, one driver at a time, so this page has no
 * search, no filter and nothing to request — it shows the standing offers the server already made to this
 * courier and how long each one stands. The countdown is the stored deadline rendered against the server
 * clock at request time; the browser never decides whether an offer still stands.
 */
export default async function CourierOffersPage() {
  const [i18n, guard] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/offers"),
  ]);
  const { t, locale } = i18n;
  const { actor, courierId } = guard;

  const [profile, offers] = await Promise.all([
    getCourierProfileByUser(actor.id),
    listCourierOffers(courierId),
  ]);

  const now = new Date();
  const standing = offers.filter((offer) => !offer.expiresAt || offer.expiresAt > now);

  return (
    <>
      <MatchingHeartbeat />

      <CourierPageHeader
        eyebrow={t("delivery.courierApp.offers.eyebrow")}
        title={t("delivery.courierApp.offers.title")}
        description={t("delivery.courierApp.offers.description")}
        action={
          <Button asChild variant="secondary" size="md">
            <Link href="/courier/deliveries">
              <Package className="size-4" aria-hidden="true" />
              {t("delivery.nav.deliveries")}
            </Link>
          </Button>
        }
      />

      {profile && profile.availability !== "ONLINE" ? (
        <CourierPanel className="mb-4 overflow-hidden">
          <CourierPanelHeading
            icon={Truck}
            title={t("delivery.courierApp.offers.availabilityTitle")}
          />
          <div className="grid gap-4 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] sm:px-5">
            <p className="text-xs leading-5 text-muted-foreground">
              {t("delivery.courierApp.offers.availabilityBody")}
            </p>
            <CourierAvailabilityToggle current={profile.availability} />
          </div>
        </CourierPanel>
      ) : null}

      <CourierPanel className="overflow-hidden">
        <CourierPanelHeading
          icon={Inbox}
          title={t("delivery.courierApp.offers.panel")}
          meta={
            <span className="text-xs text-muted-foreground tabular-nums">{standing.length}</span>
          }
        />

        {offers.length === 0 ? (
          <CourierEmptyState
            icon={Inbox}
            title={t("delivery.courierApp.offers.emptyTitle")}
            body={t("delivery.courierApp.offers.emptyBody")}
            action={
              <Button asChild variant="secondary" size="md">
                <Link href="/courier/deliveries">{t("delivery.nav.deliveries")}</Link>
              </Button>
            }
          />
        ) : (
          <ul className="grid gap-3 p-4 sm:p-5">
            {standing.map((offer) => (
              <CourierOfferCard
                key={offer.id}
                offer={offer}
                expired={Boolean(offer.expiresAt) && offer.expiresAt! <= now}
                t={t}
                locale={locale}
              />
            ))}
          </ul>
        )}
      </CourierPanel>
    </>
  );
}

export const instant = false;
