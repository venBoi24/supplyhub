/**
 * The courier verification upload calls shared by every capture surface.
 *
 * An `XMLHttpRequest` rather than `fetch` because upload progress is the whole point: on a phone on
 * mobile data, a stalled multi-megabyte scan must read as "uploading 62%", not as a dead button.
 * The server re-checks every claim in the body; this client only reports what it truly did.
 */

export interface CourierUploadResult {
  ok: boolean;
  status: number;
  reason?: string;
  document?: { id: string; previewUrl: string };
}

export function postCourierVerificationDocument(input: {
  slot: string;
  file: File;
  captureMethod: "CAMERA" | "FILE_UPLOAD";
  captureSurface: "DESKTOP" | "MOBILE_DIRECT" | "MOBILE_HANDOFF";
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<CourierUploadResult> {
  return new Promise((resolve) => {
    const form = new FormData();
    form.set("slot", input.slot);
    form.set("file", input.file);
    form.set("captureMethod", input.captureMethod);
    form.set("captureSurface", input.captureSurface);

    const request = new XMLHttpRequest();
    request.open("POST", "/api/courier/onboarding/verification/documents");
    request.withCredentials = true;

    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        input.onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    });

    request.addEventListener("load", () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(request.responseText) as Record<string, unknown>;
      } catch {
        body = {};
      }
      resolve({
        ok: request.status >= 200 && request.status < 300 && body.ok === true,
        status: request.status,
        reason: typeof body.reason === "string" ? body.reason : undefined,
        document:
          typeof body.document === "object" && body.document !== null
            ? (body.document as CourierUploadResult["document"])
            : undefined,
      });
    });

    request.addEventListener("error", () => resolve({ ok: false, status: 0 }));
    request.addEventListener("abort", () => resolve({ ok: false, status: -1 }));

    if (input.signal) {
      if (input.signal.aborted) {
        resolve({ ok: false, status: -1 });
        return;
      }
      input.signal.addEventListener("abort", () => request.abort(), { once: true });
    }

    request.send(form);
  });
}

/** Mints or retires a handoff code for one slot. Geometry comes back as data, never markup. */
export interface CourierHandoffIssued {
  ok: true;
  token: string;
  slot: string;
  captureUrl: string;
  expiresAt: string;
  qr: { viewBox: string; darkPath: string };
}

export async function issueCourierHandoffCode(
  slot: string,
): Promise<CourierHandoffIssued | { ok: false; reason: string; status: number }> {
  try {
    const response = await fetch("/api/courier/onboarding/verification/handoff", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slot, surface: "DESKTOP" }),
    });
    const body = (await response.json()) as CourierHandoffIssued & { reason?: string };
    if (response.ok && body.ok === true) return body;
    return { ok: false, reason: body.reason ?? "unavailable", status: response.status };
  } catch {
    return { ok: false, reason: "offline", status: 0 };
  }
}

export async function cancelCourierHandoffCode(slot: string): Promise<{ ok: boolean }> {
  try {
    const response = await fetch(
      `/api/courier/onboarding/verification/handoff?slot=${encodeURIComponent(slot)}`,
      { method: "DELETE", credentials: "same-origin", cache: "no-store" },
    );
    const body = (await response.json()) as { ok?: boolean };
    return { ok: body.ok === true };
  } catch {
    return { ok: false };
  }
}

/** The phone telling the desktop its camera opened. Best-effort: a lost beat is invisible to the user. */
export function beatCourierHandoff(input: { slot: string; token: string }): void {
  void fetch("/api/courier/onboarding/verification/beat", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  }).catch(() => undefined);
}
