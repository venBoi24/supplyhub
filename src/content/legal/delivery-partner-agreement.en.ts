import type { LegalDocumentBody } from "./types";

/**
 * Delivery Partner Agreement — drafted from the approved framework §IV (Delivery Partner Agreement).
 * It covers both delivery-agent models in one document, as the framework does, because the two models
 * share the fee-collection and proof-of-delivery rules and differ on onboarding and supervision.
 *
 * The framework's three confirmed money rules are carried verbatim in substance: an agent may collect
 * only the separately identified delivery fee, in cash; an agent may never collect product money; and
 * SupplyHub takes no commission from a delivery fee.
 */
export const deliveryPartnerAgreementBody: LegalDocumentBody = {
  preamble: [
    "This Delivery Partner Agreement applies in addition to the General Terms of Service to a person who carries out deliveries through SupplyHub, whether as a Seller-Managed Delivery Agent or as an Independent Delivery Agent. Where a provision here is more specific than the General Terms, it governs delivery activity; mandatory law prevails over both.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. Mandatory rights under applicable law prevail over any inconsistent wording in this draft.",
    "The legal review and approval record for this document pack is unfilled: no reviewer, review date, approved version, outstanding condition, project-owner approval or publication date has been recorded. Until that record is completed, this document remains a working draft and must not be represented as a final legally approved policy pack.",
  ],
  definitions: [
    {
      term: "Delivery Agent",
      meaning: "either a Seller-Managed Delivery Agent or an Independent Delivery Agent.",
    },
    {
      term: "Seller-Managed Delivery Agent",
      meaning: "a delivery person invited or created by a Seller and associated with that Seller.",
    },
    {
      term: "Independent Delivery Agent",
      meaning:
        "a delivery person who registers with SupplyHub, completes verification and receives Admin approval.",
    },
    {
      term: "Product Price",
      meaning: "the amount charged for goods, excluding the separately displayed Delivery Fee.",
    },
    {
      term: "Delivery Fee",
      meaning: "the amount payable for delivery, separately from the Product Price.",
    },
    {
      term: "Proof of delivery",
      meaning:
        "the evidence the Platform accepts that a delivery was completed, such as a delivery code, recipient confirmation, photograph or signature.",
    },
    {
      term: "Admin",
      meaning: "an authorised SupplyHub platform administrator.",
    },
  ],
  sections: [
    {
      id: "two-delivery-agent-models",
      number: 1,
      title: "Two delivery-agent models",
      paragraphs: [
        "SupplyHub supports two distinct models. A Seller-Managed Delivery Agent is invited or created by a Seller, is associated with that Seller and receives delivery assignments from that Seller. An Independent Delivery Agent self-registers with SupplyHub, completes the required verification and obtains Admin approval before operating independently.",
        "The clauses below apply to both models unless a clause says otherwise.",
      ],
    },
    {
      id: "independent-agent-onboarding",
      number: 2,
      title: "Independent Delivery Agent onboarding",
      paragraphs: [
        "An Independent Delivery Agent must provide accurate identity, contact, vehicle and other requested information; submit genuine verification documents; satisfy applicable legal and safety requirements; and obtain Admin approval before operating.",
        "Approval may be suspended or withdrawn for fraud, safety concerns, expired documents, serious complaints or policy violations, subject to applicable law and review.",
      ],
      pending: [
        "The verification document list, the approval criteria and any vehicle or insurance evidence required at onboarding are not fixed in this draft.",
      ],
    },
    {
      id: "seller-managed-agent-relationship",
      number: 3,
      title: "Seller-Managed Agent relationship",
      paragraphs: [
        "The Seller is responsible for inviting, managing and setting the compensation arrangement for its Seller-Managed Agent. SupplyHub provides platform tools and may apply safety, identity, access and conduct requirements.",
        "The precise legal relationship between the Seller and the agent must be documented separately by the Seller and reviewed for employment, tax, insurance and other legal implications. This Agreement does not automatically classify an agent as an employee or as an independent contractor.",
      ],
      pending: [
        "The legal classification of a Delivery Agent is an open item in the framework's register and requires legal review before it is stated in these terms.",
      ],
    },
    {
      id: "assignments-and-dispatch",
      number: 4,
      title: "Assignments and dispatch",
      paragraphs: [
        "Independent Agents may set availability and receive delivery requests through the dispatch workflow, and may accept or decline an offered assignment. Seller-Managed Agents see the deliveries assigned by their associated Seller.",
        "You must not accept an assignment you cannot reasonably complete, and you must promptly report a delay, an accident, an inability to deliver, parcel damage or another exception.",
      ],
      pending: [
        "The dispatch rules, the availability model and any assignment limits are product decisions this draft does not describe.",
      ],
    },
    {
      id: "delivery-fee-collection",
      number: 5,
      title: "Delivery-fee collection",
      paragraphs: [
        "You may collect only the separately identified delivery fee from the Buyer, in cash, under the current business model. You are strictly prohibited from collecting the Product Price, a product deposit, or any other product-purchase money. You must not demand unapproved additional charges.",
        "An Independent Delivery Agent retains 100% of the delivery fee collected. A Seller-Managed Agent also collects and retains the delivery fee under the current model, while the Seller manages that agent's compensation arrangement. SupplyHub takes no commission from delivery fees.",
        "In both models you are engaged and paid on the Seller's side of the transaction, not by SupplyHub: SupplyHub is not your engager for the delivery of a Seller's order and pays you nothing out of the product payment it collects.",
        "The Platform may record the expected fee, the actual amount collected, the collection status, timestamps and confirmations, for audit and dispute resolution.",
      ],
      pending: [
        "How a delivery fee is calculated, and who sets it, is a pending business decision recorded in the framework's open-decisions register.",
        "Fee collection records are part of the framework's intended design. This draft does not describe what the current build records.",
      ],
    },
    {
      id: "proof-of-delivery",
      number: 6,
      title: "Proof of delivery",
      paragraphs: [
        "You must follow the Platform's proof-of-delivery process, which may include a delivery code, recipient confirmation, photograph, signature or other evidence.",
        "Evidence must be genuine, relevant to the assigned delivery, and captured only for the delivery purpose. You must not fabricate proof, reuse another delivery's evidence, or disclose it publicly.",
      ],
    },
    {
      id: "safety-and-conduct",
      number: 7,
      title: "Safety and conduct",
      paragraphs: ["You must:"],
      bullets: [
        "handle parcels with reasonable care and follow applicable traffic, road-safety and transport laws;",
        "not knowingly carry prohibited or unlawful goods;",
        "not harass, threaten, discriminate against or exploit Buyers, Sellers or other agents;",
        "not disclose a Buyer's address, phone number or delivery information except as needed for the assigned delivery;",
        "not share account credentials or allow another person to operate your account;",
        "not falsify availability, location, pickup, delivery, cash collection or proof records.",
      ],
    },
    {
      id: "location-and-privacy",
      number: 8,
      title: "Location and privacy",
      paragraphs: [
        "Location information may be processed only where you have been informed and the required permission or another lawful basis exists. Location collection must be limited to the periods and purposes that are operationally necessary.",
        "Buyers should not receive continuous location data unrelated to their active shipment, and you must not track a Buyer or a Seller outside legitimate delivery needs.",
      ],
      pending: [
        "What the current build collects, shares or displays is not described here. Location handling must be reviewed against Tanzanian data-protection law before publication.",
      ],
    },
    {
      id: "failed-deliveries-and-disputes",
      number: 9,
      title: "Failed deliveries and disputes",
      paragraphs: [
        "You must record a failed delivery attempt, recipient unavailability, an incorrect address, a refusal, damage, a safety incident or a cash-fee discrepancy through the available workflow, cooperate with a reasonable investigation, and preserve relevant evidence.",
        "You must not resolve a dispute by threatening a Buyer or by withholding unrelated property.",
      ],
      pending: [
        "The route a fee dispute takes is described in the Dispute Resolution Policy. Support contact details and response times are not established in this draft.",
      ],
    },
    {
      id: "earnings-tax-and-insurance",
      number: 10,
      title: "Earnings, tax and insurance",
      paragraphs: [
        "Independent Agents are responsible for understanding and meeting applicable tax, licensing, insurance and vehicle requirements.",
        "Your entitlement to the delivery fee is subject to the agreed delivery service being performed and to any lawful adjustment for a disputed or failed delivery. SupplyHub does not promise a minimum volume of assignments or income.",
      ],
      pending: [
        "Insurance and delivery-safety requirements are pending in the framework's register and must be defined before launch.",
      ],
    },
    {
      id: "agent-suspension-and-termination",
      number: 11,
      title: "Suspension and termination",
      paragraphs: [
        "Access may be restricted for failed verification, unsafe conduct, fraud, falsified delivery records, unauthorised collection of product money, a serious privacy breach, or repeated service failures.",
        "Where practicable, you will be told the reason and given a review route. An outstanding fee dispute is handled separately from an account access decision.",
      ],
      pending: [
        "The notice period and the review procedure for an access restriction are not fixed in this draft.",
      ],
    },
  ],
};
