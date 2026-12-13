"use client";

import type { FormEvent } from "react";
import { useState } from "react";
import {
  CheckCircle2,
  CircleAlert,
  History,
  KeyRound,
  MapPin,
  MapPinned,
  Phone,
  ReceiptText,
  RotateCcw,
  Star,
  Store,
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
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import type { ShipmentStatus } from "@/generated/prisma/enums";
import { useI18n } from "@/i18n/client";

type Stage =
  | "searching"
  | "assigned"
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "at_destination"
  | "code"
  | "delivered"
  | "failed"
  | "self_pickup";

const STATUS: Record<Stage, ShipmentStatus> = {
  searching: "READY_FOR_PICKUP",
  assigned: "ASSIGNED",
  picked_up: "PICKED_UP",
  in_transit: "IN_TRANSIT",
  out_for_delivery: "OUT_FOR_DELIVERY",
  at_destination: "ARRIVED_AT_DESTINATION",
  code: "ARRIVED_AT_DESTINATION",
  delivered: "DELIVERED",
  failed: "FAILED",
  self_pickup: "READY_FOR_PICKUP",
};

const ETA_MINUTES: Partial<Record<Stage, number>> = {
  assigned: 14,
  picked_up: 11,
  in_transit: 8,
  out_for_delivery: 4,
  at_destination: 1,
  code: 1,
};

const COURIER_FIX: Partial<Record<Stage, number>> = {
  assigned: 0,
  picked_up: 1,
  in_transit: 2,
  out_for_delivery: 3,
  at_destination: 5,
  code: 5,
  delivered: 5,
  failed: 3,
};

function rank(stage: Stage): number {
  switch (stage) {
    case "searching":
      return 0;
    case "assigned":
      return 1;
    case "picked_up":
      return 3;
    case "in_transit":
      return 4;
    case "out_for_delivery":
      return 5;
    case "at_destination":
    case "code":
      return 6;
    case "delivered":
    case "failed":
      return 7;
    case "self_pickup":
      return 0;
  }
}

export function BuyerTrackingPreview() {
  const { t, formatDate, formatCurrency } = useI18n();
  const [stage, setStage] = useState<Stage>("searching");
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState(false);

  function resetPreview() {
    setStage("searching");
    setCodeInput("");
    setCodeError(false);
  }

  function nextStage() {
    setCodeError(false);
    setStage((current) => {
      if (current === "searching") return "assigned";
      if (current === "assigned") return "picked_up";
      if (current === "picked_up") return "in_transit";
      if (current === "in_transit") return "out_for_delivery";
      if (current === "out_for_delivery") return "at_destination";
      if (current === "at_destination") return "code";
      return current;
    });
  }

  function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (codeInput.length !== 6) {
      setCodeError(true);
      return;
    }
    setCodeError(false);
    setStage("delivered");
  }

  const stages = [
    { id: "searching", label: t("delivery.preview.states.searching") },
    { id: "assigned", label: t("delivery.preview.states.assigned") },
    { id: "picked_up", label: t("delivery.preview.states.pickedUp") },
    { id: "in_transit", label: t("delivery.preview.states.inTransit") },
    { id: "out_for_delivery", label: t("delivery.preview.states.outForDelivery") },
    { id: "at_destination", label: t("delivery.preview.states.atDestination") },
    { id: "code", label: t("delivery.preview.states.codeSent") },
    { id: "delivered", label: t("delivery.preview.states.delivered") },
    { id: "failed", label: t("delivery.preview.states.failed") },
    { id: "self_pickup", label: t("delivery.preview.states.selfPickup") },
  ];

  const events: TimelineEvent[] = [];
  const reached = rank(stage);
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
    if (reached >= 6) {
      events.push({
        id: "destination",
        fromStatus: "OUT_FOR_DELIVERY",
        toStatus: "ARRIVED_AT_DESTINATION",
        note: null,
        createdAt: PREVIEW_CLOCK.atDestination,
      });
    }
    if (reached >= 7) {
      events.push({
        id: "delivered",
        fromStatus: "ARRIVED_AT_DESTINATION",
        toStatus: "DELIVERED",
        note: null,
        createdAt: PREVIEW_CLOCK.delivered,
      });
    }
  }

  const fixIndex = COURIER_FIX[stage];
  const fix = fixIndex === undefined ? null : (PREVIEW_ROUTE[fixIndex] ?? PREVIEW_ROUTE[0]);
  const courierVisible = stage !== "searching" && stage !== "self_pickup";
  const handoverVisible = [
    "assigned",
    "picked_up",
    "in_transit",
    "out_for_delivery",
    "at_destination",
    "code",
    "failed",
  ].includes(stage);
  const handoverComplete = reached >= 3;
  const canAdvance = [
    "searching",
    "assigned",
    "picked_up",
    "in_transit",
    "out_for_delivery",
    "at_destination",
  ].includes(stage);
  const etaMinutes = ETA_MINUTES[stage];

  const markers = [
    ...(stage === "self_pickup"
      ? [
          {
            id: "pickup" as const,
            latitude: PREVIEW_SHIPMENT.pickup.latitude,
            longitude: PREVIEW_SHIPMENT.pickup.longitude,
          },
        ]
      : [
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
        ]),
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
          <span className="text-xs text-muted-foreground">{t("delivery.preview.buyer.scope")}</span>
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
            icon={Truck}
            title={t("delivery.buyer.detailTitle")}
            action={<ShipmentStatusBadge status={STATUS[stage]} t={t} />}
          >
            <div className="border-b border-border px-4 py-3">
              <p className="font-mono text-sm font-semibold tabular-nums">
                {stage === "self_pickup" ? PREVIEW_SHIPMENT.orderNumber : PREVIEW_SHIPMENT.number}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {PREVIEW_SHIPMENT.vendor} · {PREVIEW_SHIPMENT.orderNumber}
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

            {stage === "searching" ? (
              <div className="border-t border-border px-4 py-4">
                <Notice tone="info">
                  <span className="font-medium">{t("delivery.buyer.matchingTitle")}</span>
                  <span className="mt-0.5 block text-xs leading-5">
                    {t("delivery.buyer.matchingBody")}
                  </span>
                </Notice>
              </div>
            ) : null}

            {stage === "failed" ? (
              <div className="border-t border-border px-4 py-4">
                <Notice tone="danger">
                  <span className="font-medium">{t("delivery.preview.buyer.failedTitle")}</span>
                  <span className="mt-0.5 block text-xs leading-5">
                    {t("delivery.preview.buyer.failedBody")}
                  </span>
                </Notice>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("delivery.common.failureReason")}: {t("delivery.reasons.BUYER_UNAVAILABLE")}
                </p>
              </div>
            ) : null}

            {stage === "delivered" ? (
              <div className="border-t border-border px-4 py-4">
                <Notice tone="success">
                  <span className="font-medium">{t("delivery.preview.buyer.deliveredTitle")}</span>
                  <span className="mt-0.5 block text-xs leading-5">
                    {t("delivery.preview.buyer.deliveredBody")}
                  </span>
                </Notice>
              </div>
            ) : null}

            {etaMinutes ? (
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border px-4 py-3 text-xs">
                <span className="text-muted-foreground">{t("delivery.buyer.etaHeading")}</span>
                <span className="font-medium">
                  {t("delivery.buyer.etaValue", { minutes: etaMinutes })}
                </span>
              </div>
            ) : null}

            {handoverVisible ? (
              <div className="border-t border-border px-4 py-4">
                <p className="text-sm font-medium">{t("delivery.buyer.handoverTitle")}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("delivery.buyer.handoverBody")}
                </p>
                <ul className="mt-3 space-y-1.5 text-xs">
                  <li className="flex items-center justify-between gap-2">
                    <span>{t("delivery.buyer.handoverSeller")}</span>
                    <Badge tone={handoverComplete ? "success" : "neutral"}>
                      {handoverComplete
                        ? t("delivery.buyer.handoverConfirmed")
                        : t("delivery.buyer.handoverPending")}
                    </Badge>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>{t("delivery.buyer.handoverCourier")}</span>
                    <Badge tone={handoverComplete ? "success" : "neutral"}>
                      {handoverComplete
                        ? t("delivery.buyer.handoverConfirmed")
                        : t("delivery.buyer.handoverPending")}
                    </Badge>
                  </li>
                </ul>
              </div>
            ) : null}

            {canAdvance ? (
              <div className="border-t border-border px-4 py-3">
                <Button type="button" variant="secondary" size="sm" onClick={nextStage}>
                  {t("delivery.preview.nextState")}
                </Button>
              </div>
            ) : null}
          </PreviewPanel>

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
                      <Star className="size-3" aria-hidden="true" />
                      {PREVIEW_COURIER.rating} · {PREVIEW_COURIER.trips} {t("delivery.trips")}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Phone className="size-3" aria-hidden="true" />
                      {PREVIEW_COURIER.phone}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("delivery.vehicle")}: {PREVIEW_COURIER.vehicle} · {t("delivery.plateNumber")}
                    : {PREVIEW_COURIER.plate}
                  </p>
                </div>
              </div>
            </PreviewPanel>
          ) : null}

          {stage !== "self_pickup" ? (
            <PreviewPanel icon={ReceiptText} title={t("delivery.preview.buyer.feeTitle")}>
              <div className="px-4 py-4">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{t("delivery.buyer.feeExpected")}</span>
                  <span className="font-medium tabular-nums">
                    {formatCurrency(PREVIEW_SHIPMENT.feeCents, PREVIEW_SHIPMENT.currency)}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  {t("delivery.preview.buyer.feeNote")}
                </p>
                <p
                  className={
                    stage === "delivered"
                      ? "mt-3 text-xs leading-5 text-success"
                      : "mt-3 text-xs leading-5 text-muted-foreground"
                  }
                >
                  {stage === "delivered"
                    ? t("delivery.buyer.feeConfirmed")
                    : stage === "failed"
                      ? t("delivery.preview.buyer.feeNoCharge")
                      : t("delivery.buyer.feeUnconfirmed")}
                </p>
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "at_destination" || stage === "code" || stage === "delivered" ? (
            <PreviewPanel icon={KeyRound} title={t("delivery.preview.buyer.codeTitle")}>
              <div className="px-4 py-4">
                {stage === "delivered" ? (
                  <p className="flex items-start gap-2 text-xs leading-5 text-success">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {t("delivery.preview.buyer.codeVerified")}
                  </p>
                ) : (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {stage === "code"
                      ? t("delivery.preview.buyer.codeSent")
                      : t("delivery.preview.buyer.codePending")}
                  </p>
                )}

                {stage === "code" ? (
                  <form onSubmit={verifyCode} className="mt-3 space-y-3">
                    <Field
                      label={t("delivery.preview.buyer.codeInputLabel")}
                      htmlFor="buyer-preview-code"
                    >
                      <Input
                        id="buyer-preview-code"
                        value={codeInput}
                        onChange={(event) =>
                          setCodeInput(event.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="••••••"
                        className="font-mono tracking-[0.35em]"
                        aria-invalid={codeError || undefined}
                      />
                    </Field>
                    {codeError ? (
                      <p className="text-xs text-danger" role="alert">
                        {t("delivery.preview.buyer.invalidCode")}
                      </p>
                    ) : null}
                    <Button type="submit" disabled={codeInput.length !== 6}>
                      {t("delivery.preview.buyer.verifyCode")}
                    </Button>
                    <p className="text-[0.6875rem] leading-4 text-muted-foreground">
                      {t("delivery.preview.buyer.codeDemoHint")}
                    </p>
                  </form>
                ) : null}
              </div>
            </PreviewPanel>
          ) : null}

          {stage === "self_pickup" ? (
            <PreviewPanel icon={Store} title={t("delivery.buyer.storePickupTitle")}>
              <div className="px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{PREVIEW_SHIPMENT.vendor}</p>
                  <Badge tone="success">{t("delivery.preview.buyer.selfPickupStatus")}</Badge>
                </div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("delivery.buyer.storePickupBody")}
                </p>
                <dl className="mt-3 space-y-1.5 text-xs">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {t("delivery.preview.buyer.selfPickupWhere")}
                    </dt>
                    <dd className="text-right font-medium">
                      {PREVIEW_SHIPMENT.pickup.name} · {PREVIEW_SHIPMENT.pickup.address}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {t("delivery.preview.buyer.selfPickupHours")}
                    </dt>
                    <dd className="text-right font-medium">
                      {t("delivery.preview.buyer.selfPickupHoursValue")}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">{t("delivery.common.order")}</dt>
                    <dd className="font-mono text-[0.6875rem] font-medium tabular-nums">
                      {PREVIEW_SHIPMENT.orderNumber}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  {t("delivery.preview.buyer.selfPickupBring")}
                </p>
              </div>
            </PreviewPanel>
          ) : null}
        </div>

        <div className="space-y-4">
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

          <PreviewPanel icon={History} title={t("delivery.preview.buyer.timelineTitle")}>
            <div className="px-4 py-4">
              <ShipmentTimeline
                events={events}
                t={t}
                formatDate={formatDate}
                emptyLabel={t("delivery.common.noTimeline")}
              />
            </div>
          </PreviewPanel>

          <PreviewPanel icon={MapPin} title={t("delivery.common.shipmentDetails")}>
            <div className="space-y-2 px-4 py-4 text-xs">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-muted-foreground">{t("delivery.common.distance")}</span>
                <span className="font-medium tabular-nums">
                  {t("delivery.preview.km", { km: PREVIEW_SHIPMENT.distanceKm })}
                </span>
              </div>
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
              {stage === "failed" ? (
                <p className="flex items-start gap-2 pt-1 text-danger">
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  {t("delivery.preview.buyer.failedTitle")}
                </p>
              ) : null}
            </div>
            <DemoNote>{t("delivery.preview.buyer.scope")}</DemoNote>
          </PreviewPanel>
        </div>
      </div>
    </div>
  );
}
