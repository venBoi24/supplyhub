import "server-only";

import { acceptableUseSecurityPolicyBody } from "./acceptable-use-security-policy.en";
import { buyerTermsBody } from "./buyer-terms.en";
import { deliveryPartnerAgreementBody } from "./delivery-partner-agreement.en";
import { disputeResolutionPolicyBody } from "./dispute-resolution-policy.en";
import { documentFingerprint } from "./fingerprint";
import { privacyPolicyBody } from "./privacy-policy.en";
import { refundCancellationPolicyBody } from "./refund-cancellation-policy.en";
import { sellerAgreementBody } from "./seller-agreement.en";
import { termsOfServiceBody } from "./terms-of-service.en";
import type { LegalActorRole, LegalDocument, LegalDocumentBody } from "./types";

/**
 * The one place that says which legal documents exist, which version each is on, and which of them
 * may be shown as a link. Approval state lives here rather than in a page: `PUBLISHED` is only set
 * once the framework's §XIII review record is completed, and nothing in the application sets it.
 */

const PREPARED_ON = "2026-12-10";

interface DraftedDocument {
  code: string;
  slug: string;
  title: string;
  /** Dictionary key for the short link label; a navigation list never links to an untranslated name. */
  labelKey: string;
  summary: string;
  source: string;
  appliesTo: readonly LegalActorRole[];
  body: LegalDocumentBody;
  /** Other documents in the pack a reader of this one has to be able to reach. */
  related: readonly string[];
}

