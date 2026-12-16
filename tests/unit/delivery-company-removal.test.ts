import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * SupplyHub has two delivery actors and no third: an independent driver and a seller's own driver. The
 * delivery-company concept was never a product requirement, so it is pinned out of the application and
 * schema here at the level a type-check cannot reach — the route folder, the authorization word, the
 * dictionary key, the migration file. A concept that is merely hidden still answers a request; a
 * concept that is absent cannot come back.
 *
 * The same suite holds the removal to its own footprint. A seller's business answers and the labels that
 * keep historical rows readable are not collateral: `vendors.company_name`, the onboarding company step
 * and `VehicleOwnerType.OTHER_COMPANY` are deliberately retained. `src/generated/prisma` is out of scope
 * because it is regenerated from `prisma/schema.prisma`.
 */

const LOCALES = ["en", "sw", "ar", "zh", "fr"] as const;

function applicationSources(): string[] {
  return readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((entry): entry is string => typeof entry === "string")
    .filter((entry) => entry.endsWith(".ts") || entry.endsWith(".tsx"))
    .filter((entry) => !entry.split(sep).includes("generated"))
    .map((entry) => join("src", entry));
}

function dictionary(locale: string): Record<string, unknown> {
  return JSON.parse(readFileSync(`src/i18n/messages/${locale}.json`, "utf8")) as Record<
    string,
    unknown
  >;
}

function lookup(messages: Record<string, unknown>, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
      return (node as Record<string, unknown>)[part];
    }
    return undefined;
  }, messages);
}

describe("the delivery company surface", () => {
  it("names nothing in the application source", () => {
    // Every needle was a company-only identifier: the model and its columns, the console routes, the
    // offer actions, the refusal codes, the role member, the navigation component that served it.
    const forbidden = [
      "deliveryCompany",
      "DeliveryCompany",
      "CompanyDriverStatus",
      "companyUserId",
      "companyId",
      "assignCompany",
      "chooseCompany",
      "company_not_",
      "courier/company",
      "delivery.company",
      "DELIVERY_COMPANY",
      "EXTERNAL_COMPANY",
      "delivery/role-nav",
    ];

    const offenders = applicationSources().flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return forbidden
        .filter((needle) => source.includes(needle))
        .map((needle) => `${file} still names ${needle}`);
    });

    expect(offenders).toEqual([]);
  });

  it("ships no company route, service or navigation module", () => {
    expect(existsSync("src/app/(courier)/courier/company")).toBe(false);
    expect(existsSync("src/server/delivery/companies.ts")).toBe(false);
    expect(existsSync("src/components/delivery/role-nav.tsx")).toBe(false);
  });

  it("removes the company models and enums from the Prisma schema", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    expect(schema).not.toContain("model DeliveryCompany");
    expect(schema).not.toContain("model DeliveryCompanyDriver");
    expect(schema).not.toContain("enum CompanyDriverStatus");
    expect(schema).not.toContain("DELIVERY_COMPANY");
    expect(schema).not.toContain("EXTERNAL_COMPANY");
    expect(schema).not.toContain("companyLinks");
    // The seller's own business fields and the vehicle owner label stay.
    expect(schema).toContain(
      'companyName             String?                     @map("company_name")',
    );
    expect(schema).toContain("OTHER_COMPANY");
  });

  it("ships a migration that drops the company tables, columns and enum members", () => {
    const dir = "prisma/migrations/20261216000000_remove_delivery_company";
    expect(existsSync(join(dir, "migration.sql"))).toBe(true);
    const sql = readFileSync(join(dir, "migration.sql"), "utf8");
    expect(sql).toContain('DROP TABLE "public"."delivery_companies"');
    expect(sql).toContain('DROP TABLE "public"."delivery_company_drivers"');
    expect(sql).toContain('DROP TYPE "public"."CompanyDriverStatus"');
    expect(sql).toContain('CHECK ("courier_id" IS NOT NULL)');
  });
});

describe("the dictionaries", () => {
  const removed = [
    "delivery.company",
    "delivery.nav.company",
    "delivery.nav.drivers",
    "delivery.nav.vehicles",
    "delivery.common.companyName",
    "delivery.seller.chooseCompany",
    "delivery.seller.chooseCompanyPlaceholder",
    "delivery.seller.assignCompany",
    "delivery.admin.companyQueue",
    "delivery.admin.companyApplications",
    "delivery.statuses.driver",
    "delivery.statuses.provider.EXTERNAL_COMPANY",
    "delivery.statuses.disputeParty.DELIVERY_COMPANY",
    "delivery.errors.company_not_approved",
    "delivery.errors.company_not_found",
    "delivery.messages.companySubmitted",
    "account.role.deliveryCompany",
    "admin.role.deliveryCompany",
  ];

  it("carry no company console or company role copy in any locale", () => {
    for (const locale of LOCALES) {
      const messages = dictionary(locale);
      for (const key of removed) {
        expect(lookup(messages, key), `${locale}: ${key}`).toBeUndefined();
      }
    }
  });

  it("keep the copy the surviving actors and legacy rows still render", () => {
    const retained = [
      // Enum-bound label for the vehicle owner type, which stays part of the driver vocabulary.
      "delivery.ownerTypes.OTHER_COMPANY",
      // A seller's own business answers, which were never part of the withdrawn concept.
      "studio.companyName",
      "studio.companyDetails",
      "studio.onboarding.companyTitle",
      "studio.shop.company",
    ];

    for (const locale of LOCALES) {
      const messages = dictionary(locale);
      for (const key of retained) {
        expect(typeof lookup(messages, key), `${locale}: ${key}`).toBe("string");
      }
    }
  });

  it("offer administrators one courier queue description instead of a company queue beside it", () => {
    // The screen that used to list a company application queue now reads as one courier board, in every
    // locale, rather than keeping a row that points at nothing.
    for (const locale of LOCALES) {
      const intro = lookup(dictionary(locale), "delivery.admin.intro");
      expect(typeof intro).toBe("string");
      expect(String(intro)).not.toMatch(/compan/i);
    }
  });
});
