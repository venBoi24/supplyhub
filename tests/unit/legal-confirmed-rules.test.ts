import { describe, expect, it } from "vitest";

import { legalDocuments } from "@/content/legal/registry";
import type { LegalDocumentBody } from "@/content/legal/types";

/** The clauses of a document as prose, so a rule is checked wherever the document puts it. */
function bodyText(body: LegalDocumentBody): string {
  return [
    ...body.preamble,
    ...(body.definitions ?? []).flatMap(({ term, meaning }) => [term, meaning]),
    ...body.sections.flatMap((section) => [
      section.title,
      ...(section.paragraphs ?? []),
      ...(section.bullets ?? []),
      ...(section.pending ?? []),
    ]),
  ].join(" ");
}

const text = new Map(legalDocuments.map((document) => [document.slug, bodyText(document.body)]));

function prose(slug: string): string {
  const value = text.get(slug);
  if (!value) throw new Error(`${slug} missing from the registry`);
  return value;
}

/**
 * The rules the project owner confirmed. Each one has to appear in every document that speaks about
 * its side of the transaction, in the obligation form the framework uses, with no document quietly
 * contradicting another.
 */
describe("confirmed business rules across the pack", () => {
  it("keeps the Product Price online through SupplyHub in every party-facing document", () => {
    expect(prose("buyer-terms")).toMatch(
      /Product Price must be paid online through the payment method made available by SupplyHub/i,
    );
    expect(prose("seller-agreement")).toMatch(
      /Buyers pay the Product Price online through SupplyHub/i,
    );
    expect(prose("terms-of-service")).toMatch(/Product Price/i);
  });

  it("never lets a Delivery Agent collect product money", () => {
    expect(prose("buyer-terms")).toMatch(
      /Delivery Agent is not authorised to collect the Product Price/i,
    );
    expect(prose("delivery-partner-agreement")).toMatch(
      /strictly prohibited from collecting the Product Price/i,
    );
    expect(prose("seller-agreement")).toMatch(
      /must not instruct an agent to collect product money/i,
    );
  });

  it("keeps the delivery fee separate and collected in cash by the assigned agent", () => {
    expect(prose("buyer-terms")).toMatch(/delivery fee is separate from the Product Price/i);
    expect(prose("buyer-terms")).toMatch(
      /pay the delivery fee directly to the assigned Delivery Agent in cash/i,
    );
    expect(prose("delivery-partner-agreement")).toMatch(
      /collect only the separately identified delivery fee from the Buyer, in cash/i,
    );
    expect(prose("refund-cancellation-policy")).toMatch(
      /you pay the delivery fee directly to the Delivery Agent in cash/i,
    );
  });

  it("takes no SupplyHub commission on a delivery fee", () => {
    expect(prose("buyer-terms")).toMatch(/does not charge commission on that delivery fee/i);
    expect(prose("seller-agreement")).toMatch(/SupplyHub takes no commission on delivery fees/i);
    expect(prose("delivery-partner-agreement")).toMatch(
      /SupplyHub takes no commission from delivery fees/i,
    );
  });

  it("lets an Independent Agent keep the whole delivery fee", () => {
    expect(prose("delivery-partner-agreement")).toMatch(
      /Independent Delivery Agent retains 100% of the delivery fee collected/i,
    );
    expect(prose("seller-agreement")).toMatch(
      /retains the fee collected under the agreed arrangement/i,
    );
  });

  it("puts both agent models on the Seller's side of the transaction", () => {
    for (const slug of ["seller-agreement", "delivery-partner-agreement"]) {
      expect(prose(slug), slug).toMatch(/paid on the Seller's side of the transaction/i);
      expect(prose(slug), slug).toMatch(/not by SupplyHub/i);
    }
  });

  it("releases a Seller payout only after the order is confirmed Delivered", () => {
    expect(prose("seller-agreement")).toMatch(
      /payout is due after the order is confirmed Delivered/i,
    );
    expect(prose("seller-agreement")).toMatch(
      /does not represent that SupplyHub holds funds in escrow/i,
    );
  });

  it("states the fourteen-day request window as a platform policy, not a statutory right", () => {
    const refunds = prose("refund-cancellation-policy");
    expect(refunds).toMatch(/within fourteen \(14\) days after receiving the goods/i);
    expect(refunds).toMatch(/does not reduce any longer, broader or non-waivable statutory right/i);
    // The two fourteen-day rules are different things and must not be merged.
    expect(refunds).toMatch(/section 28\(3\) of the Electronic Transactions Act/i);
    expect(refunds).toMatch(/not a universal statutory right to return every product/i);
    expect(refunds).toMatch(/qualified Tanzanian lawyer before publication/i);

    const buyer = prose("buyer-terms");
    expect(buyer).toMatch(/fourteen \(14\) days after you receive the goods/i);
    expect(buyer).toMatch(/not a statutory entitlement/i);
  });

  it("reserves every refund decision to an authorised Admin", () => {
    const refunds = prose("refund-cancellation-policy");
    expect(refunds).toMatch(/approved or rejected by an authorised Admin/i);
    expect(refunds).toMatch(/A Seller and a Delivery Agent do not approve or refuse a refund/i);
    expect(prose("seller-agreement")).toMatch(
      /no separate authority to approve or refuse a refund/i,
    );
  });

  it("returns an approved refund to the original payment method where that is supported", () => {
    expect(prose("refund-cancellation-policy")).toMatch(
      /original payment method where that method supports it/i,
    );
    expect(prose("refund-cancellation-policy")).toMatch(
      /alternative must be agreed with the Buyer/i,
    );
    expect(prose("buyer-terms")).toMatch(/original payment method where that is technically/i);
  });

  it("describes refunds as a draft process rather than a live route", () => {
    expect(prose("refund-cancellation-policy")).toMatch(/does not yet govern any order/i);
    expect(prose("refund-cancellation-policy")).toMatch(
      /a refund route described here is not presented as available in the current build/i,
    );
    expect(prose("refund-cancellation-policy")).toMatch(/must not promise a fixed number of days/i);
  });
});
