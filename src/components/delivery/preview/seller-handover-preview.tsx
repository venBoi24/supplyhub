"use client";

import { useState } from "react";
import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  Handshake,
  History,
  MapPinned,
  Package,
  Phone,
  RotateCcw,
  Truck,
  UserRound,
} from "lucide-react";

import { ShipmentLocationMap } from "@/components/delivery/shipment-location-map";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { ShipmentTimeline, type TimelineEvent } from "@/components/delivery/shipment-timeline";
import {
  DemoBanner,
  DemoNote,
  PreviewBadge,
  PreviewPanel,
  StageSwitcher,
} from "@/components/delivery/preview/preview-ui";
import {
  PREVIEW_CLOCK,
  PREVIEW_COURIER,
  PREVIEW_ROUTE,
  PREVIEW_SHIPMENT,
} from "@/components/delivery/preview/preview-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { ShipmentStatus } from "@/generated/prisma/enums";
import { useI18n } from "@/i18n/client";

type Stage =
  | "packing"
  | "searching"
  | "assigned"
  | "at_pickup"
  | "handover_seller"
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "failed";

const STATUS: Record<Stage, ShipmentStatus> = {
  packing: "PENDING",
  searching: "READY_FOR_PICKUP",
  assigned: "ASSIGNED",
  at_pickup: "ARRIVED_AT_PICKUP",
  handover_seller: "ARRIVED_AT_PICKUP",
  picked_up: "PICKED_UP",
  in_transit: "IN_TRANSIT",
  out_for_delivery: "OUT_FOR_DELIVERY",
  delivered: "DELIVERED",
  failed: "FAILED",
};

const COURIER_FIX: Partial<Record<Stage, number>> = {
  assigned: 0,
  at_pickup: 1,
  handover_seller: 1,
  picked_up: 2,
  in_transit: 3,
  out_for_delivery: 4,
  delivered: 5,
  failed: 3,
};

function rank(stage: Stage): number {
  switch (stage) {
    case "packing":
    case "searching":
      return 0;
    case "assigned":
      return 1;
    case "at_pickup":
    case "handover_seller":
      return 2;
    case "picked_up":
      return 3;
    case "in_transit":
      return 4;
    case "out_for_delivery":
      return 5;
    case "delivered":
    case "failed":
      return 7;
  }
}

