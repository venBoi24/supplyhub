"use client";

import { Camera, RotateCw, Upload, X } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";

export function DocumentCapture({
  label,
  fieldName,
  inputRef,
}: {
  label: string;
  fieldName: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [mode, setMode] = useState<"idle" | "camera" | "preview">("idle");
  const [preview, setPreview] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function startCamera() {
    setError(null);
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter((d) => d.kind === "videoinput");
      setCameras(videoDevices);
      const constraints: MediaStreamConstraints = {
        video:
          videoDevices.length > 0
            ? { deviceId: { exact: videoDevices[cameraIndex]?.deviceId } }
            : { facingMode: "environment" },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setMode("camera");
    } catch (e) {
      setError("Camera access denied or unavailable. Use file upload instead.");
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setMode("idle");
  }

  function capture() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(video, -canvas.width / 2, -canvas.height / 2);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `${fieldName}.jpg`, { type: "image/jpeg" });
        const dt = new DataTransfer();
        dt.items.add(file);
        if (inputRef.current) inputRef.current.files = dt.files;
        const url = URL.createObjectURL(blob);
        setPreview(url);
        stopCamera();
        setMode("preview");
      },
      "image/jpeg",
      0.92,
    );
  }

  function retake() {
    setPreview(null);
    setRotation(0);
    setBrightness(100);
    setContrast(100);
    startCamera();
  }

  async function switchCamera() {
    if (cameras.length < 2) return;
    const next = (cameraIndex + 1) % cameras.length;
    setCameraIndex(next);
    stopCamera();
    // restart with new index
    setTimeout(() => startCamera(), 100);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const dt = new DataTransfer();
    dt.items.add(file);
    if (inputRef.current) inputRef.current.files = dt.files;
    const url = URL.createObjectURL(file);
    setPreview(url);
    setMode("preview");
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <p className="text-sm font-medium">{label}</p>

      {error ? <p className="text-destructive text-xs">{error}</p> : null}

      {mode === "idle" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={startCamera}>
            <Camera className="size-4" /> Take photo
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm">
            <Upload className="size-4" /> Upload file
            <input type="file" accept="image/*,.pdf" className="hidden" onChange={handleFile} />
          </label>
        </div>
      ) : null}

      {mode === "camera" ? (
        <div className="space-y-3">
          <video ref={videoRef} autoPlay playsInline className="w-full rounded-lg bg-black" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={capture}>
              Capture
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={stopCamera}>
              Cancel
            </Button>
            {cameras.length > 1 ? (
              <Button type="button" size="sm" variant="ghost" onClick={switchCamera}>
                Switch camera
              </Button>
            ) : null}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs">
              Rotation
              <input
                type="range"
                min={-180}
                max={180}
                value={rotation}
                onChange={(e) => setRotation(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="text-xs">
              Brightness
              <input
                type="range"
                min={50}
                max={150}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="text-xs">
              Contrast
              <input
                type="range"
                min={50}
                max={150}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="w-full"
              />
            </label>
          </div>
        </div>
      ) : null}

      {mode === "preview" && preview ? (
        <div className="space-y-3">
          <img
            src={preview}
            alt="Captured document"
            className="w-full rounded-lg border border-border"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={retake}>
              <RotateCw className="size-4" /> Retake
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setPreview(null);
                setMode("idle");
              }}
            >
              <X className="size-4" /> Remove
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
