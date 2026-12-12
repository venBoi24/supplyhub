"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

type CameraErrorKey = "permissionDenied" | "unavailable" | "busy" | "unsupported";

/**
 * A live in-app camera for one capture.
 *
 * The frame is drawn from a stream the browser grants right now, which is the only provenance a
 * selfie can carry: a gallery file dressed as a camera shot is exactly what the server rejects, so
 * this component exists to make the honest path the easy one. The stream is released on every exit
 * path — capture, cancel, unmount — never left running behind the sheet.
 */
export function CourierCameraCapture({
  facing,
  onCaptured,
  onClose,
}: {
  facing: "user" | "environment";
  onCaptured: (file: File) => void;
  onClose: () => void;
}) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<CameraErrorKey | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    let cancelled = false;

    const open = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("unsupported");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        setReady(true);
      } catch (captureError) {
        if (cancelled) return;
        const key = classifyCameraError(captureError);
        setError(key);
      }
    };

    void open();
    return () => {
      cancelled = true;
      stop();
    };
  }, [facing, stop]);

  const shoot = useCallback(() => {
    const video = videoRef.current;
    if (!video || !streamRef.current || video.videoWidth === 0) {
      setError("unavailable");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("unavailable");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        stop();
        if (!blob) {
          setError("unavailable");
          return;
        }
        onCaptured(
          new File([blob], `${facing === "user" ? "selfie" : "capture"}.jpg`, {
            type: "image/jpeg",
          }),
        );
      },
      "image/jpeg",
      0.92,
    );
  }, [facing, onCaptured, stop]);

  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="text-sm font-medium">{t("delivery.verification.camera.livePreview")}</p>

      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="mt-2 max-h-80 w-full rounded-lg bg-black object-contain"
        style={facing === "user" ? { transform: "scaleX(-1)" } : undefined}
      />

      {error ? (
        <p className="text-destructive mt-2 text-xs" role="status">
          {t(`delivery.identity.cameraErrors.${error}`)}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={shoot} disabled={!ready}>
          <Camera className="size-4" aria-hidden="true" />
          {t("delivery.verification.camera.capture")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            stop();
            onClose();
          }}
        >
          <X className="size-4" aria-hidden="true" />
          {t("delivery.identity.cancel")}
        </Button>
      </div>
    </div>
  );
}

function classifyCameraError(error: unknown): CameraErrorKey {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "permissionDenied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  if (name === "NotReadableError") return "busy";
  return "unsupported";
}
