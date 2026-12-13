import type { LegalDocumentBody } from "./types";

/**
 * Dispute Resolution Policy — drafted from the approved framework §VIII.
 *
 * The framework is deliberate here: internal support is not mandatory arbitration, an Admin decision is
 * not a court, and no service level may be invented before the operator's capacity is known. Each of
 * those three limits is carried into the text rather than summarised away.
 */
export const disputeResolutionPolicyBody: LegalDocumentBody = {
  preamble: [
    "This Dispute Resolution Policy describes how a complaint about an order, a delivery or an account is intended to be handled on SupplyHub. It supplements the General Terms of Service and applies to Buyers, Sellers and Delivery Agents; mandatory law prevails over this Policy.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. Mandatory rights under applicable law prevail over any inconsistent wording in this draft.",
    "The legal review and approval record for this document pack is unfilled: no reviewer, review date, approved version, outstanding condition, project-owner approval or publication date has been recorded. Until that record is completed, this document remains a working draft and must not be represented as a final legally approved policy pack.",
  ],
  definitions: [
    {
      term: "Complainant",
      meaning: "the Buyer, Seller or Delivery Agent who submits a complaint.",
    },
    {
      term: "Affected party",
      meaning: "any other participant whose order, delivery or account the complaint concerns.",
    },
    {
      term: "Admin",
      meaning: "an authorised SupplyHub platform administrator.",
    },
  ],
  sections: [
    {
      id: "first-line-support",
      number: 1,
      title: "First-line support",
      paragraphs: [
        "A complaint should first be submitted through the SupplyHub support channel once the official support route is published. The complaint should include the order or account reference, the issue, the outcome you are asking for, and the relevant evidence.",
      ],
      pending: [
        "No support channel is published in this draft, so this Policy names no address, form or telephone route. The support contact and its operating hours are open items in the framework's register.",
      ],
    },
    {
      id: "evidence-and-response",
      number: 2,
      title: "Evidence and response",
      paragraphs: [
        "Support may gather order records, payment status, delivery events, proof of delivery, communications and other relevant information.",
        "Each affected party should be given a reasonable opportunity to respond, subject to privacy, safety and fraud-prevention constraints.",
      ],
    },
    {
      id: "internal-decision",
      number: 3,
      title: "Internal decision",
      paragraphs: [
        "An authorised Admin may make an internal operational decision, record the evidence considered, and provide a reasoned outcome. The decision may include a correction to a platform record, a refund workflow, an account action, or a referral to another process.",
        "An Admin decision must be consistent with applicable law and does not replace a court or a regulator.",
      ],
    },
    {
      id: "escalation-and-external-rights",
      number: 4,
      title: "Escalation and external rights",
      paragraphs: [
        "If a dispute is not resolved internally, each party retains the right to approach a competent regulator, a consumer-protection body, a tribunal or a court.",
        "Internal support is not mandatory arbitration and it does not waive a statutory right. No clause in this pack requires a party to give up access to a court or a consumer authority.",
      ],
    },
    {
      id: "timelines",
      number: 5,
      title: "Timelines",
      paragraphs: [
        "Acknowledgement and resolution service-level targets are pending until SupplyHub's support capacity and operating hours are established.",
        "Before launch, the operator must publish realistic timelines and escalation contacts rather than invent a service guarantee.",
      ],
      pending: [
        "This draft states no acknowledgement window and no resolution window; neither timeline has been set.",
      ],
    },
    {
      id: "records-and-confidentiality",
      number: 6,
      title: "Records and confidentiality",
      paragraphs: [
        "Dispute records should be access-controlled and retained under an approved retention schedule. Only the information necessary to resolve the matter should be shared with the participants.",
      ],
      pending: [
        "The retention schedule has not been produced, so no dispute-record retention period is stated.",
      ],
    },
  ],
};
