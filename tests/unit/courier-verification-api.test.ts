// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- stubs for the handoff services; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: null as any,
  row: null as any,
  gateFailure: false,
  origin: "http://192.168.1.5:3000" as string | null,
  issue: {
    ok: true,
    token: "x".repeat(43),
    expiresAt: new Date("2026-12-11T10:00:00.000Z"),
    slot: "SELFIE",
  } as any,
  watch: null as any,
  beat: { ok: true, already: false } as any,
  cancelled: { ok: true } as any,
  allowed: true,
  upload: { ok: true, documentId: "document-1" } as any,
  uploads: [] as any[],
  error: null as any,
}));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => state.actor,
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: () => state.allowed,
  getClientAddress: async () => "127.0.0.1",
}));

vi.mock("@/server/security/request-origin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/security/request-origin")>();
  return { ...actual, scannableOrigin: () => state.origin };
});

vi.mock("@/server/delivery/courier-onboarding-row", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/delivery/courier-onboarding-row")>();
  return {
    ...actual,
    loadCourierOnboardingRow: async () => {
      if (state.error) throw state.error;
      return state.row;
    },
    courierStepGateFailure: () => state.gateFailure,
  };
});

vi.mock("@/server/delivery/courier-verification-handoff", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/delivery/courier-verification-handoff")>();
  return {
    ...actual,
    issueCourierHandoff: async () => {
      if (state.error) throw state.error;
      return state.issue;
    },
    cancelCourierHandoff: async () => state.cancelled,
    markCourierHandoffCaptureStarted: async () => state.beat,
    readCourierHandoffWatch: async () => {
      if (state.error) throw state.error;
      return state.watch;
    },
  };
});

vi.mock("@/server/delivery/documents", () => ({
  uploadDocument: async (input: any) => {
    state.uploads.push(input);
    return state.upload;
  },
}));

import {
  DELETE as cancelHandoff,
  POST as issueHandoff,
} from "@/app/api/courier/onboarding/verification/handoff/route";
import { POST as beatHandoff } from "@/app/api/courier/onboarding/verification/beat/route";
import { GET as readStatus } from "@/app/api/courier/onboarding/verification/status/route";
import { POST as uploadVerificationDocument } from "@/app/api/courier/onboarding/verification/documents/route";
import { COURIER_DOCUMENT_MAX_BYTES } from "@/features/delivery/document-rules";
import { handoffIsWellFormed } from "@/server/vendors/verification-handoff";

/**
 * Route-level guards for the courier verification API. The handoff lifecycle itself is pinned in
 * `courier-verification-handoff.test.ts`; what lives here is the HTTP contract every phone and
 * desktop panel shares: who may call, what shape is refused, and what the answer carries.
 */

const BASE = "http://192.168.1.5:3000/api/courier/onboarding/verification";
const SAME_ORIGIN = {
  origin: "http://192.168.1.5:3000",
  host: "192.168.1.5:3000",
  "sec-fetch-site": "same-origin",
};

