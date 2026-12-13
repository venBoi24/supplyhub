import type { LegalDocumentBody } from "./types";

/**
 * Seller Agreement — drafted from the approved framework §III (Seller Agreement). Clause numbering
 * follows the framework so a reviewer can compare the two documents side by side.
 *
 * The framework states the seller's obligations; it does not state a commission rate, a payout
 * schedule or a payment-provider mechanic, so none of those appear here as settled rules. Anything
 * the platform has not built yet is written as an obligation of the Platform, never as a fact about
 * the current build.
 */
export const sellerAgreementBody: LegalDocumentBody = {
  preamble: [
    "This Seller Agreement applies in addition to the General Terms of Service to a merchant or supplier who lists and sells goods through SupplyHub. Where a provision here is more specific than the General Terms, it governs selling activity; mandatory law prevails over both.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. Mandatory rights under applicable law prevail over any inconsistent wording in this draft.",
    "The legal review and approval record for this document pack is unfilled: no reviewer, review date, approved version, outstanding condition, project-owner approval or publication date has been recorded. Until that record is completed, this document remains a working draft and must not be represented as a final legally approved policy pack.",
  ],
  definitions: [
    {
      term: "Seller",
      meaning: "a merchant or supplier listing and selling goods through the Platform.",
    },
    {
      term: "Buyer",
      meaning: "a person purchasing goods through the Platform.",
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
      term: "Seller-Managed Delivery Agent",
      meaning: "a delivery person invited or created by a Seller and associated with that Seller.",
    },
    {
      term: "Independent Delivery Agent",
      meaning:
        "a delivery person who registers with SupplyHub, completes verification and receives Admin approval.",
    },
    {
      term: "Admin",
      meaning: "an authorised SupplyHub platform administrator.",
    },
  ],
  sections: [
    {
      id: "seller-eligibility-and-verification",
      number: 1,
      title: "Seller eligibility and verification",
      paragraphs: [
        "You must provide accurate identity and business information, contact details, product categories and any licences or permits required for the goods or the business. Where verification documents are requested, you must submit genuine, current and readable documents.",
        "Seller onboarding and the ability to list or sell may be subject to Admin review and approval.",
      ],
      pending: [
        "The verification document set, the approval criteria and the review period are product decisions this draft does not fix.",
      ],
    },
    {
      id: "seller-account-and-authority",
      number: 2,
      title: "Seller account and authority",
      paragraphs: [
        "The person opening a Seller account confirms that they are authorised to act for the relevant business, where applicable.",
        "You are responsible for the actions taken through your account and for keeping your business, shop, contact and payout information accurate.",
      ],
    },
    {
      id: "product-listings-and-legal-compliance",
      number: 3,
      title: "Product listings and legal compliance",
      paragraphs: [
        "You are solely responsible for lawful sourcing, authenticity, safety, quality, labelling, product descriptions, stock, pricing, warranties, after-sales obligations and required disclosures. You must not list prohibited, counterfeit, stolen, recalled or unlawfully restricted products.",
        "You must promptly correct an inaccurate listing and must notify SupplyHub of a product safety or compliance issue.",
      ],
    },
    {
      id: "orders-and-fulfilment",
      number: 4,
      title: "Orders and fulfilment",
      paragraphs: [
        "You must monitor incoming orders, maintain stock accuracy, accept or reject orders through the approved workflow, prepare goods accurately and fulfil an accepted order within the time communicated to the Buyer.",
        "You must not mark an order as shipped or delivered unless the relevant event has occurred and is supported by the Platform's process.",
      ],
    },
    {
      id: "product-payment-and-commission",
      number: 5,
      title: "Product payment and commission",
      paragraphs: [
        "Buyers pay the Product Price online through SupplyHub. You must not ask a Buyer to pay the Product Price directly to a Delivery Agent, or outside the approved payment workflow, for an order placed through the Platform.",
        "The Platform must validate the payment, record the transaction and calculate SupplyHub's commission on successful product sales.",
        "Seller payout is due after the order is confirmed Delivered, subject to reconciliation, refunds, disputes, chargebacks, payment-provider settlement and any lawful adjustments. This Agreement does not represent that SupplyHub holds funds in escrow or has regulated custody authority.",
      ],
      pending: [
        "No commission percentage or fee schedule is stated in this draft. The rate is an open commercial decision and must be published in a separate approved commercial schedule before it binds a Seller.",
        "The payout execution schedule, payment-provider mechanics, reserves and the treatment of failed or reversed transactions are not set here and must be documented before launch.",
      ],
    },
    {
      id: "delivery-arrangements",
      number: 6,
      title: "Delivery arrangements",
      paragraphs: [
        "You may use a Seller-Managed Delivery Agent or an available Independent Delivery Agent, subject to the Platform's supported workflow. You are responsible for selecting and managing your own Seller-Managed Agent and for the compensation arrangement you agree with that person.",
        "You must provide accurate parcel details, pickup readiness and handover evidence.",
        "Where a Seller-Managed Agent is used, you manage the relationship and the compensation arrangement. The agent collects the delivery fee from the Buyer and retains the fee collected under the agreed arrangement. SupplyHub takes no commission on delivery fees.",
        "The Delivery Agent is engaged and paid on the Seller's side of the transaction in both delivery models, and not by SupplyHub.",
      ],
      pending: [
        "How a Seller compensates an Independent Delivery Agent, and who sets the delivery fee, is a pending business decision recorded in the framework's open-decisions register. This draft states only that the fee is separate from the Product Price and is collected in cash by the assigned agent.",
      ],
    },
    {
      id: "seller-obligations-concerning-delivery-fees",
      number: 7,
      title: "Seller obligations concerning delivery fees",
      paragraphs: [
        "You must not include the Product Price in the delivery fee, and you must not instruct an agent to collect product money.",
        "The delivery fee must be separately identified and communicated. Any discrepancy between the expected and the actual fee collection must be reported and handled through the Platform's dispute process.",
      ],
      pending: [
        "The dispute route is described in the Dispute Resolution Policy. Support contact details and response times are not established in this draft.",
      ],
    },
    {
      id: "returns-refunds-and-customer-support",
      number: 8,
      title: "Returns, refunds and customer support",
      paragraphs: [
        "You must cooperate with return, replacement, refund, warranty and complaint processes and comply with mandatory consumer law. You must not obstruct a lawful cancellation or refund.",
        "Where a product is defective, damaged, incorrect, counterfeit or materially misdescribed, you must provide the remedy required by law and by the Platform policy.",
        "A refund request is approved or rejected by an authorised Admin under the Refund & Cancellation Policy. This Agreement gives you no separate authority to approve or refuse a refund.",
      ],
      pending: [
        "The refund workflow a Seller is expected to cooperate with is described in the Refund & Cancellation Policy, which is still being drafted for review, so this clause states no channel and no response time.",
      ],
    },
    {
      id: "seller-payouts-and-records",
      number: 9,
      title: "Seller payouts and records",
      paragraphs: [
        "You must maintain accurate payout details and promptly report a suspected unauthorised change to them.",
        "SupplyHub may delay a payout where reasonably necessary to verify a transaction, investigate fraud, reconcile a refund, or comply with law or a payment-provider requirement. Any hold must be proportionate, documented and handled consistently with applicable law.",
      ],
    },
    {
      id: "seller-content-and-intellectual-property",
      number: 10,
      title: "Seller content and intellectual property",
      paragraphs: [
        "You warrant that you hold the rights needed to use the product images, descriptions, logos and other materials you upload.",
        "You grant SupplyHub a non-exclusive licence to use those materials to operate and promote your listings and transactions while the content remains on the Platform, subject to removal obligations and applicable law.",
      ],
    },
    {
      id: "audit-suspension-and-termination",
      number: 11,
      title: "Audit, suspension and termination",
      paragraphs: [
        "SupplyHub may review listings, verification records, order performance, complaints and transaction records.",
        "Serious or repeated violations may result in listing removal, order restrictions, payout review, suspension or termination, subject to applicable law and reasonable review procedures.",
      ],
      pending: [
        "The review route and the notice period for a payout hold or an account action are not fixed in this draft.",
      ],
    },
    {
      id: "seller-indemnity",
      number: 12,
      title: "Seller indemnity",
      paragraphs: [
        "You may be responsible for losses directly caused by your breach, by unlawful products, by infringement, by fraud or by negligent fulfilment, to the extent permitted by law.",
      ],
      pending: [
        "No indemnity scope, ceiling or procedure is fixed in this draft. Any indemnity clause must be reviewed by a qualified Tanzanian lawyer to confirm that it is proportionate and enforceable before publication.",
      ],
    },
  ],
};
