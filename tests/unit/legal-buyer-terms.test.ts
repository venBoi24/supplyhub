import { describe, expect, it } from "vitest";

import { findLegalDocument } from "@/content/legal/registry";
import type { LegalDocumentBody } from "@/content/legal/types";

const buyerTerms = findLegalDocument("buyer-terms");
if (!buyerTerms) throw new Error("Buyer Terms missing from the registry");

const body: LegalDocumentBody = buyerTerms.body;
const clause = (id: string) => {
  const section = body.sections.find((entry) => entry.id === id);
  if (!section) throw new Error(`no Buyer Terms clause "${id}"`);
  return [section.title, ...(section.paragraphs ?? []), ...(section.pending ?? [])].join(" ");
};

describe("Buyer Terms", () => {
  it("applies only to buyers and supplements the General Terms", () => {
    expect(buyerTerms.appliesTo).toEqual(["BUYER"]);
    expect(body.preamble.join(" ")).toMatch(/in addition to the General Terms of Service/i);
    expect(body.preamble.join(" ")).toMatch(/mandatory law prevails/i);
  });

  it("keeps the product price online and validated before the seller sees the order", () => {
    const text = clause("product-payment-online-only");
    expect(text).toMatch(/must be paid online/i);
    // Stated as the obligation the framework sets, never as a fact about the current build.
    expect(text).toMatch(/must validate and record successful payment/i);
    expect(text).not.toMatch(/The Platform validates/i);
    expect(text).toMatch(/before the order proceeds to the Seller/i);
  });

  it("never lets a delivery agent collect product money", () => {
    const text = clause("product-payment-online-only");
    expect(text).toMatch(/not authorised to collect the Product Price/i);
    expect(text).toMatch(/any deposit/i);
    // No support channel exists yet, so the clause may not send a Buyer to one.
    expect(text).not.toMatch(/report any request/i);
  });

  it("separates the cash delivery fee from the price and records no commission on it", () => {
    const text = clause("separate-cash-delivery-fee");
    expect(text).toMatch(/separate from the Product Price/i);
    expect(text).toMatch(/must be displayed to you before order confirmation/i);
    expect(text).toMatch(/in cash/i);
    expect(text).toMatch(/does not charge commission on that delivery fee/i);
    expect(text).toMatch(/agent retains the delivery fee collected/i);
    expect(text).toMatch(/must not pay additional unapproved amounts/i);
    // Fee recording is a framework intent, not a description of the current build.
    expect(text).toMatch(/expected and actual delivery-fee amounts/i);
    expect(text).toMatch(/does not describe the current build/i);
    // The open question stays open instead of being answered with a rule.
    expect(text).toMatch(/pending business decision/i);
  });

  it("offers both delivery models and limits live location disclosure", () => {
    const text = clause("delivery-choice-and-tracking");
    expect(text).toMatch(/Seller-Managed Delivery/i);
    expect(text).toMatch(/Independent Delivery/i);
    expect(text).toMatch(/limited to what is necessary for the active delivery/i);
    expect(text).toMatch(/privacy and location permissions/i);
  });

  it("protects a buyer who confirms a delivery", () => {
    const text = clause("inspection-and-receipt");
    expect(text).toMatch(/You should inspect the goods promptly/i);
    expect(text).toMatch(/does not waive mandatory consumer rights/i);
    expect(text).toMatch(/latent defects/i);
    // The reporting route belongs to a policy that is drafted but unapproved, so no channel is named.
    expect(text).toMatch(/Dispute Resolution Policy/i);
    expect(text).toMatch(/working draft that nothing may rely on/i);
    expect(text).toMatch(/no channel, address or response time/i);
  });

  it("keeps delivery display and location claims out of the present tense", () => {
    const text = clause("delivery-choice-and-tracking");
    expect(text).toMatch(/The Platform should display/i);
    expect(text).not.toMatch(/The Platform displays/i);
    expect(text).toMatch(/must be limited to what is necessary for the active delivery/i);
    expect(text).toMatch(/not described here/i);
  });

  it("routes refunds to the drafted policy without claiming it is approved", () => {
    const text = clause("cancellations-and-refunds");
    expect(text).toMatch(/Refund & Cancellation Policy/i);
    expect(text).toMatch(/original payment method/i);
    expect(text).toMatch(/not automatically refunded by SupplyHub/i);
    // The confirmed window, kept visibly separate from any statutory right.
    expect(text).toMatch(/fourteen \(14\) days after you receive the goods/i);
    expect(text).toMatch(/not a statutory entitlement/i);
    expect(text).toMatch(/does not reduce any longer, broader or non-waivable right/i);
    expect(text).toMatch(/drafted but unapproved/i);
    expect(text).toMatch(/no processing period, support channel or refund timeline/i);
  });

  it("titles the sixth clause with the framework's own wording", () => {
    const section = body.sections.find((entry) => entry.number === 6);
    if (!section) throw new Error("Buyer Terms has no clause 6");
    // Legal & Policy Framework v1.0, §II.6. The heading is quoted, not paraphrased.
    expect(section.title).toBe("Buyer cancellations and refunds");
    // The anchor keeps its published id so an already-circulated citation still resolves.
    expect(section.id).toBe("cancellations-and-refunds");
  });

  it("requires reviews to be genuine", () => {
    const text = clause("reviews-and-communications");
    expect(text).toMatch(/genuine experience/i);
    expect(text).toMatch(/knowingly false statements/i);
    expect(text).toMatch(/another person's personal data/i);
  });
});