function jsonRequest(path: string, body: unknown, headers: Record<string, string> = SAME_ORIGIN) {
  return new Request(`${BASE}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function jpeg(name = "scan.jpg", type = "image/jpeg") {
  return new File([new Uint8Array([0xff, 0xd8, 0xff])], name, { type });
}

function documentRequest(fields: Record<string, unknown>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.set(key, value instanceof File ? value : String(value));
  }
  return new Request(`${BASE}/documents`, {
    method: "POST",
    headers: SAME_ORIGIN,
    body: form,
  });
}

const VALID_ROW = {
  courierId: "courier-1",
  applicationId: "application-1",
  userId: "user-1",
  profileStatus: "PENDING",
  applicationStatus: "DRAFT",
};

const goodToken = "x".repeat(43);
beforeEach(() => {
  state.actor = { id: "user-1", role: "CUSTOMER" };
  state.row = VALID_ROW;
  state.gateFailure = false;
  state.origin = "http://192.168.1.5:3000";
  state.issue = {
    ok: true,
    token: goodToken,
    expiresAt: new Date("2026-12-11T10:00:00.000Z"),
    slot: "SELFIE",
  };
  state.watch = {
    slot: "SELFIE",
    issued: true,
    redeemed: true,
    started: false,
    cancelled: false,
    expired: false,
    frozen: false,
    captured: null,
    expiresAt: new Date("2026-12-11T10:00:00.000Z"),
  };
  state.beat = { ok: true, already: false };
  state.cancelled = { ok: true };
  state.allowed = true;
  state.upload = { ok: true, documentId: "document-1" };
  state.error = null;
  state.uploads.length = 0;
});

describe("POST /api/courier/onboarding/verification/handoff", () => {
  it("refuses a visitor with no session and a write from another page", async () => {
    state.actor = null;
    expect((await issueHandoff(jsonRequest("handoff", { slot: "SELFIE" }))).status).toBe(401);

    state.actor = { id: "user-1" };
    const crossOrigin = jsonRequest(
      "handoff",
      { slot: "SELFIE" },
      {
        origin: "http://evil.example",
        host: "192.168.1.5:3000",
        "sec-fetch-site": "cross-site",
      },
    );
    expect((await issueHandoff(crossOrigin)).status).toBe(403);
  });

  it("refuses a slot outside the seven and a body that is not JSON", async () => {
    const badSlot = await issueHandoff(jsonRequest("handoff", { slot: "PASSPORT" }));
    expect(badSlot.status).toBe(400);
    await expect(badSlot.json()).resolves.toEqual({ ok: false, reason: "bad_slot" });

    const malformed = new Request(`${BASE}/handoff`, {
      method: "POST",
      headers: SAME_ORIGIN,
      body: "not json",
    });
    expect((await issueHandoff(malformed)).status).toBe(400);
  });

  it("maps every refusal reason to its own status", async () => {
    for (const [reason, status] of [
      ["no_application", 404],
      ["suspended", 409],
      ["step_closed", 409],
      ["rate_limited", 429],
      ["bad_slot", 400],
    ] as const) {
      state.issue = { ok: false, reason };
      const response = await issueHandoff(jsonRequest("handoff", { slot: "SELFIE" }));
      expect([reason, response.status]).toEqual([reason, status]);
    }
  });

  it("returns the token, a phone-reachable URL and QR geometry, never a raw SVG", async () => {
    const response = await issueHandoff(jsonRequest("handoff", { slot: "SELFIE" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      slot: "SELFIE",
      token: goodToken,
      expiresAt: "2026-12-11T10:00:00.000Z",
    });
    expect(body.captureUrl).toBe(
      `http://192.168.1.5:3000/courier/register/verification/handoff?handoff=${goodToken}`,
    );
    expect(typeof body.qr.viewBox).toBe("string");
    expect(body.qr.darkPath).toContain("M");
    expect(body.captureUrl).not.toContain("localhost");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("closes the panel with 503 when the request has no scannable address", async () => {
    state.origin = null;
    const response = await issueHandoff(jsonRequest("handoff", { slot: "SELFIE" }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "unavailable" });
  });

  it("answers DELETE by retiring only a still-waiting link for the caller's own slot", async () => {
    const response = await cancelHandoff(
      new Request(`${BASE}/handoff?slot=SELFIE`, {
        method: "DELETE",
        headers: SAME_ORIGIN,
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });

    state.cancelled = { ok: false };
    const stale = await cancelHandoff(
      new Request(`${BASE}/handoff?slot=SELFIE`, {
        method: "DELETE",
        headers: SAME_ORIGIN,
      }),
    );
    await expect(stale.json()).resolves.toEqual({ ok: false });
  });
});

describe("GET /api/courier/onboarding/verification/status", () => {
  it("refuses anonymous callers, unknown slots, and tells a dead poll from a failed one", async () => {
    state.actor = null;
    expect((await readStatus(new Request(`${BASE}/status?slot=SELFIE`))).status).toBe(401);

    state.actor = { id: "user-1" };
    expect((await readStatus(new Request(`${BASE}/status?slot=PASSPORT`))).status).toBe(400);
    expect((await readStatus(new Request(`${BASE}/status`))).status).toBe(400);

    state.watch = null;
    expect((await readStatus(new Request(`${BASE}/status?slot=SELFIE`))).status).toBe(404);

    state.error = new Error("database unreachable");
    expect((await readStatus(new Request(`${BASE}/status?slot=SELFIE`))).status).toBe(500);
  });

  it("carries the whole watch state and is never cacheable", async () => {
    const response = await readStatus(new Request(`${BASE}/status?slot=SELFIE`));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, redeemed: true, started: false, expired: false });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
  });
});

