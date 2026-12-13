"use client";

import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  FileUp,
  Loader2,
  RotateCcw,
  Smartphone,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/ui/qr-code";
import { VerificationStepActions } from "@/components/vendor/verification-step-actions";
import { useSelfieWatch, type SelfieWatchState } from "@/components/vendor/use-selfie-watch";
import type { ReceivedCapture } from "@/features/vendors/capture-watch";
import { createVerificationHandoffAction } from "@/features/vendors/onboarding-actions";
import {
  VERIFICATION_STEPS,
  VERIFICATION_SUMMARY_HREF,
  acceptForSlot,
  evaluateVerificationProgress,
  isUnderReview,
  selfieRouteFor,
  slotFieldForType,
  slotRequirementLabel,
  verificationStepOf,
  type SelfieRoute,
  type VerificationDocumentLike,
  type VerificationSlotField,
  type VerificationStepId,
  type VerificationVendorState,
} from "@/features/vendors/verification";
import { useI18n, useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

/**
 * One capture, on its own page.
 *
 * Step four is three of these plus a summary, and each one owns only its own slots. Nothing about a
 * document is carried in a form: the capture is uploaded the moment it is taken, through the same
 * route that validates it, and only then is the address allowed to move. That ordering is what makes
 * separate pages safe here — a phone that dies between the shutter and the next URL has already put
 * the photo in private storage, so Back and a refresh rebuild the screen from the seller's rows
 * rather than from memory that no longer exists.
 *
 * The selfie is the one slot a desktop may not fill. A webcam on a laptop proves nothing about who is
 * in front of it, so a coarse pointer (a finger) plus a secure context plus the camera API decides
 * which interface the seller gets — never a user-agent string — and everything else is handed off to
 * the seller's own phone through a single-use QR.
 *
 * The desktop then watches for the result instead of waiting to be told. The phone writes the capture
 * to the server, the server is the only copy that counts, and `useSelfieWatch` re-reads that answer on
 * a backing-off schedule until the photo appears. The camera preview is the one thing a page change
 * cannot survive — releasing the stream on unmount is the whole point of a permission prompt — so
 * leaving this page closes it, and returning opens it again.
 */

type SlotField = VerificationSlotField;
type CameraErrorKey = "permissionDenied" | "unavailable" | "busy" | "unsupported";
type SlotStatus = "idle" | "saving" | "error";

/**
 * The browser-capability store behind the selfie routing.
 *
 * `useSyncExternalStore` compares snapshots by identity, so the snapshot is a short string rather
 * than an object: three flags, one per capability the routing rule needs. `SELFIE_SERVER_SNAPSHOT`
 * is what the server and the first hydration render see, and it parses back to `null` — the same
 * "still checking your device" state the panel shows while a camera permission is being decided.
 */
const SELFIE_SERVER_SNAPSHOT = "srv";

function readSelfieEnvironment(): string {
  const coarsePointer = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const secureContext = window.isSecureContext ?? false;
  const hasUserMedia = Boolean(navigator.mediaDevices?.getUserMedia);

  return `${coarsePointer ? "c" : "f"}${secureContext ? "s" : "i"}${hasUserMedia ? "m" : "n"}`;
}

function subscribeToSelfieEnvironment(onStoreChange: () => void): () => void {
  const query = window.matchMedia?.("(pointer: coarse)");

  if (!query) return () => {};

  query.addEventListener("change", onStoreChange);

  return () => query.removeEventListener("change", onStoreChange);
}

function parseSelfieEnvironment(
  snapshot: string,
): { route: SelfieRoute; insecure: boolean } | null {
  if (snapshot === SELFIE_SERVER_SNAPSHOT) return null;

  const [coarseFlag, secureFlag, mediaFlag] = snapshot;
  const coarsePointer = coarseFlag === "c";
  const secureContext = secureFlag === "s";

  return {
    route: selfieRouteFor({
      coarsePointer,
      secureContext,
      hasUserMedia: mediaFlag === "m",
    }),
    // A finger on a screen that cannot reach the camera means the seller was sent here from a
    // desktop, or is on a LAN address over plain http. Telling them that is kinder than a button
    // that fails when pressed.
    insecure: coarsePointer && !secureContext,
  };
}

function emptySlotRecord<T>(value: T): Record<SlotField, T> {
  return {
    nidaFront: value,
    nidaBack: value,
    businessLicence: value,
    selfie: value,
  };
}

export interface VerificationCaptureStepProps {
  /** Which capture this page is. The route decides it; nothing here reads it back from state. */
  step: VerificationStepId;
  intro: string;
  /** Live `vendor_documents` rows for this shop, newest wins per slot. */
  documents: VerificationDocumentLike[];
  vendor: VerificationVendorState;
  /** Set when this device arrived here by scanning a handoff code. */
  handoffClaimed?: boolean;
}

/** `Back` from the first capture is the shop step, because that is the page the seller came from. */
function previousCaptureHref(step: VerificationStepId): string {
  const order = verificationStepOf(step)?.order ?? 0;
  return (
    VERIFICATION_STEPS.find((entry) => entry.order === order - 1)?.href ?? "/vendor/onboarding/shop"
  );
}

/** The last capture has nothing left to photograph, so its Continue goes to the summary. */
function nextCaptureHref(step: VerificationStepId): string {
  const order = verificationStepOf(step)?.order ?? 0;
  return (
    VERIFICATION_STEPS.find((entry) => entry.order === order + 1)?.href ?? VERIFICATION_SUMMARY_HREF
  );
}

export function VerificationCaptureStep({
  step,
  intro,
  documents,
  vendor,
  handoffClaimed = false,
}: VerificationCaptureStepProps) {
  const t = useT();
  const { formatDate } = useI18n();
  const router = useRouter();

  const [docs, setDocs] = useState<VerificationDocumentLike[]>(documents);
  const [status, setStatus] = useState<Record<SlotField, SlotStatus>>(
    emptySlotRecord<SlotStatus>("idle"),
  );
  const [slotErrors, setSlotErrors] = useState<Record<SlotField, string | null>>(
    emptySlotRecord<string | null>(null),
  );

  // A fresh server render (a refresh after the phone finished) replaces the local copy. Ordinary
  // client re-renders keep the array identity, so an upload in flight is never rolled back. The
  // comparison runs during render, which is how React documents state carried over from a prop: an
  // effect would paint the stale set first and then cascade a second render.
  const [syncedFrom, setSyncedFrom] = useState(documents);

  if (syncedFrom !== documents) {
    setSyncedFrom(documents);
    setDocs(documents);
  }

  const progress = useMemo(() => evaluateVerificationProgress(docs, vendor), [docs, vendor]);
  const frozen = isUnderReview(vendor);

  const panelStep =
    progress.steps.find((entry) => entry.step.id === step) ?? progress.steps[0] ?? null;
  const isSelfieStep = step === "selfie";

  // ---------------------------------------------------------------------------
  // One upload at a time
  // ---------------------------------------------------------------------------

  // A failed upload keeps the chosen file in memory so Retry can resend the very same capture
  // instead of asking a seller to find the photo again. It is never written to any browser storage.
  const [retryFiles, setRetryFiles] = useState<Record<SlotField, File | null>>(
    emptySlotRecord<File | null>(null),
  );

  const applyDocument = useCallback((field: SlotField, document: VerificationDocumentLike) => {
    setDocs((previous) => [
      ...previous.filter((entry) => slotFieldForType(entry.type) !== field),
      document,
    ]);
  }, []);

  const upload = useCallback(
    async (field: SlotField, file: File): Promise<boolean> => {
      setStatus((previous) => ({ ...previous, [field]: "saving" }));
      setSlotErrors((previous) => ({ ...previous, [field]: null }));
      setRetryFiles((previous) => ({ ...previous, [field]: file }));

      const body = new FormData();
      body.set("slot", field);
      body.set("file", file);

      try {
        const response = await fetch("/api/vendor/onboarding/verification/documents", {
          method: "POST",
          body,
          credentials: "same-origin",
        });
        const payload = (await response.json().catch(() => null)) as {
          ok?: boolean;
          reason?: string;
          document?: Record<string, unknown>;
        } | null;

        if (!response.ok || !payload?.ok || !payload.document) {
          const reason = String(payload?.reason ?? "storage");
          throw new Error(reason === "invalid" ? "invalid" : reason);
        }

        const raw = payload.document as {
          id: string;
          type: string;
          contentType: string;
          byteSize: number;
        };

        applyDocument(field, {
          id: raw.id,
          // Both come back from our own validation, so they are already inside the enum domain.
          type: raw.type as VerificationDocumentLike["type"],
          contentType: raw.contentType,
          byteSize: raw.byteSize,
          status: "PENDING",
          reviewNote: null,
          createdAt: new Date(),
        });
        setRetryFiles((previous) => ({ ...previous, [field]: null }));
        setStatus((previous) => ({ ...previous, [field]: "idle" }));
        router.refresh();
        return true;
      } catch (error) {
        const reason = error instanceof Error ? error.message : "storage";
        setStatus((previous) => ({ ...previous, [field]: "error" }));
        setSlotErrors((previous) => ({
          ...previous,
          [field]: t(
            reason === "invalid"
              ? "studio.onboarding.errors.invalid_content_type"
              : reason === "too_large"
                ? "studio.onboarding.errors.file_too_large"
                : reason === "rate_limited"
                  ? "studio.onboarding.errors.uploadRateLimited"
                  : "studio.onboarding.uploadFailed",
          ),
        }));
        return false;
      }
    },
    [applyDocument, router, t],
  );

  const removeDocument = useCallback(
    async (field: SlotField, documentId: string) => {
      setStatus((previous) => ({ ...previous, [field]: "saving" }));

      try {
        const response = await fetch(
          `/api/vendor/onboarding/verification/documents/${documentId}`,
          { method: "DELETE", credentials: "same-origin" },
        );

        if (!response.ok) throw new Error(String(response.status));

        setDocs((previous) => previous.filter((entry) => entry.id !== documentId));
        setSlotErrors((previous) => ({ ...previous, [field]: null }));
        setStatus((previous) => ({ ...previous, [field]: "idle" }));
      } catch {
        setStatus((previous) => ({ ...previous, [field]: "error" }));
        setSlotErrors((previous) => ({
          ...previous,
          [field]: t("studio.onboarding.removeFailed"),
        }));
      }
    },
    [t],
  );

  // ---------------------------------------------------------------------------
  // The camera, and which device is allowed to use it
  // ---------------------------------------------------------------------------

  // Capability is a fact about the browser, not about this component, so it is *subscribed to*
  // instead of measured in an effect. The server render and the first hydration paint share the
  // `SELFIE_SERVER_SNAPSHOT` value, which is the same "still checking" state the panel already
  // renders, so nothing mismatches; the real reading arrives with the client store. A device that
  // gains or loses a coarse pointer mid-session — a tablet with a detachable keyboard — is
  // re-read because the media query fires.
  const environment = useSyncExternalStore(
    subscribeToSelfieEnvironment,
    readSelfieEnvironment,
    () => SELFIE_SERVER_SNAPSHOT,
  );
  const selfie = useMemo(() => parseSelfieEnvironment(environment), [environment]);
  const selfieRoute = isSelfieStep ? (selfie?.route ?? null) : null;
  const insecureDevice = selfie?.insecure ?? false;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const shotUrlRef = useRef<string | null>(null);
  const inputRefs = useRef<Record<SlotField, HTMLInputElement | null>>(
    emptySlotRecord<HTMLInputElement | null>(null),
  );

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<CameraErrorKey | null>(null);
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  }, []);

  const clearShot = useCallback(() => {
    if (shotUrlRef.current) URL.revokeObjectURL(shotUrlRef.current);
    shotUrlRef.current = null;
    setShot(null);
  }, []);

  // Neither the live stream nor an unpersisted face preview may outlive this panel.
  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (shotUrlRef.current) URL.revokeObjectURL(shotUrlRef.current);
    },
    [],
  );

  const registerInput = useCallback((field: SlotField, node: HTMLInputElement | null) => {
    inputRefs.current[field] = node;
  }, []);

  const openCamera = useCallback(async () => {
    setCameraError(null);
    clearShot();

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("unsupported");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // Front-facing is what a face capture needs; `ideal` keeps a laptop that does have a
        // lens from failing outright when no such camera is listed.
        video: { facingMode: { ideal: "user" }, width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraOpen(false);
      setCameraError(classifyCameraError(error));
    }
  }, [clearShot]);

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || !streamRef.current) {
      setCameraError("unavailable");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context || canvas.width === 0) {
      setCameraError("unavailable");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        // The stream is released whether or not the frame materialises.
        stopCamera();
        if (!blob) {
          setCameraError("unavailable");
          return;
        }
        const url = URL.createObjectURL(blob);
        shotUrlRef.current = url;
        setShot({ file: new File([blob], "selfie.jpg", { type: "image/jpeg" }), url });
      },
      "image/jpeg",
      0.92,
    );
  }, [stopCamera]);

  const confirmShot = useCallback(() => {
    if (!shot) return;
    const file = shot.file;
    // The frame is only dropped once the server has it. A selfie that failed to upload cannot be
    // recovered from a gallery, so losing the local copy would mean starting the camera again.
    void upload("selfie", file).then((saved) => {
      if (saved) clearShot();
    });
  }, [clearShot, shot, upload]);

  // ---------------------------------------------------------------------------
  // Handoff link
  // ---------------------------------------------------------------------------

  const [handoff, setHandoff] = useState<{
    href: string;
    viewBox: string;
    darkPath: string;
    expiresAt: number;
  } | null>(null);
  const [handoffState, setHandoffState] = useState<"idle" | "working" | "failed">("idle");
  const [copied, setCopied] = useState(false);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!handoff) return;
    const tick = () => setRemaining(Math.max(0, handoff.expiresAt - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [handoff]);

  const requestHandoff = useCallback(async () => {
    setHandoffState("working");
    setCopied(false);
    let result: Awaited<ReturnType<typeof createVerificationHandoffAction>>;

    try {
      result = await createVerificationHandoffAction();
    } catch {
      // A request that never reached the server — an offline laptop, a dropped tunnel. The seller
      // keeps the file-picker path, which needs no link at all.
      setHandoffState("failed");
      return;
    }

    if (!result.ok) {
      setHandoffState("failed");
      return;
    }

    setHandoff({
      href: result.href,
      viewBox: result.viewBox,
      darkPath: result.darkPath,
      expiresAt: Date.parse(result.expiresAt),
    });
    setHandoffState("idle");
  }, []);

  const copyLink = useCallback(async () => {
    if (!handoff) return;
    try {
      await navigator.clipboard.writeText(handoff.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }, [handoff]);

  // ---------------------------------------------------------------------------
  // The wait, watched
  // ---------------------------------------------------------------------------

  const selfieSaved = progress.slots.some((entry) => entry.field === "selfie" && entry.document);
  const [phoneReceived, setPhoneReceived] = useState(false);

  const receivePhoneSelfie = useCallback(
    (capture: ReceivedCapture) => {
      applyDocument("selfie", {
        id: capture.id,
        // Both come from our own validation on the upload route, so they are inside the enum domain.
        type: capture.type as VerificationDocumentLike["type"],
        contentType: capture.contentType,
        byteSize: capture.byteSize,
        status: "PENDING",
        reviewNote: null,
        createdAt: new Date(capture.createdAt),
      });
      setPhoneReceived(true);

      // Then the authoritative re-read, so the preview and the step counters are the server's answer
      // rather than anything this tab guessed. The waiting panel is replaced in place by the capture
      // itself, so the seller is never moved somewhere they did not ask to go.
      router.refresh();
    },
    [applyDocument, router],
  );

  const watch = useSelfieWatch({
    enabled: selfieRoute === "handoff" && !frozen && handoff !== null && !selfieSaved,
    // A new code means a new waiting window, and the clock restarts with it.
    resumeKey: handoff?.expiresAt ?? 0,
    onCaptured: receivePhoneSelfie,
  });

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  if (!panelStep) return null;

  const canContinue = panelStep.slots.every((slot) => !slot.missing);

  return (
    <div
      className={cn(
        "mobile-fields grid gap-3 rounded-xl border border-border bg-surface p-4 sm:p-5",
        // A phone keyboard must never cover the capture control the seller is reaching for.
        "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
      )}
    >
      {handoffClaimed ? (
        <p
          className="flex items-start gap-2 rounded-lg border border-accent/25 bg-accent-soft px-3 py-2.5 text-xs leading-5 text-accent"
          role="status"
        >
          <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {t("studio.onboarding.handoff.claimed")}
        </p>
      ) : null}

      {frozen ? (
        <p className="text-xs leading-5 text-muted-foreground" role="note">
          {t("studio.onboarding.alreadySubmitted")}
        </p>
      ) : null}

      <p className="text-sm leading-6 text-muted-foreground">{intro}</p>

      {panelStep.slots.map((slot) => (
        <CaptureSlot
          key={slot.field}
          field={slot.field}
          slot={slot.slot}
          document={slot.document}
          status={status[slot.field]}
          error={slotErrors[slot.field] ?? null}
          needsAttention={slot.needsAttention}
          frozen={frozen}
          selfieRoute={slot.field === "selfie" ? selfieRoute : null}
          insecureDevice={insecureDevice}
          cameraOpen={cameraOpen}
          cameraError={cameraError}
          shotUrl={slot.field === "selfie" ? (shot?.url ?? null) : null}
          registerInput={registerInput}
          handoff={handoff}
          handoffState={handoffState}
          handoffCopied={copied}
          handoffRemaining={remaining}
          watch={watch}
          phoneReceived={slot.field === "selfie" ? phoneReceived : false}
          formatDate={formatDate}
          onPick={(file) => {
            if (!file) return;
            void upload(slot.field, file);
          }}
          onRetry={(file) => void upload(slot.field, file)}
          retryFile={retryFiles[slot.field]}
          onRemove={(documentId) => void removeDocument(slot.field, documentId)}
          onOpenCamera={() => void openCamera()}
          onCapture={captureFrame}
          onCancelCamera={() => {
            stopCamera();
            setCameraError(null);
          }}
          onConfirmShot={confirmShot}
          onRetake={() => void openCamera()}
          onDiscardShot={clearShot}
          onRequestHandoff={() => void requestHandoff()}
          onCopyLink={() => void copyLink()}
          onRefresh={() => router.refresh()}
        />
      ))}

      {/* Kept mounted so the stream has a preview element the moment it opens. */}
      {isSelfieStep ? (
        <div
          className={cameraOpen ? "rounded-lg border border-border bg-background p-3" : "hidden"}
        >
          <p className="text-xs font-medium">{t("studio.onboarding.livePreview")}</p>
          {/* Mirrored so moving left feels like a mirror; the saved frame is not mirrored. */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="mt-2 max-h-80 w-full rounded-lg bg-black object-contain"
            style={{ transform: "scaleX(-1)" }}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="md" onClick={captureFrame}>
              <Camera className="size-4" aria-hidden="true" />
              {t("studio.onboarding.capture")}
            </Button>
            <Button
              type="button"
              size="md"
              variant="secondary"
              onClick={() => {
                stopCamera();
                setCameraError(null);
              }}
            >
              <X className="size-4" aria-hidden="true" />
              {t("studio.onboarding.cancel")}
            </Button>
          </div>
        </div>
      ) : null}

      <VerificationStepActions
        backHref={previousCaptureHref(step)}
        nextHref={nextCaptureHref(step)}
        complete={canContinue}
        isLastCapture={panelStep.step.order === VERIFICATION_STEPS.length}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// One capture
// ---------------------------------------------------------------------------

interface CaptureSlotProps {
  field: SlotField;
  slot: ReturnType<typeof evaluateVerificationProgress>["slots"][number]["slot"];
  document: VerificationDocumentLike | null;
  status: SlotStatus;
  error: string | null;
  /** The file a failed upload left behind, so Retry can resend the same capture. */
  retryFile: File | null;
  needsAttention: boolean;
  frozen: boolean;
  selfieRoute: "camera" | "handoff" | null;
  insecureDevice: boolean;
  cameraOpen: boolean;
  cameraError: CameraErrorKey | null;
  shotUrl: string | null;
  registerInput: (field: SlotField, node: HTMLInputElement | null) => void;
  handoff: { href: string; viewBox: string; darkPath: string; expiresAt: number } | null;
  handoffState: "idle" | "working" | "failed";
  handoffCopied: boolean;
  handoffRemaining: number;
  /** Live state of the desktop's wait for the phone's selfie. */
  watch: SelfieWatchState;
  /** Set when the photo reached this screen on its own, without a reload. */
  phoneReceived: boolean;
  formatDate: (value: Date | string | number) => string;
  onPick: (file: File | null) => void;
  onRetry: (file: File) => void;
  onRemove: (documentId: string) => void;
  onOpenCamera: () => void;
  onCapture: () => void;
  onCancelCamera: () => void;
  onConfirmShot: () => void;
  onRetake: () => void;
  onDiscardShot: () => void;
  onRequestHandoff: () => void;
  onCopyLink: () => void;
  onRefresh: () => void;
}

function CaptureSlot(props: CaptureSlotProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { field, slot, document: stored, status, error, frozen, registerInput } = props;
  const isSelfie = field === "selfie";
  const requirementKey = slotRequirementLabel(slot);
  const busy = status === "saving";

  useEffect(() => {
    registerInput(field, inputRef.current);
    return () => registerInput(field, null);
  }, [field, registerInput]);

  return (
    <div
      className={cn(
        "rounded-lg border bg-background p-3.5",
        props.needsAttention ? "border-clay/40" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {t(slot.labelKey)}
            <span
              className={cn(
                "ms-2 rounded-full px-2 py-0.5 font-mono text-[0.5625rem] tracking-[0.1em] uppercase",
                slot.required
                  ? "bg-accent-soft text-accent"
                  : "bg-surface-muted text-muted-foreground",
              )}
            >
              {t(requirementKey)}
            </span>
          </p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{t(slot.hintKey)}</p>
        </div>

        {busy ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {t("studio.onboarding.saving")}
          </span>
        ) : stored ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[0.6875rem] text-success">
            <Check className="size-3.5" aria-hidden="true" />
            {t("studio.onboarding.saved")}
          </span>
        ) : null}
      </div>

      {/* The file input exists only for document slots; the selfie never reads the gallery. */}
      {!isSelfie && !frozen ? (
        <input
          ref={inputRef}
          type="file"
          accept={acceptForSlot(slot)}
          className="sr-only"
          onChange={(event) => props.onPick(event.target.files?.[0] ?? null)}
        />
      ) : null}

      {props.needsAttention ? (
        <p className="mt-2 flex items-start gap-2 text-xs leading-5 text-clay" role="note">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {t("studio.onboarding.captureRequestedAgain")}
        </p>
      ) : null}

      {stored ? (
        <SavedPreview
          document={stored}
          label={t(slot.labelKey)}
          formatDate={props.formatDate}
          frozen={frozen}
          busy={busy}
          onReplace={() =>
            // A face capture never comes from a gallery, so "replace" has to re-open the way it was
            // taken: the camera on a phone, a fresh code on the desktop that handed the job over.
            isSelfie
              ? props.selfieRoute === "camera"
                ? props.onOpenCamera()
                : props.onRequestHandoff()
              : inputRef.current?.click()
          }
          onRemove={() => props.onRemove(stored.id)}
        />
      ) : null}

      {isSelfie ? (
        <SelfieControls {...props} hasSaved={Boolean(stored)} />
      ) : !stored && !frozen ? (
        <div className="mt-3">
          <Button
            type="button"
            size="md"
            variant="secondary"
            className="w-full sm:w-auto"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <FileUp className="size-4" aria-hidden="true" />
            {t("studio.onboarding.uploadFile")}
          </Button>
        </div>
      ) : null}

      {error ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-xs leading-5 text-danger" role="alert">
            {error}
          </p>
          {props.retryFile ? (
            <Button
              type="button"
              size="md"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => props.onRetry(props.retryFile as File)}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              {t("studio.onboarding.retry")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SavedPreview({
  document,
  label,
  formatDate,
  frozen,
  busy,
  onReplace,
  onRemove,
}: {
  document: VerificationDocumentLike;
  label: string;
  formatDate: (value: Date | string | number) => string;
  frozen: boolean;
  busy: boolean;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const href = `/api/vendor/documents/${document.id}`;

  return (
    <div className="mt-3 space-y-2">
      {document.contentType === "application/pdf" ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="block rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs font-medium text-accent underline-offset-4 hover:underline"
        >
          {t("studio.onboarding.openDocument")}
        </a>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element -- the private document route is not optimizable by next/image */
        <img
          src={href}
          alt={label}
          loading="lazy"
          className="max-h-64 w-full rounded-lg border border-border bg-surface object-contain"
        />
      )}

      <p className="text-[0.6875rem] text-muted-foreground">
        {t("studio.onboarding.uploadedOn", { date: formatDate(document.createdAt) })} ·{" "}
        {t("studio.onboarding.fileSize", {
          size: String(Math.max(1, Math.ceil(document.byteSize / 1024))),
        })}
      </p>

      {!frozen ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="md" variant="secondary" disabled={busy} onClick={onReplace}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t("studio.onboarding.replace")}
          </Button>
          <Button type="button" size="md" variant="ghost" disabled={busy} onClick={onRemove}>
            <X className="size-4" aria-hidden="true" />
            {t("studio.onboarding.remove")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The selfie panel. A camera slot is offered only to a phone-class device; everything else is
 * told, in words, that the face photo has to be taken on a phone, and is given the code.
 */
function SelfieControls(props: CaptureSlotProps & { hasSaved: boolean }) {
  const t = useT();
  const {
    selfieRoute,
    hasSaved,
    cameraOpen,
    cameraError,
    shotUrl,
    insecureDevice,
    status,
    frozen,
  } = props;

  if (frozen) return null;

  if (!selfieRoute) {
    return (
      <p className="mt-3 text-xs text-muted-foreground">{t("studio.onboarding.checkingDevice")}</p>
    );
  }

  if (shotUrl) {
    return (
      <div className="mt-3 space-y-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local frame that never leaves the device until it is confirmed */}
        <img
          src={shotUrl}
          alt={t("studio.onboarding.slots.selfie.label")}
          className="max-h-64 w-full rounded-lg border border-border bg-surface object-contain"
        />
        <p className="text-xs leading-5 text-muted-foreground">
          {t("studio.onboarding.selfieNotVerifiedNote")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="md"
            onClick={props.onConfirmShot}
            disabled={status === "saving"}
            className="w-full sm:w-auto"
          >
            {status === "saving"
              ? t("studio.onboarding.saving")
              : t("studio.onboarding.useThisPhoto")}
          </Button>
          <Button type="button" size="md" variant="secondary" onClick={props.onRetake}>
            <Camera className="size-4" aria-hidden="true" />
            {t("studio.onboarding.retake")}
          </Button>
          <Button type="button" size="md" variant="ghost" onClick={props.onDiscardShot}>
            {t("studio.onboarding.cancel")}
          </Button>
        </div>
      </div>
    );
  }

  if (selfieRoute === "camera") {
    return (
      <div className="mt-3 space-y-2">
        {!cameraOpen ? (
          <Button type="button" size="md" className="w-full sm:w-auto" onClick={props.onOpenCamera}>
            <Camera className="size-4" aria-hidden="true" />
            {hasSaved ? t("studio.onboarding.retake") : t("studio.onboarding.takePhoto")}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground" role="status">
            {t("studio.onboarding.cameraOpen")}
          </p>
        )}

        {cameraError ? (
          <p className="text-xs leading-5 text-danger" role="alert">
            {t(`studio.onboarding.cameraErrors.${cameraError}`)}
          </p>
        ) : (
          <p className="text-[0.6875rem] leading-5 text-muted-foreground">
            {t("studio.onboarding.cameraOnlyNote")}
          </p>
        )}

        {insecureDevice ? (
          <p className="text-[0.6875rem] leading-5 text-clay">
            {t("studio.onboarding.handoff.insecureNote")}
          </p>
        ) : null}
      </div>
    );
  }

  // The desktop's wait is over once the phone's photo is on file. Saying so, in place, is the whole
  // point: a seller who walked back from the phone should find the picture on the screen they left,
  // not a code that still invites them to scan it again.
  if (hasSaved && !props.needsAttention) {
    return (
      <div className="mt-3 space-y-2 rounded-lg border border-accent/25 bg-accent-soft p-3.5">
        <p
          className="flex items-start gap-2 text-xs leading-5 font-medium text-accent"
          role="status"
        >
          <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {t(
            props.phoneReceived
              ? "studio.onboarding.handoff.justReceived"
              : "studio.onboarding.handoff.received",
          )}
        </p>
        <p className="text-[0.6875rem] leading-5 text-muted-foreground">
          {t("studio.onboarding.handoff.receivedNote")}
        </p>
        <Button
          type="button"
          size="md"
          variant="ghost"
          className="px-2 text-xs"
          onClick={props.onRequestHandoff}
        >
          <Camera className="size-3.5" aria-hidden="true" />
          {t("studio.onboarding.handoff.retakeOnPhone")}
        </Button>
      </div>
    );
  }

  return <HandoffPanel {...props} />;
}

function HandoffPanel(props: CaptureSlotProps & { hasSaved: boolean }) {
  const t = useT();
  const { handoff, handoffState, handoffCopied, handoffRemaining } = props;
  const expired = handoff !== null && handoffRemaining <= 0;

  return (
    <div className="mt-3 rounded-lg border border-dashed border-border p-3.5">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <Smartphone className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium">{t("studio.onboarding.handoff.title")}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("studio.onboarding.handoff.body")}
          </p>
        </div>
      </div>

      {props.insecureDevice ? (
        <p className="mt-3 text-[0.6875rem] leading-5 text-clay">
          {t("studio.onboarding.handoff.insecureNote")}
        </p>
      ) : null}

      {handoffState === "failed" ? (
        <p className="mt-3 text-xs leading-5 text-danger" role="alert">
          {t("studio.onboarding.handoff.failed")}
        </p>
      ) : null}

      {handoff && !expired ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,168px)_minmax(0,1fr)]">
          <div className="mx-auto w-full max-w-[168px] rounded-lg border border-border bg-white p-2">
            <QrCode
              viewBox={handoff.viewBox}
              darkPath={handoff.darkPath}
              label={t("studio.onboarding.handoff.qrAlt")}
              className="h-auto w-full"
            />
          </div>

          <div className="min-w-0 space-y-2">
            <p className="font-mono text-[0.6875rem] leading-5 break-all text-muted-foreground ltr:text-left rtl:text-right">
              {handoff.href}
            </p>
            <p className="text-[0.6875rem] text-muted-foreground" role="timer">
              {t("studio.onboarding.handoff.expiresIn", {
                time: formatCountdown(handoffRemaining),
              })}
            </p>
            <div className="flex flex-wrap gap-2">
              {typeof navigator !== "undefined" && navigator.clipboard ? (
                <Button type="button" size="md" variant="secondary" onClick={props.onCopyLink}>
                  <Copy className="size-4" aria-hidden="true" />
                  {t(
                    handoffCopied
                      ? "studio.onboarding.handoff.copied"
                      : "studio.onboarding.handoff.copy",
                  )}
                </Button>
              ) : null}
              <Button type="button" size="md" variant="ghost" onClick={props.onRequestHandoff}>
                <RotateCcw className="size-4" aria-hidden="true" />
                {t("studio.onboarding.handoff.again")}
              </Button>
            </div>
            <p className="text-[0.6875rem] leading-5 text-muted-foreground">
              {t("studio.onboarding.handoff.secureNote")}
            </p>
            <p className="text-[0.6875rem] leading-5 text-muted-foreground">
              {t("studio.onboarding.handoff.refreshHint")}
            </p>
            <WatchStatus watch={props.watch} />
            <Button
              type="button"
              size="md"
              variant="ghost"
              className="px-2 text-xs"
              onClick={props.onRefresh}
            >
              {t("studio.onboarding.handoff.refresh")}
            </Button>
          </div>
        </div>
      ) : handoff && expired ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs leading-5 text-clay" role="status">
            {t("studio.onboarding.handoff.expired")}
          </p>
          <Button type="button" size="md" onClick={props.onRequestHandoff}>
            {t("studio.onboarding.handoff.newLink")}
          </Button>
        </div>
      ) : (
        <div className="mt-4">
          <Button
            type="button"
            size="md"
            onClick={props.onRequestHandoff}
            disabled={handoffState === "working"}
            className="w-full sm:w-auto"
          >
            {t(
              handoffState === "working"
                ? "studio.onboarding.handoff.working"
                : "studio.onboarding.handoff.show",
            )}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * The one place the wait is described.
 *
 * Each phase says what this screen is doing about it — checking, waiting longer because the network
 * is thin, parked because the tab is hidden — so a seller never has to decide whether the phone
 * failed or the laptop did. None of the copy asks them to reload: the page reloads itself when there
 * is something to see, and the manual button below stays only as the fallback for a browser that
 * will not run scripts.
 */
function WatchStatus({ watch }: { watch: SelfieWatchState }) {
  const t = useT();
  const finished = watch.phase === "frozen" || watch.phase === "expired";
  const copyKey =
    watch.phase === "slow"
      ? "studio.onboarding.handoff.watchSlow"
      : watch.phase === "paused"
        ? "studio.onboarding.handoff.watchPaused"
        : watch.phase === "frozen"
          ? "studio.onboarding.handoff.watchFrozen"
          : watch.phase === "expired"
            ? "studio.onboarding.handoff.watchStopped"
            : "studio.onboarding.handoff.watchWaiting";

  return (
    <div className="space-y-1.5 rounded-lg bg-surface-muted p-2.5">
      <p
        className="flex items-start gap-2 text-[0.6875rem] leading-5 text-foreground"
        role="status"
        aria-live="polite"
      >
        {finished ? (
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-clay" aria-hidden="true" />
        ) : (
          <Loader2
            className="mt-0.5 size-3.5 shrink-0 animate-spin text-accent"
            aria-hidden="true"
          />
        )}
        <span>{t(copyKey, { seconds: String(watch.retryIn) })}</span>
      </p>

      {/* A code that opened is worth saying out loud: it rules out the one failure a seller can fix
          themselves, which is a link that never reached the phone. */}
      {watch.phoneOpened && !finished ? (
        <p className="flex items-start gap-2 text-[0.6875rem] leading-5 text-muted-foreground">
          <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
          {t("studio.onboarding.handoff.watchPhoneOpened")}
        </p>
      ) : null}
    </div>
  );
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function classifyCameraError(error: unknown): CameraErrorKey {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "permissionDenied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  if (name === "NotReadableError") return "busy";
  return "unsupported";
}
