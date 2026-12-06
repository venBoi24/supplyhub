"use client";

import { Camera, FileUp, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useActionState } from "react";

import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { submitSellerVerificationAction } from "@/features/vendors/onboarding-actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Step four of seller onboarding.
 *
 * The face capture uses the device camera and falls back to a file picker, because a
 * desktop without a webcam still has to be able to finish. Both paths write into the same
 * hidden input, so the server receives one kind of upload and validates it once.
 */

type SlotField = "selfie" | "nida" | "businessLicence" | "registrationCert" | "taxCertificate";

const REQUIRED_SLOTS: readonly SlotField[] = ["selfie", "nida"];
const OPTIONAL_SLOTS: readonly SlotField[] = [
  "businessLicence",
  "registrationCert",
  "taxCertificate",
];

const IMAGE_ONLY = "image/jpeg,image/png,image/webp";
const IMAGE_OR_PDF = "image/jpeg,image/png,image/webp,application/pdf";

type CameraErrorKey = "permissionDenied" | "unavailable" | "busy" | "unsupported";

function emptySlotRecord<T>(value: T): Record<SlotField, T> {
  return {
    selfie: value,
    nida: value,
    businessLicence: value,
    registrationCert: value,
    taxCertificate: value,
  };
}

export function SellerVerificationForm({ intro }: { intro: string }) {
  const t = useT();
  const [state, formAction] = useActionState(submitSellerVerificationAction, initialFormState);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputRefs = useRef<Record<SlotField, HTMLInputElement | null>>(
    emptySlotRecord<HTMLInputElement | null>(null),
  );
  const previewsRef = useRef<Record<SlotField, string | null>>(
    emptySlotRecord<string | null>(null),
  );

  const [files, setFiles] = useState<Record<SlotField, File | null>>(
    emptySlotRecord<File | null>(null),
  );
  const [previews, setPreviews] = useState<Record<SlotField, string | null>>(
    emptySlotRecord<string | null>(null),
  );
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<CameraErrorKey | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  }, []);

  // Neither the camera stream nor a local preview of somebody's face may outlive this panel.
  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      Object.values(previewsRef.current).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    },
    [],
  );

  const registerInput = useCallback((field: SlotField, node: HTMLInputElement | null) => {
    inputRefs.current[field] = node;
  }, []);

  const setCapture = useCallback((field: SlotField, file: File | null) => {
    const live = previewsRef.current[field];
    if (live) URL.revokeObjectURL(live);
    const url = file ? URL.createObjectURL(file) : null;
    previewsRef.current = { ...previewsRef.current, [field]: url };
    setPreviews(previewsRef.current);
    setFiles((previous) => ({ ...previous, [field]: file }));

    const input = inputRefs.current[field];
    if (!input) return;
    if (file) {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
    } else {
      input.value = "";
    }
  }, []);

  const handlePick = useCallback(
    (field: SlotField, file: File | null) => {
      if (field === "selfie") {
        stopCamera();
        // A photo supplied through the fallback makes any earlier camera failure stale.
        if (file) setCameraError(null);
      }
      setCapture(field, file);
    },
    [setCapture, stopCamera],
  );

  const openCamera = useCallback(async () => {
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("unsupported");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "user" } },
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
  }, []);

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
        stopCamera();
        if (!blob) {
          setCameraError("unavailable");
          return;
        }
        setCapture("selfie", new File([blob], "selfie.jpg", { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.92,
    );
  }, [setCapture, stopCamera]);

  const retakeSelfie = useCallback(() => {
    setCapture("selfie", null);
    setCameraError(null);
    void openCamera();
  }, [openCamera, setCapture]);

  const missingCount = REQUIRED_SLOTS.filter((field) => files[field] === null).length;
  const ready = missingCount === 0;

  return (
    <form action={formAction} onSubmit={stopCamera} className="grid gap-3">
      <p className="text-sm leading-6 text-muted-foreground">{intro}</p>

      <CaptureSlot
        field="selfie"
        label={t("studio.onboarding.selfieLabel")}
        hint={t("studio.onboarding.selfieHint")}
        accept={IMAGE_ONLY}
        preview={previews.selfie}
        registerInput={registerInput}
        onPick={handlePick}
        camera
        onOpenCamera={openCamera}
        onRetake={retakeSelfie}
        cameraErrorKey={cameraError}
        cameraActive={cameraOpen}
      />

      {/* Kept mounted so the stream has a preview element the moment it opens. */}
      <div className={cameraOpen ? "rounded-xl border border-border bg-surface p-4" : "hidden"}>
        <p className="text-sm font-medium">{t("studio.onboarding.livePreview")}</p>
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
          <Button type="button" size="sm" onClick={captureFrame}>
            <Camera className="size-4" aria-hidden="true" />
            {t("studio.onboarding.capture")}
          </Button>
          <Button
            type="button"
            size="sm"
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

      <CaptureSlot
        field="nida"
        label={t("studio.onboarding.nidaLabel")}
        hint={t("studio.onboarding.nidaHint")}
        accept={IMAGE_OR_PDF}
        preview={previews.nida}
        registerInput={registerInput}
        onPick={handlePick}
      />

      <div className="mt-4 rounded-xl border border-dashed border-border p-4">
        <p className="text-xs leading-5 text-muted-foreground">
          {t("studio.onboarding.optionalHeading")}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {OPTIONAL_SLOTS.map((field) => (
            <CaptureSlot
              key={field}
              field={field}
              compact
              label={t(`studio.onboarding.optional.${field}`)}
              hint={t(`studio.onboarding.optionalHints.${field}`)}
              accept={IMAGE_OR_PDF}
              preview={previews[field]}
              registerInput={registerInput}
              onPick={handlePick}
            />
          ))}
        </div>
      </div>

      <FormMessage state={state} />

      <div className="mt-2 flex flex-wrap items-center gap-3">
        <SubmitButton
          pendingLabel={t("studio.onboarding.submitting")}
          variant="accent"
          size="sm"
          className="w-auto"
          disabled={!ready}
        >
          {t("studio.onboarding.submit")}
        </SubmitButton>
        <p className="text-[0.6875rem] text-muted-foreground">{t("studio.onboarding.sizeHint")}</p>
      </div>

      {missingCount > 0 ? (
        <p className="text-[0.6875rem] text-muted-foreground" role="status">
          {t("studio.onboarding.remaining", { count: String(missingCount) })}
        </p>
      ) : null}
    </form>
  );
}

