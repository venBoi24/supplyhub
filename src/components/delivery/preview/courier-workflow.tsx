"use client";

import type { FormEvent } from "react";
import { useEffect, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  CircleAlert,
  Handshake,
  History,
  Navigation,
  Package,
  Radio,
  RotateCcw,
  ShieldCheck,
  Truck,
  Wallet,
} from "lucide-react";

import { OfferCountdown } from "@/components/delivery/offer-countdown";
import { ShipmentLocationMap } from "@/components/delivery/shipment-location-map";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { ShipmentTimeline, type TimelineEvent } from "@/components/delivery/shipment-timeline";
import {
  DemoBanner,
  DemoNote,
  DemoStat,
  PreviewBadge,
  PreviewPanel,
  StageSwitcher,
} from "@/components/delivery/preview/preview-ui";
import {
  PREVIEW_CLOCK,
  PREVIEW_EARNINGS_BASE_CENTS,
  PREVIEW_HISTORY,
  PREVIEW_OTP,
  PREVIEW_ROUTE,
  PREVIEW_SHIPMENT,
  previewDirectionsHref,
} from "@/components/delivery/preview/preview-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import type { ShipmentStatus } from "@/generated/prisma/enums";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

type Stage =
  | "offer"
  | "accepted"
  | "pickup"
  | "picked_up"
  | "transit"
  | "out"
  | "destination"
  | "fee"
  | "code"
  | "delivered"
  | "failed";
type OfferState = "open" | "accepted" | "declined" | "expired";
type Availability = "ONLINE" | "OFFLINE" | "ON_DELIVERY";
type StageKey =
  | "offer"
  | "offer_declined"
  | "offer_expired"
  | "accepted"
  | "at_pickup"
  | "handover_one"
  | "handover_both"
  | "in_transit"
  | "out_for_delivery"
  | "at_destination"
  | "fee_recorded"
  | "code_sent"
  | "delivered"
  | "failed";

const FAILURE_REASONS = [
  "BUYER_UNAVAILABLE",
  "INCORRECT_ADDRESS",
  "BUYER_REFUSED",
  "UNREACHABLE_DESTINATION",
  "PACKAGE_DAMAGED",
  "OTHER",
] as const;

const STAGE_STATUS: Record<Exclude<Stage, "offer">, ShipmentStatus> = {
  accepted: "ACCEPTED",
  pickup: "ARRIVED_AT_PICKUP",
  picked_up: "PICKED_UP",
  transit: "IN_TRANSIT",
  out: "OUT_FOR_DELIVERY",
  destination: "ARRIVED_AT_DESTINATION",
  fee: "ARRIVED_AT_DESTINATION",
  code: "ARRIVED_AT_DESTINATION",
  delivered: "DELIVERED",
  failed: "FAILED",
};

function rank(stage: Stage): number {
  if (stage === "offer") return 0;
  if (stage === "accepted") return 1;
  if (stage === "pickup") return 2;
  if (stage === "picked_up") return 3;
  if (stage === "transit") return 4;
  if (stage === "out") return 5;
  if (stage === "delivered") return 7;
  if (stage === "failed") return 7;
  return 6;
}

/**
 * The courier walkthrough. Every button edits this component's state and nothing else: there is no
 * server action, no fetch, and no session data on the page, so an inspector can try each step and
 * an unapproved courier can see what approval will unlock without changing the account.
 */
