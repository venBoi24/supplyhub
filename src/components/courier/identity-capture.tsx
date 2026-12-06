"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { Camera, ImageUp, RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { IDENTITY_DOCUMENT_MAX_BYTES } from "@/features/delivery/document-rules";
import { submitIdentityVerificationAction } from "@/features/delivery/actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

const SLOT_FIELDS = ["front", "back", "selfie"] as const;

type SlotField = (typeof SLOT_FIELDS)[number];

type CameraErrorKey = "permissionDenied" | "unavailable" | "busy" | "unsupported";

const SLOT_LABEL_KEYS: Record<SlotField, string> = {
  front: "delivery.identity.slots.NATIONAL_ID_FRONT",
  back: "delivery.identity.slots.NATIONAL_ID_BACK",
  selfie: "delivery.identity.slots.SELFIE",
};

const SLOT_HINT_KEYS: Record<SlotField, string> = {
  front: "delivery.identity.hints.NATIONAL_ID_FRONT",
  back: "delivery.identity.hints.NATIONAL_ID_BACK",
  selfie: "delivery.identity.hints.SELFIE",
};

const SLOT_ACCEPT: Record<SlotField, string> = {
  front: "image/jpeg,image/png,image/webp,application/pdf",
  back: "image/jpeg,image/png,image/webp,application/pdf",
  selfie: "image/jpeg,image/png,image/webp",
};

function emptySlotRecord<T>(value: T): Record<SlotField, T> {
  return { front: value, back: value, selfie: value };
}

interface SlotProps {
  field: SlotField;
  preview: string | null;
  registerInput: (field: SlotField, node: HTMLInputElement | null) => void;
  onPick: (field: SlotField, file: File | null) => void;
  /** Only the selfie slot may open the front-facing camera. */
  camera?: boolean;
  onOpenCamera?: () => void;
  /** Selfie retakes reopen the camera instead of the file picker. */
  onRetake?: () => void;
  cameraErrorKey?: CameraErrorKey | null;
  cameraActive?: boolean;
}

/**
 * One capture slot. The hidden file input is the single source of truth the
 * browser submits, so a camera frame and an uploaded scan take exactly the same
 * path through server validation and private storage.
 */
function CaptureSlot({
  field,
  preview,
  registerInput,
  onPick,
  camera = false,
  onOpenCamera,
  onRetake,
  cameraErrorKey = null,
  cameraActive = false,
}: SlotProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    registerInput(field, inputRef.current);
    return () => registerInput(field, null);
  }, [field, registerInput]);

  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="text-sm font-medium">{t(SLOT_LABEL_KEYS[field])}</p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{t(SLOT_HINT_KEYS[field])}</p>

      <input
        ref={inputRef}
        type="file"
        name={field}
        accept={SLOT_ACCEPT[field]}
        className="sr-only"
        onChange={(event) => onPick(field, event.target.files?.[0] ?? null)}
      />

      {preview ? (
        <div className="mt-3 space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, not an optimizable asset */}
          <img
            src={preview}
            alt={t(SLOT_LABEL_KEYS[field])}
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
              {t(camera ? "delivery.identity.retake" : "delivery.identity.chooseAgain")}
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
              {t("delivery.identity.remove")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {camera ? (
            <Button type="button" size="sm" onClick={onOpenCamera} disabled={cameraActive}>
              <Camera className="size-4" aria-hidden="true" />
              {t(cameraActive ? "delivery.identity.cameraOpen" : "delivery.identity.takePhoto")}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => inputRef.current?.click()}
          >
            <ImageUp className="size-4" aria-hidden="true" />
            {t(camera ? "delivery.identity.uploadFallback" : "delivery.identity.uploadFile")}
          </Button>
        </div>
      )}

      {camera && cameraErrorKey ? (
        <p className="text-destructive mt-2 text-xs" role="status">
          {t(`delivery.identity.cameraErrors.${cameraErrorKey}`)}
        </p>
      ) : null}
      {camera && !preview ? (
        <p className="mt-2 text-[0.6875rem] leading-5 text-muted-foreground">
          {t("delivery.identity.cameraHint")}
        </p>
      ) : null}
    </div>
  );
}

export interface IdentityCaptureProps {
  intro: string;
}

export function IdentityCapture({ intro }: IdentityCaptureProps) {
  const t = useT();
  const [state, formAction] = useActionState(submitIdentityVerificationAction, initialFormState);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputRefs = useRef<Record<SlotField, HTMLInputElement | null>>(
    emptySlotRecord<HTMLInputElement | null>(null),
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

  const previewsRef = useRef<Record<SlotField, string | null>>(
    emptySlotRecord<string | null>(null),
  );

  // Neither the device stream nor a local preview URL may outlive the panel:
  // navigating away or completing a submission has to release them immediately.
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
        // A scan supplied through the fallback makes any earlier camera failure stale.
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
        // The stream is released whether or not the frame materialised.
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

  const missingCount = SLOT_FIELDS.filter((field) => files[field] === null).length;
  const ready = missingCount === 0;

  return (
    <form action={formAction} onSubmit={stopCamera} className="grid gap-3">
      <p className="text-xs leading-5 text-muted-foreground">{intro}</p>

      {SLOT_FIELDS.map((field) => (
        <CaptureSlot
          key={field}
          field={field}
          preview={previews[field]}
          registerInput={registerInput}
          onPick={handlePick}
          camera={field === "selfie"}
          onOpenCamera={openCamera}
          onRetake={field === "selfie" ? retakeSelfie : undefined}
          cameraErrorKey={cameraError}
          cameraActive={cameraOpen}
        />
      ))}

      {/* Kept mounted so the stream has a preview element the moment it opens. */}
      <div className={cameraOpen ? "rounded-xl border border-border bg-surface p-4" : "hidden"}>
        <p className="text-sm font-medium">{t("delivery.identity.livePreview")}</p>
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
            {t("delivery.identity.capture")}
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
            {t("delivery.identity.cancel")}
          </Button>
        </div>
      </div>

      {previews.selfie && !cameraOpen ? (
        <p className="text-[0.6875rem] leading-5 text-muted-foreground">
          {t("delivery.identity.selfieReady")}
        </p>
      ) : null}

      <FormMessage state={state} />

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton
          pendingLabel={t("delivery.identity.submitting")}
          variant="accent"
          size="sm"
          className="w-auto"
          disabled={!ready}
        >
          {t("delivery.identity.submit")}
        </SubmitButton>
        <p className="text-[0.6875rem] text-muted-foreground">
          {t("delivery.identity.sizeHint", {
            megabytes: Math.round(IDENTITY_DOCUMENT_MAX_BYTES / (1024 * 1024)),
          })}
        </p>
      </div>

      {missingCount > 0 ? (
        <p className="text-[0.6875rem] text-muted-foreground" role="status">
          {t("delivery.identity.remaining", { count: missingCount })}
        </p>
      ) : null}

      <input type="hidden" name="confirmed" value="true" />
    </form>
  );
}

function classifyCameraError(error: unknown): CameraErrorKey {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "permissionDenied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  if (name === "NotReadableError") return "busy";
  return "unsupported";
}