interface SlotProps {
  field: SlotField;
  label: string;
  hint: string;
  accept: string;
  preview: string | null;
  registerInput: (field: SlotField, node: HTMLInputElement | null) => void;
  onPick: (field: SlotField, file: File | null) => void;
  camera?: boolean;
  onOpenCamera?: () => void;
  onRetake?: () => void;
  cameraErrorKey?: CameraErrorKey | null;
  cameraActive?: boolean;
  compact?: boolean;
}

/**
 * One upload slot. The hidden file input is the single source of truth the browser submits,
 * so a camera frame and a scanned document take exactly the same path through validation.
 */
function CaptureSlot({
  field,
  label,
  hint,
  accept,
  preview,
  registerInput,
  onPick,
  camera = false,
  onOpenCamera,
  onRetake,
  cameraErrorKey = null,
  cameraActive = false,
  compact = false,
}: SlotProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    registerInput(field, inputRef.current);
    return () => registerInput(field, null);
  }, [field, registerInput]);

  return (
    <div className={cnSlot(compact)}>
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{hint}</p>

      <input
        ref={inputRef}
        type="file"
        name={field}
        accept={accept}
        className="sr-only"
        onChange={(event) => onPick(field, event.target.files?.[0] ?? null)}
      />

      {preview ? (
        <div className="mt-3 space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, not an optimizable asset */}
          <img
            src={preview}
            alt={label}
            className="max-h-56 w-full rounded-lg border border-border object-contain"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => (onRetake ? onRetake() : inputRef.current?.click())}
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              {t(camera ? "studio.onboarding.retake" : "studio.onboarding.chooseAgain")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                if (inputRef.current) inputRef.current.value = "";
                onPick(field, null);
              }}
            >
              <X className="size-4" aria-hidden="true" />
              {t("studio.onboarding.remove")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {camera ? (
            <Button type="button" size="sm" onClick={onOpenCamera} disabled={cameraActive}>
              <Camera className="size-4" aria-hidden="true" />
              {t(cameraActive ? "studio.onboarding.cameraOpen" : "studio.onboarding.takePhoto")}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => inputRef.current?.click()}
          >
            <FileUp className="size-4" aria-hidden="true" />
            {t(camera ? "studio.onboarding.uploadInstead" : "studio.onboarding.uploadFile")}
          </Button>
        </div>
      )}

      {camera && cameraErrorKey ? (
        <p className="text-destructive mt-2 text-xs" role="status">
          {t(`studio.onboarding.cameraErrors.${cameraErrorKey}`)}
        </p>
      ) : null}
    </div>
  );
}

function cnSlot(compact: boolean): string {
  return compact
    ? "rounded-lg border border-border bg-background p-3"
    : "rounded-xl border border-border bg-surface p-4";
}

function classifyCameraError(error: unknown): CameraErrorKey {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "permissionDenied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  if (name === "NotReadableError") return "busy";
  return "unsupported";
}
