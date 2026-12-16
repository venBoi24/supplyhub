// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  placeOrder: vi.fn(),
  releaseExpiredReservations: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${url}` });
  }),
  revalidatePath: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: state.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: state.revalidatePath }));
vi.mock("@/lib/logging/logger", () => ({
  logger: { error: state.loggerError, info: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/lib/config/env", () => ({
  getServerEnv: () => ({ CHECKOUT_RESERVATION_MINUTES: 30 }),
}));
vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => ({
    id: "user-buyer",
    name: "Buyer",
    email: "buyer@example.test",
    role: "CUSTOMER",
    status: "ACTIVE",
    vendor: null,
  }),
}));
vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    cart: { findUnique: async () => ({ id: "cart-1" }) },
  }),
}));
vi.mock("@/server/security/rate-limit", () => ({ consumeRateLimit: () => true }));
vi.mock("@/i18n/server", async () => {
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return {
    getServerI18n: async () => ({
      t: defaultTranslator,
      locale: "en",
      dir: "ltr",
    }),
  };
});
vi.mock("@/features/checkout/service", () => ({
  CheckoutError: class CheckoutError extends Error {
    details: string[] = [];
  },
  placeOrder: state.placeOrder,
  releaseExpiredReservations: state.releaseExpiredReservations,
}));

import { placeOrderAction } from "@/features/checkout/actions";

const FIELDS: Record<string, string> = {
  recipientName: "Zawadi Mwangi",
  contactEmail: "buyer@example.test",
  addressLine1: "12 Market Street",
  city: "Dar es Salaam",
  region: "Dar es Salaam",
  postalCode: "11101",
  countryCode: "TZ",
  deliveryMethod: "PICKUP",
};

function filledForm() {
  const data = new FormData();
  for (const [key, value] of Object.entries(FIELDS)) data.set(key, value);
  return data;
}

beforeEach(() => {
  state.placeOrder.mockReset();
  state.releaseExpiredReservations.mockReset();
  state.releaseExpiredReservations.mockResolvedValue(undefined);
  state.redirect.mockClear();
  state.revalidatePath.mockClear();
  state.loggerError.mockClear();
});

describe("placeOrderAction failure handling", () => {
  it("returns the buyer's answers and a generic message when the order service throws", async () => {
    state.placeOrder.mockRejectedValue(new Error("connection terminated unexpectedly: internal"));

    const result = await placeOrderAction({ status: "idle" }, filledForm());

    expect(result).toMatchObject({
      status: "error",
      message: "We could not place your order. Please try again.",
      values: FIELDS,
    });
    expect(result.message).not.toContain("connection terminated");
    expect(state.redirect).not.toHaveBeenCalled();
    expect(state.revalidatePath).toHaveBeenCalledWith("/cart");
    expect(state.loggerError).toHaveBeenCalledWith("checkout.failed", {
      actorId: "user-buyer",
      errorName: "Error",
    });
  });

  it("still redirects to the placed order after a successful order", async () => {
    state.placeOrder.mockResolvedValue({ orderNumber: "ORD-9001", vendorCount: 2 });

    await expect(placeOrderAction({ status: "idle" }, filledForm())).rejects.toThrow(
      "NEXT_REDIRECT",
    );

    expect(state.redirect).toHaveBeenCalledWith("/orders/ORD-9001?placed=1");
    expect(state.revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(state.loggerError).not.toHaveBeenCalled();
  });
});