const drafted: readonly DraftedDocument[] = [
  {
    code: "TERMS_OF_SERVICE",
    slug: "terms-of-service",
    title: "General Terms of Service",
    labelKey: "footer.legalTerms",
    summary:
      "The rules that apply to everyone using SupplyHub: accounts, listings, orders, conduct, suspension and the marketplace's role.",
    source: "Legal & Policy Framework v1.0, §I",
    appliesTo: ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    body: termsOfServiceBody,
    related: [
      "buyer-terms",
      "seller-agreement",
      "delivery-partner-agreement",
      "privacy-policy",
      "acceptable-use-security-policy",
    ],
  },
  {
    code: "BUYER_TERMS",
    slug: "buyer-terms",
    title: "Buyer Terms",
    labelKey: "footer.legalBuyerTerms",
    summary:
      "How buying works: online product payment, the separate cash delivery fee, delivery choice, inspection, the refund outline and reviews.",
    source: "Legal & Policy Framework v1.0, §II",
    appliesTo: ["BUYER"],
    body: buyerTermsBody,
    related: [
      "terms-of-service",
      "refund-cancellation-policy",
      "dispute-resolution-policy",
      "privacy-policy",
    ],
  },
  {
    code: "SELLER_AGREEMENT",
    slug: "seller-agreement",
    title: "Seller Agreement",
    labelKey: "footer.legalSellerAgreement",
    summary:
      "How selling works: verification, listings and compliance, fulfilment, product payment and commission, delivery arrangements, payouts and records.",
    source: "Legal & Policy Framework v1.0, §III",
    appliesTo: ["SELLER"],
    body: sellerAgreementBody,
    related: [
      "terms-of-service",
      "delivery-partner-agreement",
      "refund-cancellation-policy",
      "dispute-resolution-policy",
    ],
  },
  {
    code: "DELIVERY_PARTNER_AGREEMENT",
    slug: "delivery-partner-agreement",
    title: "Delivery Partner Agreement",
    labelKey: "footer.legalDeliveryPartner",
    summary:
      "How delivering works for both agent models: onboarding, assignments, cash delivery-fee collection, proof of delivery, conduct, location handling and earnings.",
    source: "Legal & Policy Framework v1.0, §IV",
    appliesTo: ["SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    body: deliveryPartnerAgreementBody,
    related: [
      "terms-of-service",
      "seller-agreement",
      "privacy-policy",
      "dispute-resolution-policy",
    ],
  },
  {
    code: "PRIVACY_POLICY",
    slug: "privacy-policy",
    title: "Privacy Policy",
    labelKey: "footer.legalPrivacy",
    summary:
      "What personal data the Platform proposes to process, why, who it reaches, how long it is kept, and the rights and contacts that are still to be settled.",
    source: "Legal & Policy Framework v1.0, §V",
    appliesTo: ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    body: privacyPolicyBody,
    related: ["terms-of-service", "dispute-resolution-policy"],
  },
  {
    code: "REFUND_CANCELLATION_POLICY",
    slug: "refund-cancellation-policy",
    title: "Refund & Cancellation Policy",
    labelKey: "footer.legalRefunds",
    summary:
      "The request window, the eligible reasons, who decides a refund, how the money goes back, and how a cash delivery fee is treated.",
    source: "Legal & Policy Framework v1.0, §VI",
    appliesTo: ["BUYER"],
    body: refundCancellationPolicyBody,
    related: ["buyer-terms", "dispute-resolution-policy", "seller-agreement"],
  },
  {
    code: "ACCEPTABLE_USE_SECURITY_POLICY",
    slug: "acceptable-use-security-policy",
    title: "Acceptable Use & Security Policy",
    labelKey: "footer.legalAcceptableUse",
    summary:
      "What the Platform may be used for, the written authorisation security testing needs, how to report a vulnerability, and the duties each account carries.",
    source: "Legal & Policy Framework v1.0, §VII",
    appliesTo: ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    body: acceptableUseSecurityPolicyBody,
    related: ["terms-of-service", "privacy-policy", "dispute-resolution-policy"],
  },
  {
    code: "DISPUTE_RESOLUTION_POLICY",
    slug: "dispute-resolution-policy",
    title: "Dispute Resolution Policy",
    labelKey: "footer.legalDisputes",
    summary:
      "How a complaint is raised and decided internally, what evidence is used, and the rights that stay with a court or a regulator.",
    source: "Legal & Policy Framework v1.0, §VIII",
    appliesTo: ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    body: disputeResolutionPolicyBody,
    related: ["refund-cancellation-policy", "terms-of-service", "acceptable-use-security-policy"],
  },
];

/**
 * Documents the framework defines but this pack has not drafted. They are listed so the Legal
 * Center describes the real pack instead of implying the drafted documents are the whole of it,
 * and so a later phase replaces an entry rather than inventing one.
 */
export interface UpcomingLegalDocument {
  code: string;
  title: string;
  source: string;
  appliesTo: readonly LegalActorRole[];
  /** Shown on the index: why the document is absent, and what has to happen first. */
  blocker: string;
}

export const upcomingLegalDocuments: readonly UpcomingLegalDocument[] = [
  {
    code: "ACCEPTANCE_AND_VERSIONING_RECORDS",
    title: "Legal Document Acceptance, Versioning & Records",
    source: "Legal & Policy Framework v1.0, §IX",
    appliesTo: ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    blocker:
      "Not yet drafted. No acceptance is recorded anywhere in the application today: the record mechanism is written into the service layer and its database guardrails are prepared but not applied, and every document in this pack is still an unpublished draft.",
  },
  {
    code: "COOKIE_POLICY",
    title: "Cookie & Similar Technologies Policy",
    source: "Legal & Policy Framework v1.0, §X",
    appliesTo: ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    blocker:
      "Not yet published. The cookie and browser-storage audit has been carried out and reported, and the policy is held back until those findings and the consent questions they raise have been reviewed and approved.",
  },
];

export interface PublishedLegalDocument extends LegalDocument {
  labelKey: string;
  body: LegalDocumentBody;
  fingerprint: string;
  related: readonly string[];
}

export const legalDocuments: readonly PublishedLegalDocument[] = drafted.map(
  (document): PublishedLegalDocument => ({
    ...document,
    version: "1.0",
    // Every document stays a draft until the framework's legal-review record is completed (§XIII).
    status: "DRAFT_UNPUBLISHED",
    preparedOn: PREPARED_ON,
    // The framework assigns the effective date after review and publication, so there is none to show.
    effectiveFrom: null,
    fingerprint: documentFingerprint(document.body),
  }),
);

export function findLegalDocument(slug: string): PublishedLegalDocument | undefined {
  return legalDocuments.find((document) => document.slug === slug);
}

/** Documents a reader of this one should be able to reach. An unknown slug is silently dropped. */
export function relatedLegalDocuments(
  legalDocument: PublishedLegalDocument,
): readonly PublishedLegalDocument[] {
  return legalDocument.related
    .map((slug) => findLegalDocument(slug))
    .filter((entry): entry is PublishedLegalDocument => Boolean(entry));
}

/** A short, human-checkable prefix of the fingerprint, for showing on the page. */
export function fingerprintLabel(fingerprint: string): string {
  return fingerprint.slice(0, 12);
}