export function CourierWorkflowPreview() {
  const { t, formatDate, formatCurrency } = useI18n();
  const [stage, setStage] = useState<Stage>("offer");
  const [offerState, setOfferState] = useState<OfferState>("open");
  const [deadline, setDeadline] = useState(() => Date.now() + 20_000);
  const [availability, setAvailability] = useState<Availability>("ONLINE");
  const [sellerConfirmed, setSellerConfirmed] = useState(false);
  const [courierConfirmed, setCourierConfirmed] = useState(false);
  const [fee, setFee] = useState<{ amount: string; method: string; reference: string } | null>(
    null,
  );
  const [feeError, setFeeError] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState(false);
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [gpsOn, setGpsOn] = useState(false);
  const [fixIndex, setFixIndex] = useState(0);

  // An offer really is a twenty-second window; the preview closes it on the same clock.
  useEffect(() => {
    if (stage !== "offer" || offerState !== "open") return;
    const timer = window.setInterval(() => {
      if (Date.now() >= deadline) setOfferState("expired");
    }, 500);
    return () => window.clearInterval(timer);
  }, [stage, offerState, deadline]);

  // Simulated fixes only move a marker; nothing is posted anywhere.
  useEffect(() => {
    if (!gpsOn) return;
    const timer = window.setInterval(
      () => setFixIndex((index) => (index + 1) % PREVIEW_ROUTE.length),
      3000,
    );
    return () => window.clearInterval(timer);
  }, [gpsOn]);

  function freshOffer() {
    setOfferState("open");
    setDeadline(Date.now() + 20_000);
    setStage("offer");
  }

  function resetPreview() {
    setStage("offer");
    setOfferState("open");
    setDeadline(Date.now() + 20_000);
    setAvailability("ONLINE");
    setSellerConfirmed(false);
    setCourierConfirmed(false);
    setFee(null);
    setFeeError(false);
    setCodeInput("");
    setCodeError(false);
    setFailureReason(null);
    setReporting(false);
    setGpsOn(false);
    setFixIndex(0);
  }

  function jump(key: StageKey) {
    setReporting(false);
    setCodeError(false);
    setCodeInput("");
    setFeeError(false);
    setSellerConfirmed(false);
    setCourierConfirmed(false);
    setFailureReason(null);
    setOfferState("accepted");
    setStage("accepted");

    switch (key) {
      case "offer":
        resetPreview();
        return;
      case "offer_declined":
        setStage("offer");
        setOfferState("declined");
        setDeadline(Date.now() + 20_000);
        return;
      case "offer_expired":
        setStage("offer");
        setOfferState("expired");
        setDeadline(Date.now() - 1000);
        return;
      case "accepted":
        setAvailability("ON_DELIVERY");
        return;
      case "at_pickup":
        setAvailability("ON_DELIVERY");
        setStage("pickup");
        return;
      case "handover_one":
        setAvailability("ON_DELIVERY");
        setSellerConfirmed(true);
        setStage("pickup");
        return;
      case "handover_both":
        setAvailability("ON_DELIVERY");
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setStage("picked_up");
        return;
      case "in_transit":
        setAvailability("ON_DELIVERY");
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setStage("transit");
        return;
      case "out_for_delivery":
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setStage("out");
        return;
      case "at_destination":
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setStage("destination");
        return;
      case "fee_recorded":
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setFee({
          amount: String(PREVIEW_SHIPMENT.feeCents),
          method: "CASH",
          reference: "",
        });
        setStage("fee");
        return;
      case "code_sent":
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setFee({
          amount: String(PREVIEW_SHIPMENT.feeCents),
          method: "CASH",
          reference: "",
        });
        setStage("code");
        return;
      case "delivered":
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setFee({
          amount: String(PREVIEW_SHIPMENT.feeCents),
          method: "CASH",
          reference: "",
        });
        setStage("delivered");
        return;
      case "failed":
        setSellerConfirmed(true);
        setCourierConfirmed(true);
        setFailureReason("BUYER_UNAVAILABLE");
        setStage("failed");
        return;
    }
  }

  const currentKey: StageKey =
    stage === "offer"
      ? offerState === "declined"
        ? "offer_declined"
        : offerState === "expired"
          ? "offer_expired"
          : "offer"
      : stage === "pickup"
        ? sellerConfirmed
          ? "handover_one"
          : "at_pickup"
        : stage === "picked_up"
          ? "handover_both"
          : stage === "transit"
            ? "in_transit"
            : stage === "out"
              ? "out_for_delivery"
              : stage === "destination"
                ? "at_destination"
                : stage === "fee"
                  ? "fee_recorded"
                  : stage === "code"
                    ? "code_sent"
                    : stage;

  const stages = [
    { id: "offer", label: t("delivery.preview.states.offer") },
    { id: "offer_declined", label: t("delivery.preview.states.offerDeclined") },
    { id: "offer_expired", label: t("delivery.preview.states.offerExpired") },
    { id: "accepted", label: t("delivery.preview.states.accepted") },
    { id: "at_pickup", label: t("delivery.preview.states.atPickup") },
    { id: "handover_one", label: t("delivery.preview.states.handoverOneSided") },
    { id: "handover_both", label: t("delivery.preview.states.handoverBoth") },
    { id: "in_transit", label: t("delivery.preview.states.inTransit") },
    { id: "out_for_delivery", label: t("delivery.preview.states.outForDelivery") },
    { id: "at_destination", label: t("delivery.preview.states.atDestination") },
    { id: "fee_recorded", label: t("delivery.preview.states.feeRecorded") },
    { id: "code_sent", label: t("delivery.preview.states.codeSent") },
    { id: "delivered", label: t("delivery.preview.states.delivered") },
    { id: "failed", label: t("delivery.preview.states.failed") },
  ];

  const events: TimelineEvent[] = [];
  const reached = rank(stage);
  if (reached >= 1) {
    events.push({
      id: "accepted",
      fromStatus: "ASSIGNED",
      toStatus: "ACCEPTED",
      note: null,
      createdAt: PREVIEW_CLOCK.accepted,
    });
  }
  if (reached >= 2) {
    events.push({
      id: "pickup",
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
      fromStatus: reached >= 6 ? "ARRIVED_AT_DESTINATION" : "PICKED_UP",
      toStatus: "FAILED",
      note: failureReason ? t(`delivery.reasons.${failureReason}`) : null,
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

  function acceptOffer() {
    setOfferState("accepted");
    setStage("accepted");
    setAvailability("ON_DELIVERY");
  }

  function confirmReceipt() {
    setCourierConfirmed(true);
    if (sellerConfirmed) setStage("picked_up");
  }

  function simulateSeller() {
    setSellerConfirmed(true);
    if (courierConfirmed) setStage("picked_up");
  }

  function recordFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = String(data.get("amount") ?? "").trim();
    const parsed = Number(amount);
    if (!amount || !Number.isFinite(parsed) || parsed <= 0) {
      setFeeError(true);
      return;
    }
    setFee({
      amount,
      method: String(data.get("method") ?? "CASH"),
      reference: String(data.get("reference") ?? "").trim(),
    });
    setFeeError(false);
    setStage("fee");
  }

  function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (codeInput.trim() === PREVIEW_OTP) {
      setCodeError(false);
      setStage("delivered");
      return;
    }
    setCodeError(true);
  }

  function reportFailure(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setFailureReason(String(data.get("reason") ?? "OTHER"));
    setStage("failed");
    setReporting(false);
  }

  const feeCents = fee ? Math.round(Number(fee.amount)) : PREVIEW_SHIPMENT.feeCents;
  const earningsCents =
    PREVIEW_EARNINGS_BASE_CENTS + (stage === "delivered" ? PREVIEW_SHIPMENT.feeCents : 0);
  const courierMarkerOn = gpsOn;
  const fix = PREVIEW_ROUTE[fixIndex] ?? PREVIEW_ROUTE[0];

  const mapMarkers = [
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
    ...(courierMarkerOn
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
            {t("delivery.preview.courier.scope")}
          </span>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={resetPreview}>
          <RotateCcw className="size-4" aria-hidden="true" />
          {t("delivery.preview.reset")}
        </Button>
      </div>

      <DemoBanner />
      <StageSwitcher stages={stages} value={currentKey} onChange={(id) => jump(id as StageKey)} />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {stage === "offer" ? (
            <PreviewPanel icon={Package} title={t("delivery.preview.courier.offerTitle")}>
              <div className="px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold tracking-[-0.01em] tabular-nums">
                      {PREVIEW_SHIPMENT.number}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {PREVIEW_SHIPMENT.vendor} · {PREVIEW_SHIPMENT.orderNumber}
                    </p>
                    <p className="mt-1 text-sm">
                      {PREVIEW_SHIPMENT.pickup.city} → {PREVIEW_SHIPMENT.dropoff.city} ·{" "}
                      {t("delivery.preview.km", { km: PREVIEW_SHIPMENT.distanceKm })}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                      {formatCurrency(PREVIEW_SHIPMENT.feeCents, PREVIEW_SHIPMENT.currency)} ·{" "}
                      {t("delivery.common.packages", { count: PREVIEW_SHIPMENT.packages })}
                    </p>
                  </div>
                  {offerState === "open" ? (
                    <OfferCountdown expiresAt={new Date(deadline).toISOString()} />
                  ) : null}
                </div>

                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  {t("delivery.preview.courier.offerHint")}
                </p>

                {availability === "OFFLINE" ? (
                  <Notice tone="warning" className="mt-3">
                    <span className="font-medium">
                      {t("delivery.preview.courier.offlineTitle")}
                    </span>
                    <span className="mt-0.5 block text-xs leading-5">
                      {t("delivery.preview.courier.offlineBody")}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-2"
                      onClick={() => setAvailability("ONLINE")}
                    >
                      {t("delivery.preview.courier.goOnline")}
                    </Button>
                  </Notice>
                ) : offerState === "declined" ? (
                  <Notice tone="info" className="mt-3">
                    <span className="font-medium">
                      {t("delivery.preview.courier.declinedTitle")}
                    </span>
                    <span className="mt-0.5 block text-xs leading-5">
                      {t("delivery.preview.courier.declinedBody")}
                    </span>
                  </Notice>
                ) : offerState === "expired" ? (
                  <Notice tone="warning" className="mt-3">
                    <span className="font-medium">
                      {t("delivery.preview.courier.expiredTitle")}
                    </span>
                    <span className="mt-0.5 block text-xs leading-5">
                      {t("delivery.preview.courier.expiredBody")}
                    </span>
                  </Notice>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                  {offerState === "open" && availability !== "OFFLINE" ? (
                    <>
                      <Button type="button" onClick={acceptOffer}>
                        {t("delivery.courier.accept")}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setOfferState("declined")}
                      >
                        {t("delivery.courier.decline")}
                      </Button>
                    </>
                  ) : offerState === "open" ? null : (
                    <Button type="button" onClick={freshOffer}>
                      {t("delivery.preview.courier.newOffer")}
                    </Button>
                  )}
                </div>
              </div>
            </PreviewPanel>
          ) : (
            <PreviewPanel
              icon={Truck}
              title={t("delivery.preview.courier.workspaceTitle")}
              action={<ShipmentStatusBadge status={STAGE_STATUS[stage]} t={t} />}
            >
              <div className="border-b border-border px-4 py-3">
                <p className="font-mono text-sm font-semibold tabular-nums">
                  {PREVIEW_SHIPMENT.number}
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
                  <a
                    href={previewDirectionsHref(PREVIEW_SHIPMENT.pickup)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent underline-offset-4 hover:underline"
                  >
                    <Navigation className="size-3" aria-hidden="true" />
                    {t("delivery.preview.courier.directions")}
                  </a>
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
                  <a
                    href={previewDirectionsHref(PREVIEW_SHIPMENT.dropoff)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent underline-offset-4 hover:underline"
                  >
                    <Navigation className="size-3" aria-hidden="true" />
                    {t("delivery.preview.courier.directions")}
                  </a>
                </div>
              </div>

              {stage === "accepted" ? (
                <div className="flex flex-wrap gap-2 border-t border-border px-4 py-4">
                  <Button type="button" onClick={() => setStage("pickup")}>
                    {t("delivery.courier.actionArrived")}
                  </Button>
                  {renderReportButton()}
                </div>
              ) : null}

              {stage === "pickup" ? (
                <div className="border-t border-border px-4 py-4">
                  <div className="flex items-center gap-2">
                    <Handshake className="size-4 text-muted-foreground" aria-hidden="true" />
                    <p className="text-sm font-medium">{t("delivery.courier.handoverTitle")}</p>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.handoverHint")}
                  </p>
                  <ul className="mt-3 space-y-1.5 text-xs">
                    <li className="flex items-center justify-between gap-2">
                      <span>{t("delivery.courier.handoverSeller")}</span>
                      <Badge tone={sellerConfirmed ? "success" : "neutral"}>
                        {sellerConfirmed
                          ? t("delivery.courier.handoverConfirmed")
                          : t("delivery.courier.handoverPending")}
                      </Badge>
                    </li>
                    <li className="flex items-center justify-between gap-2">
                      <span>{t("delivery.courier.handoverCourier")}</span>
                      <Badge tone={courierConfirmed ? "success" : "neutral"}>
                        {courierConfirmed
                          ? t("delivery.courier.handoverConfirmed")
                          : t("delivery.courier.handoverPending")}
                      </Badge>
                    </li>
                  </ul>
                  {courierConfirmed && !sellerConfirmed ? (
                    <Notice tone="info" className="mt-3 text-xs">
                      {t("delivery.preview.courier.waitingSeller")}
                    </Notice>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!sellerConfirmed ? (
                      <Button type="button" variant="secondary" onClick={simulateSeller}>
                        {t("delivery.preview.courier.simulateSeller")}
                      </Button>
                    ) : null}
                    {!courierConfirmed ? (
                      <Button type="button" onClick={confirmReceipt}>
                        {t("delivery.courier.actionReceived")}
                      </Button>
                    ) : null}
                  </div>
                  <div className="mt-3">{renderReportButton()}</div>
                </div>
              ) : null}

              {stage === "picked_up" ? (
                <div className="border-t border-border px-4 py-4">
                  <p className="flex items-start gap-2 text-xs leading-5 text-success">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {t("delivery.preview.courier.bothConfirmed")}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" onClick={() => setStage("transit")}>
                      {t("delivery.pickUpAndStart")}
                    </Button>
                    {renderReportButton()}
                  </div>
                </div>
              ) : null}

              {stage === "transit" ? (
                <div className="flex flex-wrap gap-2 border-t border-border px-4 py-4">
                  <Button type="button" onClick={() => setStage("out")}>
                    {t("delivery.courier.actionOutForDelivery")}
                  </Button>
                  {renderReportButton()}
                </div>
              ) : null}

              {stage === "out" ? (
                <div className="flex flex-wrap gap-2 border-t border-border px-4 py-4">
                  <Button type="button" onClick={() => setStage("destination")}>
                    {t("delivery.courier.actionArrivedDestination")}
                  </Button>
                  {renderReportButton()}
                </div>
              ) : null}

              {stage === "destination" ? (
                <form onSubmit={recordFee} className="space-y-3 border-t border-border px-4 py-4">
                  <div className="flex items-center gap-2">
                    <Banknote className="size-4 text-muted-foreground" aria-hidden="true" />
                    <p className="text-sm font-medium">{t("delivery.courier.feeHeading")}</p>
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.completionHint")}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={t("delivery.preview.courier.feeAmount")}
                      htmlFor="preview-fee-amount"
                      hint={PREVIEW_SHIPMENT.currency}
                    >
                      <Input
                        id="preview-fee-amount"
                        name="amount"
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        defaultValue={String(PREVIEW_SHIPMENT.feeCents)}
                        aria-invalid={feeError || undefined}
                      />
                    </Field>
                    <Field
                      label={t("delivery.preview.courier.feeMethod")}
                      htmlFor="preview-fee-method"
                    >
                      <Select id="preview-fee-method" name="method" defaultValue="CASH">
                        {(["CASH", "MOBILE_MONEY", "OTHER"] as const).map((method) => (
                          <option key={method} value={method}>
                            {t(`delivery.fee.methods.${method}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <Field
                    label={t("delivery.preview.courier.feeReference")}
                    htmlFor="preview-fee-reference"
                  >
                    <Input id="preview-fee-reference" name="reference" maxLength={120} />
                  </Field>
                  {feeError ? (
                    <p className="text-xs text-danger" role="alert">
                      {t("delivery.preview.courier.feeInvalid")}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="submit">{t("delivery.preview.courier.recordFee")}</Button>
                    {renderReportButton()}
                  </div>
                </form>
              ) : null}

              {stage === "fee" ? (
                <div className="border-t border-border px-4 py-4">
                  <p className="flex items-start gap-2 text-xs leading-5 text-success">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {t("delivery.courier.feeConfirmedLine")} ·{" "}
                    <span className="font-medium tabular-nums">
                      {formatCurrency(feeCents, PREVIEW_SHIPMENT.currency)}
                    </span>
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.preview.courier.feeNoMoney")}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" onClick={() => setStage("code")}>
                      {t("delivery.courier.requestCode")}
                    </Button>
                    {renderReportButton()}
                  </div>
                </div>
              ) : null}

              {stage === "code" ? (
                <form onSubmit={verifyCode} className="space-y-3 border-t border-border px-4 py-4">
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t("delivery.preview.courier.codeSentNote")}
                  </p>
                  <div className="rounded-lg border border-dashed border-clay/60 bg-clay-soft/50 p-3">
                    <p className="font-mono text-[0.625rem] font-medium tracking-[0.08em] text-clay uppercase">
                      {t("delivery.preview.courier.demoCodeLabel")}
                    </p>
                    <p className="mt-1 font-mono text-2xl font-semibold tracking-[0.35em] text-clay">
                      {PREVIEW_OTP}
                    </p>
                    <p className="mt-1 text-[0.6875rem] leading-4 text-clay/90">
                      {t("delivery.preview.courier.demoCodeHint")}
                    </p>
                  </div>
                  <Field label={t("delivery.preview.courier.codeInputLabel")} htmlFor="preview-otp">
                    <Input
                      id="preview-otp"
                      name="code"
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
                      {t("delivery.preview.courier.invalidCode")}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="submit" disabled={codeInput.length !== 6}>
                      {t("delivery.preview.courier.verifyCode")}
                    </Button>
                    {renderReportButton()}
                  </div>
                </form>
              ) : null}

              {stage === "delivered" ? (
                <div className="border-t border-border px-4 py-4">
                  <Notice tone="success">
                    <span className="font-medium">
                      {t("delivery.preview.courier.deliveredTitle")}
                    </span>
                    <span className="mt-0.5 block text-xs leading-5">
                      {t("delivery.preview.courier.deliveredBody")}
                    </span>
                  </Notice>
                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-muted-foreground">
                        {t("delivery.preview.courier.collected")}
                      </dt>
                      <dd className="font-medium tabular-nums">
                        {formatCurrency(feeCents, PREVIEW_SHIPMENT.currency)} ·{" "}
                        {fee ? t(`delivery.fee.methods.${fee.method}`) : "—"}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-muted-foreground">{t("delivery.common.deliveryCode")}</dt>
                      <dd className="font-medium text-success">
                        {t("delivery.admin.detailProofVerified")}
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : null}

              {stage === "failed" ? (
                <div className="border-t border-border px-4 py-4">
                  <Notice tone="danger">
                    <span className="font-medium">{t("delivery.preview.courier.failedTitle")}</span>
                    <span className="mt-0.5 block text-xs leading-5">
                      {t("delivery.preview.courier.failedBody")}
                    </span>
                  </Notice>
                  {failureReason ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("delivery.common.failureReason")}: {t(`delivery.reasons.${failureReason}`)}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {reporting && stage !== "failed" ? (
                <form
                  onSubmit={reportFailure}
                  className="space-y-3 border-t border-border bg-danger/5 px-4 py-4"
                >
                  <div className="flex items-center gap-2">
                    <CircleAlert className="size-4 text-danger" aria-hidden="true" />
                    <p className="text-sm font-medium">{t("delivery.courier.disputeTitle")}</p>
                  </div>
                  <Field
                    label={t("delivery.preview.courier.failureReason")}
                    htmlFor="preview-fail-reason"
                  >
                    <Select id="preview-fail-reason" name="reason" defaultValue="BUYER_UNAVAILABLE">
                      {FAILURE_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {t(`delivery.reasons.${reason}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label={t("delivery.preview.courier.failureNote")}
                    htmlFor="preview-fail-note"
                  >
                    <Input id="preview-fail-note" name="note" maxLength={300} />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="secondary">
                      {t("delivery.preview.courier.submitFailure")}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setReporting(false)}>
                      {t("delivery.preview.courier.cancelReport")}
                    </Button>
                  </div>
                </form>
              ) : null}
            </PreviewPanel>
          )}

          {stage !== "offer" ? (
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
          ) : null}
        </div>

        <div className="space-y-4">
          <PreviewPanel icon={ShieldCheck} title={t("delivery.preview.courier.availabilityTitle")}>
            <div className="px-4 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge
                  tone={
                    availability === "ONLINE"
                      ? "success"
                      : availability === "ON_DELIVERY"
                        ? "accent"
                        : "neutral"
                  }
                >
                  {t(`delivery.statuses.availability.${availability}`)}
                </Badge>
                <div
                  className="flex gap-1.5"
                  role="group"
                  aria-label={t("delivery.common.availability")}
                >
                  {(["ONLINE", "OFFLINE"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={availability === value}
                      onClick={() => setAvailability(value)}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        availability === value
                          ? "border-border-strong bg-surface-muted text-foreground"
                          : "border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(`delivery.statuses.availability.${value}`)}
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                {t("delivery.preview.courier.availabilityHint")}
              </p>
            </div>
          </PreviewPanel>

          <PreviewPanel icon={Wallet} title={t("delivery.preview.courier.statsTitle")}>
            <div className="grid grid-cols-2 gap-2 px-4 py-4">
              <DemoStat
                label={t("delivery.courier.statsAvailable")}
                value={stage === "offer" && offerState === "open" ? "1" : "0"}
              />
              <DemoStat
                label={t("delivery.courier.statsAssigned")}
                value={
                  stage === "accepted" || stage === "pickup" || stage === "picked_up" ? "1" : "0"
                }
              />
              <DemoStat
                label={t("delivery.courier.statsInProgress")}
                value={
                  stage === "transit" ||
                  stage === "out" ||
                  stage === "destination" ||
                  stage === "fee" ||
                  stage === "code"
                    ? "1"
                    : "0"
                }
              />
              <DemoStat
                label={t("delivery.courier.statsCompleted")}
                value={stage === "delivered" ? "13" : "12"}
              />
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-border px-4 py-3">
              <p className="text-xs text-muted-foreground">{t("delivery.earningsToday")}</p>
              <p className="font-display text-lg font-semibold tabular-nums">
                {formatCurrency(earningsCents, PREVIEW_SHIPMENT.currency)}
              </p>
            </div>
            <DemoNote>{t("delivery.preview.courier.statsNote")}</DemoNote>
          </PreviewPanel>

          <PreviewPanel icon={Radio} title={t("delivery.preview.courier.gpsTitle")}>
            <div className="px-4 py-3">
              <Button
                type="button"
                variant={gpsOn ? "secondary" : "accent"}
                size="sm"
                aria-pressed={gpsOn}
                onClick={() => {
                  setGpsOn((on) => !on);
                  setFixIndex(0);
                }}
              >
                {t("delivery.preview.courier.gpsToggle")}
              </Button>
              <p className="mt-2 text-xs leading-5 text-muted-foreground" role="status">
                {gpsOn ? t("delivery.preview.courier.gpsOn") : t("delivery.preview.courier.gpsOff")}
              </p>
              {gpsOn ? (
                <p className="mt-1 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                  {t("delivery.preview.courier.gpsFix", { meters: fix.accuracy })} ·{" "}
                  {fix.latitude.toFixed(4)}, {fix.longitude.toFixed(4)}
                </p>
              ) : null}
            </div>
            <div className="px-4 pb-4">
              <ShipmentLocationMap
                ariaLabel={t("delivery.preview.courier.mapAriaLabel")}
                markers={mapMarkers}
              />
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                {t("delivery.preview.courier.mapNote")}
              </p>
            </div>
          </PreviewPanel>

          <PreviewPanel icon={History} title={t("delivery.preview.courier.historyTitle")}>
            <ul className="divide-y divide-border">
              {stage === "delivered" ? (
                <li className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-mono text-xs font-medium tabular-nums">
                      {PREVIEW_SHIPMENT.number}
                    </p>
                    <p className="text-xs font-medium tabular-nums">
                      {formatCurrency(feeCents, PREVIEW_SHIPMENT.currency)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Njiro → Njiro Road · {t("delivery.statuses.shipment.DELIVERED")}
                  </p>
                </li>
              ) : null}
              {PREVIEW_HISTORY.map((row) => (
                <li key={row.number} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-mono text-xs font-medium tabular-nums">{row.number}</p>
                    <p className="text-xs font-medium tabular-nums">
                      {formatCurrency(row.feeCents, PREVIEW_SHIPMENT.currency)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {row.route} · {formatDate(row.date)}
                  </p>
                </li>
              ))}
            </ul>
          </PreviewPanel>
        </div>
      </div>
    </div>
  );

  function renderReportButton() {
    if (reporting || stage === "failed" || stage === "delivered") return null;
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-clay hover:text-clay"
        onClick={() => setReporting(true)}
      >
        <CircleAlert className="size-4" aria-hidden="true" />
        {t("delivery.courier.reportFailure")}
      </Button>
    );
  }
}
