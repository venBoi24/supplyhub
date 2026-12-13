import type { LegalDocumentBody } from "./types";

/**
 * Buyer Terms — drafted from the approved framework §II (Buyer Terms). It supplements the General
 * Terms of Service and keeps the two confirmed payment rules intact: a Product Price is paid online
 * through SupplyHub and validated before the order reaches the Seller, and a Delivery Agent never
 * collects product purchase money.
 */
export const buyerTermsBody: LegalDocumentBody = {
  preamble: [
    "These Buyer Terms apply in addition to the General Terms of Service to a person who purchases goods through SupplyHub. Where a provision here is more specific than the General Terms, it governs buying activity; mandatory law prevails over both.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. The legal review and approval record for this document pack is unfilled, so this document must not be represented as a final legally approved policy pack.",
  ],
  sections: [
    {
      id: "buyer-account-and-responsibility",
      number: 1,
      title: "Buyer account and responsibility",
      paragraphs: [
        "You must provide accurate contact, delivery and payment information, protect your account, and use the Platform lawfully.",
        "You should review the Seller's identity, the product description, quantity, price, delivery option, delivery fee and order total before confirming an order.",
      ],
    },
    {
      id: "product-payment-online-only",
      number: 2,
      title: "Product payment — online only",
      paragraphs: [
        "The Product Price must be paid online through the payment method made available by SupplyHub. The Platform must validate and record successful payment before the order proceeds to the Seller.",
        "A Delivery Agent is not authorised to collect the Product Price, any deposit on the Product Price, or any other product-purchase amount in cash. Do not pay these amounts to an agent.",
      ],
    },
    {
      id: "separate-cash-delivery-fee",
      number: 3,
      title: "Separate cash delivery fee",
      paragraphs: [
        "The delivery fee is separate from the Product Price and must be displayed to you before order confirmation where the delivery option and fee are known. Under the current business model, you pay the delivery fee directly to the assigned Delivery Agent in cash at the delivery stage.",
        "SupplyHub does not charge commission on that delivery fee. The agent retains the delivery fee collected, subject to the applicable arrangement for Seller-Managed Agents.",
        "You should pay only the displayed or otherwise properly communicated delivery fee. You should request a confirmation or receipt where one is available, and you must not pay additional unapproved amounts. SupplyHub records expected and actual delivery-fee amounts to support reconciliation and dispute handling.",
      ],
      pending: [
        "How a delivery fee is set, and who sets it, is a pending business decision. This draft states only that the fee is separate from the Product Price and is collected in cash by the Delivery Agent.",
        "The recording of expected and actual delivery-fee amounts is part of the framework's intended design and is left pending until the payment, reconciliation and dispute processes are confirmed; this draft does not describe the current build.",
      ],
    },
    {
      id: "delivery-choice-and-tracking",
      number: 4,
      title: "Delivery choice and tracking",
      paragraphs: [
        "Where available, you may select Seller-Managed Delivery or Independent Delivery at checkout. The Platform should display the available fee and the estimated delivery information before confirmation.",
        "After assignment, you may receive the relevant Delivery Agent details and shipment status. Live location disclosure must be limited to what is necessary for the active delivery and subject to privacy and location permissions.",
      ],
      pending: [
        "What the current build displays or shares is not described here. The framework leaves delivery-fee calculation and location handling pending until the operational design and Tanzanian privacy review are settled.",
      ],
    },
    {
      id: "inspection-and-receipt",
      number: 5,
      title: "Inspection and receipt",
      paragraphs: [
        "You should inspect the goods promptly on delivery and report missing, damaged, incorrect or materially misdescribed goods through the Platform's support process.",
        "A delivery confirmation, one-time code, signature or other proof may be used where implemented. A delivery confirmation does not waive mandatory consumer rights or a claim for latent defects, fraud or other legally protected remedies.",
      ],
      pending: [
        "The Platform's support process is defined by the Dispute Resolution Policy, which is a working draft that nothing may rely on yet, so this clause names no channel, address or response time. The framework leaves support contact and service levels pending until the operator's capacity is established and counsel has reviewed it.",
      ],
    },
    {
      id: "cancellations-and-refunds",
      number: 6,
      title: "Buyer cancellations and refunds",
      paragraphs: [
        "Cancellation and refund requests are handled under the Refund & Cancellation Policy and applicable law. You must provide the order details and a clear reason for the request.",
        "The Refund & Cancellation Policy sets a Platform request window of fourteen (14) days after you receive the goods. That window is a Platform policy, not a statutory entitlement, and it does not reduce any longer, broader or non-waivable right you have under applicable law.",
        "A refund for an eligible product transaction is processed to the original payment method where that is technically and legally possible. A cash delivery fee already paid to an agent is not automatically refunded by SupplyHub: responsibility depends on whether delivery occurred, the reason for the failure, the applicable delivery arrangement and applicable law.",
      ],
      pending: [
        "The Refund & Cancellation Policy is drafted but unapproved, so this outline states no processing period, support channel or refund timeline. The framework leaves that policy pending until payment-provider capability and settlement procedures are verified and Tanzanian counsel has reviewed the fourteen-day window it proposes.",
      ],
    },
    {
      id: "reviews-and-communications",
      number: 7,
      title: "Reviews and communications",
      paragraphs: [
        "A review must reflect genuine experience and must not contain threats, unlawful content, another person's personal data, or knowingly false statements.",
        "SupplyHub may moderate content under its policies while providing a reasonable route to report a problem.",
      ],
    },
  ],
};
