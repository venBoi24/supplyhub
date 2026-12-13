import type { LegalDocumentBody } from "./types";

/**
 * General Terms of Service — drafted from the approved framework §I (General Terms of Service),
 * with the defined terms from its Document Control page. Clause numbering follows the framework so
 * a reviewer can compare the two documents side by side.
 *
 * Nothing here states a commission rate, a company registration particular, a contact address, a
 * liability cap or a response deadline: the framework leaves each of those pending, and a pending
 * item is shown as pending rather than answered.
 */
export const termsOfServiceBody: LegalDocumentBody = {
  preamble: [
    "These General Terms of Service govern access to and use of the SupplyHub marketplace, including account creation, browsing, product listings, purchases, payments, delivery coordination, communications and support.",
    "The General Terms apply across the Platform. Role-specific agreements — the Buyer Terms, the Seller Agreement and the Delivery Partner Agreement — supplement them. Where provisions conflict, mandatory law prevails; otherwise the more specific role agreement governs the relevant role-specific activity.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. Mandatory rights under applicable law prevail over any inconsistent wording in this draft.",
    "The legal review and approval record for this document pack is unfilled: no reviewer, review date, approved version, outstanding condition, project-owner approval or publication date has been recorded. Until that record is completed, this document remains a working draft and must not be represented as a final legally approved policy pack.",
  ],
  definitions: [
    {
      term: "Platform",
      meaning: "the SupplyHub website, applications, interfaces and related services.",
    },
    {
      term: "SupplyHub",
      meaning:
        "the marketplace service operated by the project owner; the final legal operator identity remains pending.",
    },
    {
      term: "Buyer",
      meaning: "a person purchasing goods through the Platform.",
    },
    {
      term: "Seller",
      meaning: "a merchant or supplier listing and selling goods through the Platform.",
    },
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
      term: "Admin",
      meaning: "an authorised SupplyHub platform administrator.",
    },
  ],
  sections: [
    {
      id: "acceptance-and-scope",
      number: 1,
      title: "Acceptance and scope",
      paragraphs: [
        "By creating an account, selecting an acceptance control, or using a feature for which acceptance is required, you agree to the applicable terms presented to you at that time. Acceptance must be explicit and recorded.",
        "If you do not agree to the terms presented for the service you want, do not proceed with that service.",
      ],
      pending: [
        "SupplyHub does not yet record acceptances. The acceptance mechanism has been written into the application and its record design approved, but the storage change has not been applied and no document in this pack is published, so no acceptance shown anywhere in the application is currently captured, and nothing on this page is evidence that a person agreed to anything. The framework leaves acceptance records pending until the storage is deployed and the pack is approved for publication.",
      ],
    },
    {
      id: "eligibility-and-account-accuracy",
      number: 2,
      title: "Eligibility and account accuracy",
      paragraphs: [
        "You must be legally capable of entering into binding agreements and must provide accurate, current and complete registration information. Where a role or activity is legally restricted by age, licensing or other eligibility requirements, you must satisfy those requirements.",
        "You must update material account information, must not impersonate another person, and must not misrepresent authority to act for a business.",
      ],
    },
    {
      id: "account-security",
      number: 3,
      title: "Account security",
      paragraphs: [
        "You are responsible for safeguarding your credentials, using strong authentication where it is available, and promptly reporting a suspected account compromise. You must not share accounts or bypass role-based access controls.",
        "SupplyHub may apply proportionate security measures, verification, temporary restrictions or account recovery processes where reasonably necessary to protect users and the Platform.",
      ],
    },
    {
      id: "marketplace-role",
      number: 4,
      title: "Marketplace role",
      paragraphs: [
        "SupplyHub provides a digital marketplace and related coordination tools through which independent Sellers offer goods to Buyers and delivery options may be arranged. Unless a separate written agreement expressly says otherwise, SupplyHub is not the manufacturer of goods and does not become the Seller merely by displaying a listing or processing marketplace workflow.",
        "The identity of the Seller must be disclosed to the Buyer before order confirmation.",
      ],
    },
    {
      id: "product-information-and-availability",
      number: 5,
      title: "Product information and availability",
      paragraphs: [
        "Sellers are responsible for accurate descriptions, images, specifications, stock status, pricing, warranties and other legally required product disclosures. Product images and descriptions should represent the actual goods offered.",
        "SupplyHub may moderate or remove listings that are misleading, unlawful, unsafe, counterfeit, infringing or otherwise prohibited.",
      ],
    },
    {
      id: "orders-and-electronic-contracting",
      number: 6,
      title: "Orders and electronic contracting",
      paragraphs: [
        "Before placing an order, a Buyer must be able to review the order details, correct errors and withdraw before final submission. An order is subject to the checkout confirmation and payment-validation workflow displayed by the Platform.",
        "Electronic records and acceptance evidence may be retained as transaction records, subject to applicable law.",
      ],
    },
    {
      id: "platform-availability-and-changes",
      number: 7,
      title: "Platform availability and changes",
      paragraphs: [
        "SupplyHub may maintain, update, suspend or modify features for security, legal, operational or product reasons. Where practicable, material service interruptions or changes will be communicated.",
        "Nothing in this clause authorises the arbitrary deprivation of accrued statutory rights or of paid-for services.",
      ],
    },
    {
      id: "prohibited-conduct",
      number: 8,
      title: "Prohibited conduct",
      paragraphs: ["You must not:"],
      bullets: [
        "commit fraud, manipulate payments, place false orders, abuse chargebacks or misrepresent your identity;",
        "upload malware, attempt unauthorised access, scrape the Platform or disrupt its systems;",
        "list stolen, counterfeit, prohibited, unsafe or unlawfully supplied goods;",
        "harass, threaten or discriminate against others, post deceptive reviews, or misuse another person's personal data;",
        "attempt to route a Product Price payment through a Delivery Agent, or falsely record the collection of a Delivery Fee;",
        "circumvent verification, account restrictions, moderation or security controls.",
      ],
    },
    {
      id: "intellectual-property",
      number: 9,
      title: "Intellectual property",
      paragraphs: [
        "The Platform software, branding, interface, text and other SupplyHub-owned materials are protected by applicable intellectual-property laws. You receive a limited, revocable, non-exclusive right to use the Platform for its intended purpose.",
        "Sellers retain ownership of their lawful product content but grant SupplyHub a limited licence to host, reproduce, display and distribute that content as needed to operate, promote and support the relevant listings and orders. Sellers must have rights to all submitted content.",
      ],
    },
    {
      id: "suspension-and-termination",
      number: 10,
      title: "Suspension and termination",
      paragraphs: [
        "SupplyHub may restrict, suspend or terminate access where reasonably necessary for suspected fraud, legal non-compliance, security threats, repeated policy violations, failed verification, or the protection of users. Where appropriate, the affected user will be informed of the reason and the available review route.",
        "Termination does not extinguish payment, refund, privacy, dispute or other obligations and rights that accrued before termination.",
      ],
    },
    {
      id: "disclaimers-and-liability",
      number: 11,
      title: "Disclaimers and liability",
      paragraphs: [
        "The Platform is provided subject to applicable law and reasonable operational availability. SupplyHub does not guarantee uninterrupted access, error-free listings supplied by third parties, or the conduct of independent Sellers and Delivery Agents.",
        "Nothing in these Terms excludes liability that cannot lawfully be excluded, including mandatory consumer rights, fraud, wilful misconduct or other non-excludable liability.",
      ],
      pending: [
        "No limitation or cap of liability is stated in this draft. Any such clause must be reviewed and calibrated by Tanzanian counsel before publication.",
      ],
    },
    {
      id: "governing-law",
      number: 12,
      title: "Governing law",
      paragraphs: [
        "These Terms are intended to be governed by the laws applicable in the United Republic of Tanzania, subject to the territorial application of the relevant legislation and the jurisdiction of competent courts or authorities.",
      ],
      pending: [
        "The final governing-law and jurisdiction wording requires legal review, in particular for users or transactions connected with Zanzibar or other jurisdictions.",
      ],
    },
    {
      id: "contact-and-notices",
      number: 13,
      title: "Contact and notices",
      paragraphs: [
        "SupplyHub is under development and has not been registered with the Business Registration and Licensing Agency (BRELA), so nothing in these Terms presents SupplyHub as a registered company. The operator's legal name, registration number, legal status and registered or principal place of business will be inserted after official confirmation, and SupplyHub must publish a valid operator identity and working contact details before launch.",
        "The address designated for security reports is published in the Acceptable Use & Security Policy and is designated for security reports only: it is not a general support address or a legal-notice address.",
      ],
      pending: [
        "Official support and legal-notice contact details are pending confirmation and must be published before launch.",
      ],
    },
  ],
};
