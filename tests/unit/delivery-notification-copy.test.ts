// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CHECKOUT_PRESERVED_FIELDS } from "@/features/checkout/validation";
import { LOCALES } from "@/i18n/config";
import { fallbackDictionary, loadDictionary } from "@/i18n/dictionary";

/** Reads a nested dictionary path the way `t()` does, so a missing leaf is visible as `undefined`. */
function dig(dictionary: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (node, key) =>
        node && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined,
      dictionary,
    );
}

const NEW_KEYS = [
  "delivery.notifications.preparationRequired.title",
  "delivery.notifications.preparationRequired.body",
  "delivery.notifications.assignmentWithdrawn.title",
  "delivery.notifications.assignmentWithdrawn.body",
  "delivery.notifications.courierApplicationDeactivated.title",
  "delivery.notifications.courierApplicationDeactivated.body",
  "delivery.notifications.courierApplicationPending.title",
  "delivery.notifications.courierApplicationPending.body",
];

/**
 * A notification is stored as a dictionary key and resolved against the reader's locale at display time, so
 * a key a locale does not define prints its own dotted name in that reader's inbox. New notice copy
 * therefore has to exist in all five shipped locales the day the workflow starts writing it.
 */
describe("new delivery notice copy", () => {
  it("exists in every shipped locale", async () => {
    for (const locale of LOCALES) {
      const dictionary = locale === "en" ? fallbackDictionary : await loadDictionary(locale);

      for (const key of NEW_KEYS) {
        expect(dig(dictionary, key), `${locale}: ${key}`).toEqual(expect.any(String));
      }
    }
  });

  it("only asks for references the inbox is willing to interpolate", () => {
    // `studioNotificationVars` is the whole allowlist a stored payload can fill. A template that names
    // anything else keeps a brace on screen, and the display rules then drop the body entirely.
    const placeholders = NEW_KEYS.flatMap((key) => [
      ...String(dig(fallbackDictionary, key)).matchAll(/\{(\w+)\}/g),
    ]).map((match) => match[1] as string);

    expect([...new Set(placeholders)].sort()).toEqual(["orderNumber", "shipmentNumber"]);
  });
});

/**
 * A rejected submission has to hand back every answer the buyer typed, and nothing that must not travel back
 * to a browser inside `FormState.values`.
 */
describe("checkout value preservation", () => {
  it("carries the typed address and the fulfilment choice", () => {
    const preserved = new Set<string>(CHECKOUT_PRESERVED_FIELDS);

    for (const field of [
      "recipientName",
      "contactEmail",
      "contactPhone",
      "addressLine1",
      "addressLine2",
      "city",
      "region",
      "postalCode",
      "countryCode",
      "deliveryMethod",
      "customerLatitude",
      "customerLongitude",
    ]) {
      expect(preserved.has(field)).toBe(true);
    }
  });

  it("echoes no credential, session or payment field", () => {
    const sensitive = ["password", "token", "otp", "secret", "payment", "card", "session", "csrf"];

    expect(
      CHECKOUT_PRESERVED_FIELDS.filter((field) =>
        sensitive.some((word) => field.toLowerCase().includes(word)),
      ),
    ).toEqual([]);
  });
});
