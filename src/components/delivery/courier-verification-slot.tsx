"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  Clock,
  ImageUp,
  LoaderCircle,
  QrCode as QrCodeIcon,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";

import { CourierCameraCapture } from "@/components/delivery/courier-camera-capture";
import {
  beatCourierHandoff,
  cancelCourierHandoffCode,
  issueCourierHandoffCode,
  postCourierVerificationDocument,
  type CourierHandoffIssued,
} from "@/components/delivery/courier-verification-client";
import { useCourierHandoffWatch } from "@/components/delivery/use-courier-handoff-watch";
import { useCaptureSurface } from "@/components/delivery/use-capture-surface";
import { decideHandoffPanelState } from "@/features/delivery/handoff-panel";
import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/ui/qr-code";
import { useI18n, useT } from "@/i18n/client";

/**
 * One verification slot, showing only what the server actually holds.
 *
 * Documents are uploaded directly on the device in hand — the file picker on a desktop, the native
 * picker or camera on a phone. The selfie is the one slot a desktop cannot honestly provide, so only
 * it offers the QR handoff (`allowHandoff`), and the mint route enforces the same rule. There is no
 * client-side progress invention — the badge, the preview and the "received" flip all come from
 * document rows, and every success ends in a `router.refresh()` so the stepper tells the truth too.
 */

export interface CourierSlotCardProps {
  slot: string;
  label: string;
  hint: string;
  cameraOnly: boolean;
  acceptsPdf: boolean;
  required: boolean;
  frozen: boolean;
  /** True only for handoff-eligible slots (the selfie), and never on the phone's own pages. */
  allowHandoff: boolean;
  /** Set only on the handoff page, where the camera-open beat belongs. */
  handoffToken?: string | null;
  document: {
    id: string;
    status: string;
    /** `null` for a PDF: there is nothing to draw, only a row that exists. */
    previewUrl: string | null;
    takenAt: string;
    byteSize: number;
  } | null;
}

const ACCEPT_IMAGES = "image/jpeg,image/png,image/webp";