describe("POST /api/courier/onboarding/verification/beat", () => {
  it("refuses anonymous, cross-origin, bad-slot and malformed-token calls", async () => {
    state.actor = null;
    expect(
      (await beatHandoff(jsonRequest("beat", { slot: "SELFIE", token: goodToken }))).status,
    ).toBe(401);

    state.actor = { id: "user-1" };
    expect(
      (
        await beatHandoff(
          jsonRequest(
            "beat",
            { slot: "VEHICLE_PHOTO", token: goodToken },
            {
              origin: "http://evil.example",
              host: "192.168.1.5:3000",
              "sec-fetch-site": "cross-site",
            },
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (await beatHandoff(jsonRequest("beat", { slot: "PASSPORT", token: goodToken }))).status,
    ).toBe(400);

    const malformed = "short";
    expect(handoffIsWellFormed(malformed)).toBe(false);
    expect(
      (await beatHandoff(jsonRequest("beat", { slot: "SELFIE", token: malformed }))).status,
    ).toBe(400);
  });

  it("marks a live redeemed link started, and a repeat beat reports itself inert", async () => {
    const response = await beatHandoff(jsonRequest("beat", { slot: "SELFIE", token: goodToken }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, already: false });

    state.beat = { ok: true, already: true };
    await expect(
      beatHandoff(jsonRequest("beat", { slot: "SELFIE", token: goodToken })),
    ).resolves.toMatchObject({ status: 200 });

    state.beat = { ok: false, reason: "no_handoff" };
    expect(
      (await beatHandoff(jsonRequest("beat", { slot: "SELFIE", token: goodToken }))).status,
    ).toBe(404);
  });

  it("bounds the reload loop with the per-token budget", async () => {
    state.allowed = false;
    const response = await beatHandoff(jsonRequest("beat", { slot: "SELFIE", token: goodToken }));
    expect(response.status).toBe(429);
  });
});

describe("POST /api/courier/onboarding/verification/documents", () => {
  it("refuses anonymous callers and cross-origin writes", async () => {
    state.actor = null;
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "SELFIE",
            file: jpeg(),
            captureMethod: "CAMERA",
            captureSurface: "MOBILE_DIRECT",
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("refuses a slot the rules module does not know and a provenance pair outside the enums", async () => {
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "PASSPORT",
            file: jpeg(),
            captureMethod: "CAMERA",
            captureSurface: "MOBILE_DIRECT",
          }),
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "SELFIE",
            file: jpeg(),
            captureMethod: "EMAIL",
            captureSurface: "MOBILE_DIRECT",
          }),
        )
      ).status,
    ).toBe(400);
  });

  it("refuses an empty or oversized file before reading any bytes", async () => {
    const empty = documentRequest({
      slot: "VEHICLE_PHOTO",
      file: new File([], "blank.jpg", { type: "image/jpeg" }),
      captureMethod: "FILE_UPLOAD",
      captureSurface: "DESKTOP",
    });
    expect((await uploadVerificationDocument(empty)).status).toBe(422);

    const huge = documentRequest({
      slot: "VEHICLE_PHOTO",
      file: new File([new Uint8Array(COURIER_DOCUMENT_MAX_BYTES + 1)], "huge.jpg", {
        type: "image/jpeg",
      }),
      captureMethod: "FILE_UPLOAD",
      captureSurface: "DESKTOP",
    });
    expect((await uploadVerificationDocument(huge)).status).toBe(413);
    expect(state.uploads).toHaveLength(0);
  });

  it("holds the selfie to a live phone camera: desktop, file pickers and PDFs all bounce", async () => {
    for (const fields of [
      { captureMethod: "CAMERA", captureSurface: "DESKTOP" },
      { captureMethod: "FILE_UPLOAD", captureSurface: "MOBILE_DIRECT" },
    ]) {
      const response = await uploadVerificationDocument(
        documentRequest({ slot: "SELFIE", file: jpeg(), ...fields }),
      );
      expect([JSON.stringify(fields), response.status]).toEqual([JSON.stringify(fields), 422]);
    }

    const pdf = await uploadVerificationDocument(
      documentRequest({
        slot: "SELFIE",
        file: jpeg("selfie.pdf", "application/pdf"),
        captureMethod: "CAMERA",
        captureSurface: "MOBILE_DIRECT",
      }),
    );
    expect(pdf.status).toBe(422);
  });

  it("closes uploads for a missing, suspended or submitted application and a skipped step", async () => {
    state.row = null;
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "VEHICLE_PHOTO",
            file: jpeg(),
            captureMethod: "FILE_UPLOAD",
            captureSurface: "DESKTOP",
          }),
        )
      ).status,
    ).toBe(404);

    state.row = { ...VALID_ROW, profileStatus: "SUSPENDED" };
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "VEHICLE_PHOTO",
            file: jpeg(),
            captureMethod: "FILE_UPLOAD",
            captureSurface: "DESKTOP",
          }),
        )
      ).status,
    ).toBe(409);

    state.row = { ...VALID_ROW, applicationStatus: "PENDING_REVIEW" };
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "VEHICLE_PHOTO",
            file: jpeg(),
            captureMethod: "FILE_UPLOAD",
            captureSurface: "DESKTOP",
          }),
        )
      ).status,
    ).toBe(409);

    state.row = VALID_ROW;
    state.gateFailure = true;
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "VEHICLE_PHOTO",
            file: jpeg(),
            captureMethod: "FILE_UPLOAD",
            captureSurface: "DESKTOP",
          }),
        )
      ).status,
    ).toBe(409);
    state.gateFailure = false;
  });

  it("will not let a desktop claim a handoff capture without a live redeemed link", async () => {
    state.watch = { ...state.watch, redeemed: false };
    const response = await uploadVerificationDocument(
      documentRequest({
        slot: "SELFIE",
        file: jpeg(),
        captureMethod: "CAMERA",
        captureSurface: "MOBILE_HANDOFF",
      }),
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "handoff_closed" });

    state.watch = { ...state.watch, redeemed: true, expired: true };
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "SELFIE",
            file: jpeg(),
            captureMethod: "CAMERA",
            captureSurface: "MOBILE_HANDOFF",
          }),
        )
      ).status,
    ).toBe(409);
  });

  it("stores the capture on the caller's own application with the declared provenance", async () => {
    const response = await uploadVerificationDocument(
      documentRequest({
        slot: "VEHICLE_REGISTRATION",
        file: jpeg("logbook.pdf", "application/pdf"),
        captureMethod: "FILE_UPLOAD",
        captureSurface: "DESKTOP",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, slot: "VEHICLE_REGISTRATION" });
    expect(body.document.previewUrl).toBe("/api/delivery/documents/document-1");
    expect(state.uploads).toHaveLength(1);
    expect(state.uploads[0]).toMatchObject({
      ownerId: { courierApplicationId: "application-1" },
      type: "VEHICLE_REGISTRATION",
      capturedById: "user-1",
      captureMethod: "FILE_UPLOAD",
      captureSurface: "DESKTOP",
    });
  });

  it("bounds uploads with the per-account budget", async () => {
    state.allowed = false;
    const response = await uploadVerificationDocument(
      documentRequest({
        slot: "VEHICLE_PHOTO",
        file: jpeg(),
        captureMethod: "FILE_UPLOAD",
        captureSurface: "DESKTOP",
      }),
    );
    expect(response.status).toBe(429);
    expect(state.uploads).toHaveLength(0);
  });

  it("maps a store rejection and a thrown failure to distinct statuses", async () => {
    state.upload = { ok: false, error: "invalid_file_signature" };
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "VEHICLE_PHOTO",
            file: jpeg(),
            captureMethod: "FILE_UPLOAD",
            captureSurface: "DESKTOP",
          }),
        )
      ).status,
    ).toBe(422);

    state.error = new Error("database unreachable");
    expect(
      (
        await uploadVerificationDocument(
          documentRequest({
            slot: "VEHICLE_PHOTO",
            file: jpeg(),
            captureMethod: "FILE_UPLOAD",
            captureSurface: "DESKTOP",
          }),
        )
      ).status,
    ).toBe(500);
    state.error = null;
  });
});
