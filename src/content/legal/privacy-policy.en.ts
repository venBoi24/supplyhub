import type { LegalDocumentBody } from "./types";

/**
 * Privacy Policy — drafted from the approved framework §V (Privacy Policy).
 *
 * The framework is explicit that this notice has to be finalised against the actual data flows, the
 * hosting arrangements, the vendors and the legal operator. Every clause below therefore states the
 * rule the framework sets and marks what cannot be stated yet: no provider, retention period,
 * contact address or lawful-basis mapping is invented here.
 */
export const privacyPolicyBody: LegalDocumentBody = {
  preamble: [
    "This Privacy Policy explains how SupplyHub proposes to collect, use, disclose, store and protect personal data when people browse the Platform, create accounts, buy or sell goods, deliver orders, contact support or otherwise interact with the service. It supplements the General Terms of Service and applies to Buyers, Sellers and Delivery Agents.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. Mandatory rights under applicable law prevail over any inconsistent wording in this draft.",
    "The legal review and approval record for this document pack is unfilled: no reviewer, review date, approved version, outstanding condition, project-owner approval or publication date has been recorded. Until that record is completed, this document remains a working draft and must not be represented as a final legally approved policy pack.",
  ],
  definitions: [
    {
      term: "Personal data",
      meaning: "information relating to an identified or identifiable natural person.",
    },
    {
      term: "Processing",
      meaning:
        "any operation performed on personal data, including collection, storage, use, disclosure and deletion.",
    },
    {
      term: "Data subject",
      meaning: "the individual to whom the personal data relates.",
    },
    {
      term: "Lawful basis",
      meaning:
        "a ground recognised by applicable Tanzanian data-protection law that permits a specific processing purpose.",
    },
    {
      term: "Admin",
      meaning: "an authorised SupplyHub platform administrator.",
    },
  ],
  sections: [
    {
      id: "purpose-and-scope",
      number: 1,
      title: "Purpose and scope",
      paragraphs: [
        "This Policy covers the personal data SupplyHub processes when people browse the Platform, create accounts, buy or sell goods, deliver orders, contact support or otherwise use the service. It does not cover a service reached through a third-party link that is outside SupplyHub's control.",
        "The notice must be finalised against the actual data flows, hosting arrangements, vendors and legal operator before it is published.",
      ],
      pending: [
        "The operator's legal identity is not confirmed, so this draft cannot name the data controller responsible under Tanzanian data-protection law.",
      ],
    },
    {
      id: "data-categories",
      number: 2,
      title: "Data categories",
      paragraphs: ["SupplyHub proposes to process the following categories of personal data:"],
      bullets: [
        "Identity and account data: name, account identifier, role, contact details and authentication-related records.",
        "Business and verification data: business details, shop information, and licence or identity documents where they are required for verification.",
        "Transaction data: orders, products, prices, payment status, refunds, payout references and delivery-fee records.",
        "Delivery data: pickup and drop-off details, assignment history, proof of delivery, and limited location data where it is enabled and lawfully collected.",
        "Communications: support requests, complaints, reviews and correspondence.",
        "Technical data: device and browser information, logs, security events and cookie or storage data, subject to the pending technical audit.",
      ],
      pending: [
        "The technical data category depends on the cookie and storage audit recorded in the Cookie & Similar Technologies Policy and is not confirmed by this draft.",
      ],
    },
    {
      id: "purposes-and-lawful-basis",
      number: 3,
      title: "Purposes and lawful basis",
      paragraphs: [
        "Personal data may be processed to create and administer accounts, verify users, operate marketplace transactions, arrange delivery, process payments and refunds, prevent fraud, secure the Platform, provide support, comply with legal obligations and defend legal claims.",
        "The final published notice must map each purpose to the applicable lawful basis under Tanzanian data-protection law. Consent must be used where it is legally required and must be specific, informed and withdrawable; it must not be treated as a blanket basis for all processing.",
      ],
      pending: [
        "The purpose-to-lawful-basis mapping has not been produced, so this draft states purposes without asserting a lawful basis for any of them.",
      ],
    },
    {
      id: "data-sharing",
      number: 4,
      title: "Data sharing",
      paragraphs: [
        "Data may be shared on a need-to-know basis with the relevant Buyer, Seller or Delivery Agent to fulfil an order; with a payment provider to process transactions; with hosting, security, analytics or support providers where they are actually used; and with competent authorities where it is legally required.",
        "The final published policy must identify material service providers and international data transfers after the technical and vendor audit. SupplyHub must not claim to use a provider that has not been verified.",
      ],
      pending: [
        "No processor, vendor or payment provider is named in this draft. The hosting and vendor list must be verified against the deployment before it can be published.",
      ],
    },
    {
      id: "data-minimisation-and-security",
      number: 5,
      title: "Data minimisation and security",
      paragraphs: [
        "SupplyHub should collect only the data reasonably necessary for the stated purposes, restrict access by role, protect sensitive documents, encrypt data in transit and at rest where that is supported, maintain audit logs, secure backups, and apply retention and deletion controls. Identity documents, credentials, payment data and precise location data require heightened protection.",
        "Payment card details should be handled by appropriately qualified payment providers rather than stored by SupplyHub, unless a compliant architecture and a lawful basis are confirmed.",
      ],
      pending: [
        "The security controls actually implemented have not been assessed against this clause. Nothing here certifies that a control is in place.",
      ],
    },
    {
      id: "retention",
      number: 6,
      title: "Retention",
      paragraphs: [
        "Personal data should be retained only for as long as necessary for the relevant purpose, for legal obligations, dispute handling, accounting and security.",
        "Exact retention periods must be established in a documented retention schedule after legal and operational review. This draft does not invent fixed retention periods.",
      ],
      pending: [
        "The retention schedule and the data map are open items in the framework's register and are not set in this draft.",
      ],
    },
    {
      id: "data-subject-rights",
      number: 7,
      title: "Data-subject rights",
      paragraphs: [
        "Subject to applicable law, individuals may have rights to request access, correction, deletion, restriction, objection, portability or another remedy.",
        "Requests should be directed to the privacy contact once one is designated. SupplyHub must verify the requester's identity proportionately and respond within the time limits the law sets.",
      ],
      pending: [
        "No privacy contact and no request window is fixed in this draft: nothing here names a channel, an address or a response time.",
      ],
    },
    {
      id: "children",
      number: 8,
      title: "Children",
      paragraphs: [
        "SupplyHub is not intended for use by children where they cannot lawfully enter the relevant transaction. The Platform should not knowingly collect a child's personal data except where the law permits it and appropriate safeguards are in place.",
      ],
      pending: [
        "Age and eligibility controls must be confirmed during product design and legal review; this draft states no minimum age.",
      ],
    },
    {
      id: "personal-data-incidents",
      number: 9,
      title: "Personal-data incidents",
      paragraphs: [
        "SupplyHub must maintain an incident-response process for suspected loss, unauthorised access, disclosure, alteration or destruction of personal data. The process must assess the impact, contain the incident, preserve evidence, notify regulators and affected individuals where the law requires it, and document the remediation.",
      ],
      pending: [
        "No incident-response process has been documented, and the notification authority and deadline must be confirmed with Tanzanian counsel rather than assumed here.",
      ],
    },
    {
      id: "cross-border-processing",
      number: 10,
      title: "Cross-border processing",
      paragraphs: [
        "Where personal data is stored, accessed or transferred outside Tanzania, SupplyHub must identify the destination, the recipient, the purpose, the safeguards, and any approval or transfer requirement under the Personal Data Protection Act and its regulations, before launch.",
      ],
      pending: [
        "The hosting region and any transfer mechanism have not been verified against the running deployment, so this draft does not state whether data leaves Tanzania.",
      ],
    },
    {
      id: "privacy-contact",
      number: 11,
      title: "Privacy contact",
      paragraphs: [
        "A dedicated privacy contact and, where required, data-protection officer details must be designated before launch.",
        "The address designated for security reports is not automatically the privacy contact, and this draft does not designate it as one.",
      ],
      pending: [
        "Whether a data-protection officer is legally required, and who the privacy contact will be, are open items in the framework's register.",
      ],
    },
  ],
};