export function CourierSlotCard(props: CourierSlotCardProps) {
  const { t, formatDate } = useI18n();
  const router = useRouter();
  const surface = useCaptureSurface();

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const beatSent = useRef(false);

  const received = useCallback(() => router.refresh(), [router]);

  const upload = useCallback(
    async (file: File, captureMethod: "CAMERA" | "FILE_UPLOAD") => {
      setErrorKey(null);
      setUploading(true);
      setProgress(0);

      const result = await postCourierVerificationDocument({
        slot: props.slot,
        file,
        captureMethod,
        captureSurface:
          props.handoffToken != null
            ? "MOBILE_HANDOFF"
            : surface === "direct"
              ? "MOBILE_DIRECT"
              : "DESKTOP",
        onProgress: setProgress,
      });

      setUploading(false);
      if (result.ok) {
        received();
        return;
      }

      setErrorKey(uploadErrorKey(result.status, result.reason));
    },
    [props.handoffToken, props.slot, received, surface],
  );

  const statusBadge = renderStatus(props, t);

  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {props.label}
            {props.required ? null : (
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                {t("common.optional")}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{props.hint}</p>
        </div>
        {statusBadge}
      </div>

      {props.document ? (
        <div className="mt-3 flex items-center gap-3">
          {props.document.previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- private media route, not an optimizable asset
            <img
              src={props.document.previewUrl}
              alt={props.label}
              className="h-16 w-16 shrink-0 rounded-lg border border-border object-cover"
            />
          ) : (
            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg border border-border bg-surface-muted text-muted-foreground">
              <CheckCircle2 className="size-6" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 text-xs text-muted-foreground">
            <p>
              {t("delivery.verification.receivedOn", {
                date: formatDate(props.document.takenAt),
              })}
            </p>
            <p>{formatBytes(props.document.byteSize)}</p>
          </div>
        </div>
      ) : null}

      {props.frozen ? null : (
        <div className="mt-3 space-y-3">
          {cameraOpen ? (
            <CourierCameraCapture
              facing={props.cameraOnly ? "user" : "environment"}
              onCaptured={(file) => {
                setCameraOpen(false);
                void upload(file, "CAMERA");
              }}
              onClose={() => setCameraOpen(false)}
            />
          ) : null}

          <input
            ref={fileInput}
            type="file"
            accept={props.acceptsPdf ? `${ACCEPT_IMAGES},application/pdf` : ACCEPT_IMAGES}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (file) void upload(file, "FILE_UPLOAD");
              event.target.value = "";
            }}
          />

          {surface === "direct" || props.handoffToken != null ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  // The desktop panel reads "capturing" from this beat; one open per page is enough.
                  if (props.handoffToken != null && !beatSent.current) {
                    beatSent.current = true;
                    beatCourierHandoff({ slot: props.slot, token: props.handoffToken });
                  }
                  setCameraOpen(true);
                }}
              >
                <Camera className="size-4" aria-hidden="true" />
                {t(
                  props.cameraOnly
                    ? "delivery.verification.takeLiveSelfie"
                    : "delivery.identity.takePhoto",
                )}
              </Button>
              {props.cameraOnly ? null : (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => fileInput.current?.click()}
                >
                  <ImageUp className="size-4" aria-hidden="true" />
                  {t("delivery.identity.uploadFile")}
                </Button>
              )}
            </div>
          ) : null}

          {surface === "handoff" && props.handoffToken == null ? (
            props.allowHandoff ? (
              <HandoffPanel slot={props.slot} label={props.label} />
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => fileInput.current?.click()}
              >
                <ImageUp className="size-4" aria-hidden="true" />
                {t("delivery.verification.uploadFromComputer")}
              </Button>
            )
          ) : null}

          {uploading ? (
            <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              {t("delivery.verification.uploading", { percent: String(progress) })}
            </div>
          ) : null}

          {errorKey ? (
            <p className="text-destructive text-xs" role="alert">
              {t(errorKey)}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * The desktop's side of the selfie hop: mint a code, show it until it dies or lands, retire it on
 * request. The panel state is `decideHandoffPanelState` over server observations, and the poll stops
 * itself the moment the row exists. Documents never reach this panel — only the selfie is handoff
 * eligible, and the mint route enforces the same rule server-side.
 */
function HandoffPanel({ slot, label }: { slot: string; label: string }) {
  const t = useT();
  const router = useRouter();

  const [issued, setIssued] = useState<CourierHandoffIssued | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [resumeKey, setResumeKey] = useState(0);
  const [clock, setClock] = useState(() => Date.now());

  const active = issued !== null && !cancelled;
  const watch = useCourierHandoffWatch({
    slot,
    enabled: active,
    resumeKey,
    onCaptured: () => router.refresh(),
  });

  const secondsLeft = issued
    ? Math.max(0, Math.round((new Date(issued.expiresAt).getTime() - clock) / 1000))
    : null;

  const panel = decideHandoffPanelState({
    issued: issued !== null,
    cancelled: cancelled || watch.observation?.cancelled === true,
    expired: watch.observation?.expired === true || secondsLeft === 0,
    redeemed: watch.observation?.redeemed === true,
    started: watch.observation?.started === true,
    captured: watch.observation?.captured === true,
  });

  // The clock only earns its keep while a countdown is actually on screen: the tick stops the
  // moment the panel lands on completed, expired or cancelled instead of re-rendering forever.
  const counting =
    issued !== null &&
    !cancelled &&
    (panel === "pending" || panel === "scanned" || panel === "capturing");

  useEffect(() => {
    if (!counting) return undefined;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [counting]);

  const mint = async () => {
    setIssueError(null);
    setIssuing(true);
    const result = await issueCourierHandoffCode(slot);
    setIssuing(false);
    if (result.ok) {
      setCancelled(false);
      setIssued(result);
      setResumeKey((key) => key + 1);
      return;
    }
    setIssueError(t(`delivery.verification.errors.${result.reason}`));
  };

  const retire = async () => {
    await cancelCourierHandoffCode(slot);
    setCancelled(true);
    setIssued(null);
  };

  return (
    <div className="space-y-2">
      {panel === "idle" || panel === "expired" || panel === "cancelled" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => void mint()} disabled={issuing}>
            <QrCodeIcon className="size-4" aria-hidden="true" />
            {t(
              panel === "idle"
                ? "delivery.verification.continueOnPhone"
                : "delivery.verification.newCode",
            )}
          </Button>
        </div>
      ) : null}

      {issuing ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          {t("delivery.verification.minting")}
        </p>
      ) : null}

      {issueError ? (
        <p className="text-destructive text-xs" role="alert">
          {issueError}
        </p>
      ) : null}

      {issued && panel !== "completed" ? (
        <div className="rounded-lg border border-border p-3">
          {panel === "pending" || panel === "scanned" || panel === "capturing" ? (
            <>
              <QrCode
                viewBox={issued.qr.viewBox}
                darkPath={issued.qr.darkPath}
                label={t("delivery.verification.qrAria", { label })}
                className="mx-auto block h-44 w-44"
              />
              <p className="mt-2 text-center text-xs text-muted-foreground" role="status">
                {panel === "scanned"
                  ? t("delivery.verification.phoneOpened")
                  : panel === "capturing"
                    ? t("delivery.verification.phoneCapturing")
                    : t("delivery.verification.scanWithPhone")}
              </p>
              {secondsLeft !== null ? (
                <p className="mt-1 flex items-center justify-center gap-1 text-[0.6875rem] text-muted-foreground">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {t("delivery.verification.codeExpiresIn", {
                    seconds: formatCountdown(secondsLeft),
                  })}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <CopyLink url={issued.captureUrl} />
                <button
                  type="button"
                  onClick={() => void retire()}
                  className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {t("delivery.verification.cancelCode")}
                </button>
              </div>
              {watch.phase === "slow" ? (
                <p className="mt-1 text-center text-[0.6875rem] text-muted-foreground">
                  {t("delivery.verification.checkingAgain", {
                    seconds: String(watch.retryIn),
                  })}
                </p>
              ) : null}
            </>
          ) : (
            <p
              className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
              role="status"
            >
              <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
              {panel === "expired"
                ? t("delivery.verification.codeExpired")
                : t("delivery.verification.codeCancelled")}
            </p>
          )}
        </div>
      ) : null}

      {panel === "completed" ? (
        <p className="flex items-center gap-2 text-sm text-accent" role="status">
          <CheckCircle2 className="size-4" aria-hidden="true" />
          {t("delivery.verification.receivedOnPhone")}
        </p>
      ) : null}
    </div>
  );
}

function CopyLink({ url }: { url: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard
          .writeText(url)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
      className="text-xs text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {t(copied ? "delivery.verification.linkCopied" : "delivery.verification.copyLink")}
    </button>
  );
}

function renderStatus(props: CourierSlotCardProps, t: ReturnType<typeof useT>) {
  if (props.document) {
    if (props.document.status === "APPROVED") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-[0.6875rem] font-medium text-accent">
          <CheckCircle2 className="size-3.5" aria-hidden="true" />
          {t("delivery.verification.statuses.APPROVED")}
        </span>
      );
    }
    if (props.document.status === "REJECTED" || props.document.status === "RESUBMISSION_REQUIRED") {
      return (
        <span className="text-destructive bg-destructive/10 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium">
          <XCircle className="size-3.5" aria-hidden="true" />
          {t("delivery.verification.statuses.REPLACEMENT_REQUIRED")}
        </span>
      );
    }
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
        <Clock className="size-3.5" aria-hidden="true" />
        {t("delivery.verification.statuses.PENDING_REVIEW")}
      </span>
    );
  }

  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
      <X className="size-3.5" aria-hidden="true" />
      {t("delivery.verification.statuses.MISSING")}
    </span>
  );
}

function uploadErrorKey(status: number, reason?: string): string {
  if (status === 0) return "delivery.verification.errors.offline";
  if (status === -1) return "delivery.verification.errors.offline";
  if (reason) return `delivery.verification.errors.${reason}`;
  return "delivery.verification.errors.storage";
}

function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