export function SellerHandoverPreview() {
  const { t, formatDate, formatCurrency } = useI18n();
  const [stage, setStage] = useState<Stage>("packing");

  function resetPreview() {
    setStage("packing");
  }

  function nextStage() {
    setStage((current) => {
      if (current === "assigned") return "at_pickup";
      if (current === "picked_up") return "in_transit";
      if (current === "in_transit") return "out_for_delivery";
      if (current === "out_for_delivery") return "delivered";
      return current;
    });
  }

  const stages = [
    { id: "packing", label: t("delivery.preview.states.packing") },
    { id: "searching", label: t("delivery.preview.states.searching") },
    { id: "assigned", label: t("delivery.preview.states.assigned") },
    { id: "at_pickup", label: t("delivery.preview.states.atPickup") },
    { id: "handover_seller", label: t("delivery.preview.states.handoverOneSided") },
    { id: "picked_up", label: t("delivery.preview.states.handoverBoth") },
    { id: "in_transit", label: t("delivery.preview.states.inTransit") },
    { id: "out_for_delivery", label: t("delivery.preview.states.outForDelivery") },
    { id: "delivered", label: t("delivery.preview.states.delivered") },
    { id: "failed", label: t("delivery.preview.states.failed") },
  ];

  const reached = rank(stage);
  const sellerConfirmed = reached >= 2 && stage !== "at_pickup";
  const courierConfirmed = reached >= 3;

  const events: TimelineEvent[] = [];
  if (reached >= 1) {
    events.push({
      id: "assigned",
      fromStatus: "READY_FOR_PICKUP",
      toStatus: "ASSIGNED",
      note: null,
      createdAt: PREVIEW_CLOCK.accepted,
    });
  }
  if (reached >= 2) {
    events.push({
      id: "at_pickup",
      fromStatus: "ACCEPTED",
      toStatus: "ARRIVED_AT_PICKUP",
      note: null,
      createdAt: PREVIEW_CLOCK.atPickup,
    });
  }
  if (reached >= 3) {
    events.push({
      id: "picked_up",
      fromStatus: "ARRIVED_AT_PICKUP",
      toStatus: "PICKED_UP",
      note: null,
      createdAt: PREVIEW_CLOCK.pickedUp,
    });
  }
  if (stage === "failed") {
    events.push({
      id: "failed",
      fromStatus: "PICKED_UP",
      toStatus: "FAILED",
      note: t("delivery.reasons.BUYER_UNAVAILABLE"),
      createdAt: PREVIEW_CLOCK.failed,
    });
  } else {
    if (reached >= 4) {
      events.push({
        id: "transit",
        fromStatus: "PICKED_UP",
        toStatus: "IN_TRANSIT",
        note: null,
        createdAt: PREVIEW_CLOCK.inTransit,
      });
    }
    if (reached >= 5) {
      events.push({
        id: "out",
        fromStatus: "IN_TRANSIT",
        toStatus: "OUT_FOR_DELIVERY",
        note: null,
        createdAt: PREVIEW_CLOCK.outForDelivery,
      });
    }
    if (reached >= 7) {
      events.push({
        id: "delivered",
        fromStatus: "OUT_FOR_DELIVERY",
        toStatus: "DELIVERED",
        note: null,
        createdAt: PREVIEW_CLOCK.delivered,
      });
    }
  }

  const fixIndex = COURIER_FIX[stage];
  const fix = fixIndex === undefined ? null : (PREVIEW_ROUTE[fixIndex] ?? PREVIEW_ROUTE[0]);
  const courierVisible = reached >= 1 || stage === "failed";
  const handoverVisible = ["at_pickup", "handover_seller", "picked_up"].includes(stage);

  const markers = [
    {
      id: "pickup" as const,
      latitude: PREVIEW_SHIPMENT.pickup.latitude,
      longitude: PREVIEW_SHIPMENT.pickup.longitude,
    },
    {
      id: "dropoff" as const,
      latitude: PREVIEW_SHIPMENT.dropoff.latitude,
      longitude: PREVIEW_SHIPMENT.dropoff.longitude,
    },
    ...(fix
      ? [
          {
            id: "courier" as const,
            latitude: fix.latitude,
            longitude: fix.longitude,
            observedAt: "2026-12-13T09:16:00Z",
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <PreviewBadge />
          <span className="text-xs text-muted-foreground">
            {t("delivery.preview.seller.scope")}
          </span>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={resetPreview}>
          <RotateCcw className="size-4" aria-hidden="true" />
          {t("delivery.preview.reset")}
        </Button>
      </div>

      <DemoBanner />
      <StageSwitcher stages={stages} value={stage} onChange={(id) => setStage(id as Stage)} />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <PreviewPanel
            icon={Package}
            title={t("delivery.preview.seller.orderTitle")}
            action={<ShipmentStatusBadge status={STATUS[stage]} t={t} />}
          >
            <div className="border-b border-border px-4 py-3">
              <p className="font-mono text-sm font-semibold tabular-nums">
                {PREVIEW_SHIPMENT.orderNumber}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {PREVIEW_SHIPMENT.number} · {PREVIEW_SHIPMENT.vendor}
              </p>
            </div>

            <div className="grid gap-3 px-4 py-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border p-3">
                <p className="font-mono text-[0.625rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
                  {t("delivery.common.pickup")}
                </p>
                <p className="mt-1 text-sm font-medium">{PREVIEW_SHIPMENT.pickup.name}</p>
                <p className="text-xs leading-5 text-muted-foreground">
                  {PREVIEW_SHIPMENT.pickup.address}
                  <br />
                  {PREVIEW_SHIPMENT.pickup.city}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="font-mono text-[0.625rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
                  {t("delivery.common.dropoff")}
                </p>
                <p className="mt-1 text-sm font-medium">{PREVIEW_SHIPMENT.dropoff.name}</p>
                <p className="text-xs leading-5 text-muted-foreground">
                  {PREVIEW_SHIPMENT.dropoff.address}
                  <br />
                  {PREVIEW_SHIPMENT.dropoff.city}
                </p>
              </div>
            </div>

            <ul className="space-y-1 border-t border-border px-4 py-3 text-xs">
              {PREVIEW_SHIPMENT.items.map((item) => (
                <li key={item.name} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    × {item.quantity}
                  </span>
                </li>
              ))}
              <li className="flex items-baseline justify-between gap-3 border-t border-border/60 pt-1.5 text-muted-foreground">
                <span>{t("delivery.common.packages", { count: PREVIEW_SHIPMENT.packages })}</span>
                <span>{t("delivery.preview.km", { km: PREVIEW_SHIPMENT.distanceKm })}</span>
              </li>
            </ul>
          </PreviewPanel>

          {stage === "packing" ? (
            <PreviewPanel icon={Package} title={t("delivery.preview.seller.packingTitle")}>
              <div className="px-4 py-4">
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.preview.seller.packingHint")}
                </p>
                <Button type="button" className="mt-3" onClick={() => setStage("searching")}>
                  {t("delivery.preview.seller.markReady")}
                </Button>
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "searching" ? (
            <PreviewPanel icon={Clock3} title={t("delivery.preview.seller.searchingTitle")}>
              <div className="px-4 py-4">
                <Notice tone="info">
                  <span className="font-medium">{t("delivery.matching.searching")}</span>
                  <span className="mt-0.5 block text-xs leading-5">
                    {t("delivery.preview.seller.searchingBody")}
                  </span>
                </Notice>
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "assigned" ? (
            <PreviewPanel icon={Truck} title={t("delivery.preview.seller.assignedTitle")}>
              <div className="px-4 py-4">
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.preview.seller.assignedBody")}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={nextStage}
                >
                  {t("delivery.preview.nextState")}
                </Button>
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "at_pickup" ? (
            <PreviewPanel icon={Truck} title={t("delivery.preview.seller.atPickupTitle")}>
              <div className="px-4 py-3">
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.courier.handoverHint")}
                </p>
              </div>
            </PreviewPanel>
          ) : null}

          {handoverVisible ? (
            <PreviewPanel icon={Handshake} title={t("delivery.seller.handoverTitle")}>
              <div className="px-4 py-4">
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.preview.seller.handoverBody")}
                </p>
                <ul className="mt-3 space-y-1.5 text-xs">
                  <li className="flex items-center justify-between gap-2">
                    <span>{t("delivery.seller.handoverSeller")}</span>
                    <Badge tone={sellerConfirmed ? "success" : "neutral"}>
                      {sellerConfirmed
                        ? t("delivery.seller.handoverConfirmed")
                        : t("delivery.seller.handoverPending")}
                    </Badge>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>{t("delivery.seller.handoverCourier")}</span>
                    <Badge tone={courierConfirmed ? "success" : "neutral"}>
                      {courierConfirmed
                        ? t("delivery.seller.handoverConfirmed")
                        : t("delivery.seller.handoverPending")}
                    </Badge>
                  </li>
                </ul>

                {stage === "at_pickup" ? (
                  <Button
                    type="button"
                    className="mt-3"
                    onClick={() => setStage("handover_seller")}
                  >
                    {t("delivery.preview.seller.confirmHandover")}
                  </Button>
                ) : null}

                {stage === "handover_seller" ? (
                  <div className="mt-3 space-y-2">
                    <Notice tone="info" className="text-xs">
                      {t("delivery.preview.seller.waitingCourier")}
                    </Notice>
                    <Button type="button" variant="secondary" onClick={() => setStage("picked_up")}>
                      {t("delivery.preview.seller.simulateCourierReceipt")}
                    </Button>
                  </div>
                ) : null}

                {stage === "picked_up" ? (
                  <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-success">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {t("delivery.preview.seller.bothConfirmed")}
                  </p>
                ) : null}
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "in_transit" || stage === "out_for_delivery" ? (
            <PreviewPanel icon={Truck} title={t("delivery.preview.seller.transitTitle")}>
              <div className="px-4 py-4">
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.preview.seller.transitBody")}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={nextStage}
                >
                  {t("delivery.preview.nextState")}
                </Button>
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "delivered" ? (
            <PreviewPanel icon={CheckCircle2} title={t("delivery.preview.seller.deliveredTitle")}>
              <div className="px-4 py-4">
                <Notice tone="success">
                  <span className="font-medium">{t("delivery.preview.seller.deliveredTitle")}</span>
                  <span className="mt-0.5 block text-xs leading-5">
                    {t("delivery.preview.seller.deliveredBody")}
                  </span>
                </Notice>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("delivery.buyer.feeExpected")}:{" "}
                  <span className="font-medium text-foreground tabular-nums">
                    {formatCurrency(PREVIEW_SHIPMENT.feeCents, PREVIEW_SHIPMENT.currency)}
                  </span>{" "}
                  · {t("delivery.fee.actualLabel")}
                </p>
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "failed" ? (
            <PreviewPanel icon={CircleAlert} title={t("delivery.preview.seller.failedTitle")}>
              <div className="px-4 py-4">
                <Notice tone="danger">
                  <span className="font-medium">{t("delivery.preview.seller.failedTitle")}</span>
                  <span className="mt-0.5 block text-xs leading-5">
                    {t("delivery.preview.seller.failedBody")}
                  </span>
                </Notice>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("delivery.common.failureReason")}: {t("delivery.reasons.BUYER_UNAVAILABLE")}
                </p>
              </div>
            </PreviewPanel>
          ) : null}
        </div>

        <div className="space-y-4">
          {courierVisible ? (
            <PreviewPanel icon={UserRound} title={t("delivery.preview.buyer.courierTitle")}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-4">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-[6px] border border-accent/30 bg-accent-soft font-display text-xs font-semibold text-accent"
                >
                  GM
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{PREVIEW_COURIER.name}</p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="size-3" aria-hidden="true" />
                      {PREVIEW_COURIER.phone}
                    </span>
                    <span>
                      {PREVIEW_COURIER.vehicle} · {PREVIEW_COURIER.plate}
                    </span>
                  </p>
                </div>
              </div>
            </PreviewPanel>
          ) : null}

          <PreviewPanel icon={MapPinned} title={t("delivery.buyer.mapHeading")}>
            <div className="px-4 py-4">
              <ShipmentLocationMap
                ariaLabel={t("delivery.buyer.mapAriaLabel", { number: PREVIEW_SHIPMENT.number })}
                markers={markers}
              />
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                {t("delivery.preview.buyer.mapNote")}
              </p>
            </div>
          </PreviewPanel>

          <PreviewPanel icon={History} title={t("delivery.common.timeline")}>
            <div className="px-4 py-4">
              <ShipmentTimeline
                events={events}
                t={t}
                formatDate={formatDate}
                emptyLabel={t("delivery.common.noTimeline")}
              />
            </div>
          </PreviewPanel>

          <PreviewPanel icon={Package} title={t("delivery.common.shipmentDetails")}>
            <div className="space-y-2 px-4 py-4 text-xs">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-muted-foreground">
                  {t("delivery.common.packages", { count: PREVIEW_SHIPMENT.packages })}
                </span>
                <span className="font-medium">
                  {PREVIEW_SHIPMENT.items
                    .map((item) => `${item.quantity} × ${item.name}`)
                    .join(", ")}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-muted-foreground">{t("delivery.buyer.feeExpected")}</span>
                <span className="font-medium tabular-nums">
                  {formatCurrency(PREVIEW_SHIPMENT.feeCents, PREVIEW_SHIPMENT.currency)}
                </span>
              </div>
            </div>
            <DemoNote>{t("delivery.preview.seller.scope")}</DemoNote>
          </PreviewPanel>
        </div>
      </div>
    </div>
  );
}
