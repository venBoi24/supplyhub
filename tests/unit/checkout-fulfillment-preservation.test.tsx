// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- Client-component fakes; no server action, database or network is reached. */

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  submitted: [] as FormData[],
  rejections: 0,
  failure: "validation" as "validation" | "network",
}));

vi.mock("@/i18n/client", async () => {
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return { useT: () => defaultTranslator };
});

// The map sheet and its geolocation wiring belong to `delivery-planner`'s own tests; this render is about
// which fulfilment radio is still selected after a submission comes back rejected.
vi.mock("@/components/checkout/delivery-planner", () => ({
  DeliveryPlanner: () => null,
}));

vi.mock("@/features/checkout/actions", () => ({
  placeOrderAction: async (formData: FormData) => {
    state.submitted.push(formData);
    state.rejections += 1;
    if (state.failure === "network") {
      throw new TypeError("Failed to fetch");
    }
    return {
      status: "error",
      fieldErrors: { recipientName: "Enter the recipient's full name." },
      values: { recipientName: "" },
    };
  },
}));

import { CheckoutForm } from "@/components/checkout/checkout-form";

const PROPS = {
  defaultName: "Amina Juma",
  defaultEmail: "buyer@example.test",
  defaultPhone: "+255700000001",
  reservationMinutes: 30,
  currency: "TZS",
  vendors: [{ id: "vendor-1", name: "Nyota Studio", latitude: -6.8, longitude: 39.2 }],
  feeRules: { baseCents: 3000, perKmCents: 500, freeAboveCents: null } as any,
};

const pickup = () => screen.getByRole("radio", { name: /Self pickup/ }) as HTMLInputElement;
const deliver = () =>
  screen.getByRole("radio", { name: /Independent delivery person/ }) as HTMLInputElement;
const form = () => deliver().form as HTMLFormElement;

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  state.submitted = [];
  state.rejections = 0;
  state.failure = "validation";
  window.localStorage.clear();
});

/**
 * A rejected submission echoes back everything the buyer typed, and the fulfilment method used to be the
 * one answer that came back wrong. React settles a submitted form by calling `reset()` on the live node,
 * which restores each field to its default — and a radio whose only link to state was `checked` has no
 * default, so it went back to unselected and the panel repriced itself under the buyer's feet.
 */
describe("checkout fulfilment selection across a rejected submission", () => {
  it("keeps delivery selected when the submitted form settles back to its defaults", () => {
    render(<CheckoutForm {...PROPS} />);
    fireEvent.click(deliver());
    expect(deliver().checked).toBe(true);

    form().reset();

    expect(
      deliver().checked,
      "the buyer chose a driver; a rejected submit must not move them to pickup",
    ).toBe(true);
    expect(pickup().checked).toBe(false);
  });

  it("keeps self pickup selected when the submitted form settles back to its defaults", () => {
    render(<CheckoutForm {...PROPS} />);
    fireEvent.click(deliver());
    fireEvent.click(pickup());

    form().reset();

    expect(pickup().checked).toBe(true);
    expect(deliver().checked).toBe(false);
  });

  it("survives a real rejected submission, not only the reset it triggers", async () => {
    render(<CheckoutForm {...PROPS} />);
    fireEvent.click(deliver());

    fireEvent.submit(form());
    await settle();

    expect(state.rejections, "the action has to have run for this to prove anything").toBe(1);
    expect(deliver().checked).toBe(true);
    expect(pickup().checked).toBe(false);
  });

  it("still drives the quoted fee from the live selection", async () => {
    render(<CheckoutForm {...PROPS} />);

    expect(screen.getByText(/Self pickup — no delivery fee\./)).toBeTruthy();

    fireEvent.click(deliver());
    expect(deliver().checked).toBe(true);
    expect(screen.queryByText(/Self pickup — no delivery fee\./)).toBeNull();

    fireEvent.click(pickup());
    expect(pickup().checked).toBe(true);
    expect(screen.getByText(/Self pickup — no delivery fee\./)).toBeTruthy();
  });
});

describe("checkout details across a network failure", () => {
  it("keeps the typed recipient name and shows the failure message when the request rejects", async () => {
    state.failure = "network";
    render(<CheckoutForm {...PROPS} />);
    const name = screen.getByLabelText(/Full name/i) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Zawadi Mwangi" } });

    fireEvent.submit(form());
    await settle();

    expect(state.rejections, "the action has to have run for this to prove anything").toBe(1);
    expect(screen.getByLabelText(/Full name/i)).toHaveValue("Zawadi Mwangi");
    expect(screen.getByText("We could not place your order. Please try again.")).toBeTruthy();
  });

  it("keeps the chosen delivery method when the request rejects", async () => {
    state.failure = "network";
    render(<CheckoutForm {...PROPS} />);
    fireEvent.click(deliver());

    fireEvent.submit(form());
    await settle();

    expect(deliver().checked).toBe(true);
    expect(pickup().checked).toBe(false);
  });
});
