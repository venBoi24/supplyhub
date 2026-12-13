import { describe, expect, it } from "vitest";

import { findLegalDocument } from "@/content/legal/registry";
import { SECURITY_REPORTING_ADDRESS } from "@/content/legal/security-contact";
import type { LegalDocumentBody, LegalSection } from "@/content/legal/types";

function body(slug: string): LegalDocumentBody {
  const document = findLegalDocument(slug);
  if (!document) throw new Error(`${slug} missing from the registry`);
  return document.body;
}

function section(slug: string, id: string): LegalSection {
  const found = body(slug).sections.find((entry) => entry.id === id);
  if (!found) throw new Error(`${slug} clause "${id}" missing`);
  return found;
}

function clause(slug: string, id: string): string {
  const found = section(slug, id);
  return [
    found.title,
    ...(found.paragraphs ?? []),
    ...(found.bullets ?? []),
    ...(found.pending ?? []),
  ].join(" ");
}

function whole(slug: string): string {
  const value = body(slug);
  return [
    ...value.preamble,
    ...(value.definitions ?? []).flatMap(({ term, meaning }) => [term, meaning]),
    ...value.sections.map((entry) => clause(slug, entry.id)),
  ].join(" ");
}

describe("Seller Agreement", () => {
  it("applies to sellers and supplements the General Terms", () => {
    const document = findLegalDocument("seller-agreement");
    expect(document?.appliesTo).toEqual(["SELLER"]);
    expect(document?.source).toContain("§III");
    expect(body("seller-agreement").preamble.join(" ")).toMatch(/General Terms of Service/i);
  });

  it("keeps money flowing through the Platform and out to a delivered order", () => {
    const text = clause("seller-agreement", "product-payment-and-commission");
    expect(text).toMatch(/The Platform must validate the payment, record the transaction/i);
    expect(text).toMatch(/calculate SupplyHub's commission on successful product sales/i);
    expect(text).toMatch(/No commission percentage or fee schedule is stated in this draft/i);
    expect(text).toMatch(/before it binds a Seller/i);
  });

  it("does not claim an escrow or a custody role the Platform has not been granted", () => {
    expect(clause("seller-agreement", "product-payment-and-commission")).toMatch(
      /does not represent that SupplyHub holds funds in escrow/i,
    );
  });

  it("puts delivery on the seller's side and keeps the fee out of product money", () => {
    const arrangements = clause("seller-agreement", "delivery-arrangements");
    expect(arrangements).toMatch(/you manage the relationship and the compensation arrangement/i);
    expect(arrangements).toMatch(/SupplyHub takes no commission on delivery fees/i);
    expect(arrangements).toMatch(/engaged and paid on the Seller's side of the transaction/i);

    const obligations = clause("seller-agreement", "seller-obligations-concerning-delivery-fees");
    expect(obligations).toMatch(/must not include the Product Price in the delivery fee/i);
    expect(obligations).toMatch(/must not instruct an agent to collect product money/i);
  });

  it("gives a seller no authority over a refund decision", () => {
    expect(clause("seller-agreement", "returns-refunds-and-customer-support")).toMatch(
      /approved or rejected by an authorised Admin/i,
    );
  });
});

describe("Delivery Partner Agreement", () => {
  it("covers both agent models and no other role", () => {
    const document = findLegalDocument("delivery-partner-agreement");
    expect(document?.appliesTo).toEqual(["SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"]);
    expect(document?.source).toContain("§IV");
    expect(clause("delivery-partner-agreement", "two-delivery-agent-models")).toMatch(
      /Seller-Managed/i,
    );
    expect(clause("delivery-partner-agreement", "two-delivery-agent-models")).toMatch(
      /Independent Delivery Agent/i,
    );
  });

  it("restricts cash collection to the delivery fee", () => {
    const text = clause("delivery-partner-agreement", "delivery-fee-collection");
    expect(text).toMatch(/strictly prohibited from collecting the Product Price/i);
    expect(text).toMatch(/Independent Delivery Agent retains 100% of the delivery fee collected/i);
    expect(text).toMatch(/SupplyHub takes no commission from delivery fees/i);
  });

  it("requires an authorisation or permission basis before location is processed", () => {
    const text = clause("delivery-partner-agreement", "location-and-privacy");
    expect(text).toMatch(/required permission or another lawful basis/i);
    expect(text).toMatch(/limited to the periods and purposes that are operationally necessary/i);
    // The audit has not been done against the deployed build, so the clause may not describe it.
    expect(text).toMatch(
      /What the current build collects, shares or displays is not described here/i,
    );
  });

  it("names proof of delivery and failed-delivery handling as its own clauses", () => {
    expect(
      section("delivery-partner-agreement", "proof-of-delivery").paragraphs?.length,
    ).toBeGreaterThan(0);
    expect(
      section("delivery-partner-agreement", "failed-deliveries-and-disputes").paragraphs?.length,
    ).toBeGreaterThan(0);
  });
});

describe("Privacy Policy", () => {
  it("applies to every role and lists the data categories as bullets", () => {
    const document = findLegalDocument("privacy-policy");
    expect(document?.appliesTo).toEqual([
      "BUYER",
      "SELLER",
      "SELLER_MANAGED_AGENT",
      "INDEPENDENT_AGENT",
    ]);
    expect(document?.source).toContain("§V");
    expect(section("privacy-policy", "data-categories").bullets?.length).toBeGreaterThanOrEqual(5);
  });

  it("invents no processor, no retention period and no lawful-basis claim", () => {
    const sharing = clause("privacy-policy", "data-sharing");
    expect(sharing).toMatch(/must not claim to use a provider that has not been verified/i);
    expect(sharing).toMatch(/No processor, vendor or payment provider is named in this draft/i);
    expect(clause("privacy-policy", "retention")).toMatch(
      /does not invent fixed retention periods/i,
    );
  });

  it("keeps the security-reporting address out of the privacy contact role", () => {
    const contact = clause("privacy-policy", "privacy-contact");
    expect(contact).toMatch(/not automatically the privacy contact/i);
    expect(whole("privacy-policy")).toMatch(/mandatory rights under applicable law prevail/i);
  });
});

describe("Acceptable Use & Security Policy", () => {
  it("gates security testing behind a written request and a written authorisation", () => {
    const text = clause(
      "acceptable-use-security-policy",
      "security-testing-requires-written-authorisation",
    );
    expect(text).toMatch(/must submit a written request before conducting security testing/i);
    expect(text).toMatch(/must issue written authorisation before any test begins/i);
    expect(
      section("acceptable-use-security-policy", "security-testing-requires-written-authorisation")
        .bullets?.length,
    ).toBe(6);
    expect(text).toMatch(/denial-of-service/i);
  });

  it("publishes the designated security address as a reporting route only", () => {
    const text = clause("acceptable-use-security-policy", "security-reporting-contact");
    expect(text).toContain(SECURITY_REPORTING_ADDRESS);
    expect(text).toMatch(/Security reports go to the address the project owner designated/i);
    expect(text).toMatch(/not a general support contact/i);
    expect(text).toMatch(/not the privacy contact/i);
    // Acknowledgement practice and disclosure terms stay open, so no response time is claimed.
    expect(text).toMatch(/acknowledgement practice and the disclosure terms/i);
    expect(text).toMatch(/are not stated here/i);
  });

  it("keeps vulnerability reporting lawful without promising a safe harbour", () => {
    const text = clause("acceptable-use-security-policy", "vulnerability-reporting");
    expect(text).toMatch(/without conducting unauthorised testing/i);
    expect(text).toMatch(
      /must not access, modify, download, disclose or retain another person's data/i,
    );
    expect(
      clause("acceptable-use-security-policy", "security-testing-requires-written-authorisation"),
    ).toMatch(/No authorisation route, response commitment or safe-harbour promise is published/i);
  });
});

describe("Dispute Resolution Policy", () => {
  it("reserves the internal decision to an authorised Admin without excluding a court", () => {
    const text = clause("dispute-resolution-policy", "internal-decision");
    expect(text).toMatch(/authorised Admin may make an internal operational decision/i);
    expect(text).toMatch(/does not replace a court or a regulator/i);
  });

  it("states that internal support is not mandatory arbitration", () => {
    const text = clause("dispute-resolution-policy", "escalation-and-external-rights");
    expect(text).toMatch(/Internal support is not mandatory arbitration/i);
    expect(text).toMatch(/does not waive a statutory right/i);
    expect(text).toMatch(/No clause in this pack requires a party to give up access to a court/i);
  });

  it("publishes no response or resolution window", () => {
    const text = clause("dispute-resolution-policy", "timelines");
    expect(text).toMatch(/states no acknowledgement window and no resolution window/i);
    expect(text).toMatch(/neither timeline has been set/i);
    expect(text).toMatch(/rather than invent a service guarantee/i);
  });
});
