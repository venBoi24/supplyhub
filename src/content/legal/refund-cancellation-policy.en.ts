import type { LegalDocumentBody } from "./types";

/**
 * Refund & Cancellation Policy — drafted from the approved framework §VI.
 *
 * The framework fixes the request window and the refund route, and refuses a timeline: "SupplyHub must
 * not promise a fixed number of days until confirmed". The fourteen-day window is kept deliberately
 * separate from the statutory fourteen-day cancellation right in section 28(3) of the Electronic
 * Transactions Act, which is tied to a supplier's failure to give the required online-consumer
 * information and is not a general right to return anything for any reason.
 */
export const refundCancellationPolicyBody: LegalDocumentBody = {
  preamble: [
    "This Refund & Cancellation Policy applies to product orders placed through SupplyHub and supplements the General Terms of Service and the Buyer Terms. Where a provision here is more specific, it governs cancellation and refund activity; mandatory law prevails over all of them.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. Mandatory rights under applicable law prevail over any inconsistent wording in this draft.",
    "The legal review and approval record for this document pack is unfilled: no reviewer, review date, approved version, outstanding condition, project-owner approval or publication date has been recorded. Until that record is completed, this document remains a working draft and must not be represented as a final legally approved policy pack.",
  ],
  definitions: [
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
    {
      term: "Request window",
      meaning:
        "the period after receipt within which a Buyer may submit a return or refund request under this Policy.",
    },
  ],
  sections: [
    {
      id: "scope",
      number: 1,
      title: "Scope",
      paragraphs: [
        "This Policy applies to product orders placed through SupplyHub. Delivery-fee disputes are handled separately, because delivery fees are collected directly by Delivery Agents and are not Product Price revenue of SupplyHub.",
      ],
    },
    {
      id: "cancellation-before-fulfilment",
      number: 2,
      title: "Buyer cancellation before fulfilment",
      paragraphs: [
        "You may request cancellation before the Seller has fulfilled or dispatched the order, subject to the order status, applicable law and any legally permitted direct costs.",
        "The Platform should show whether cancellation is available for an order and should confirm the request when it is submitted.",
      ],
      pending: [
        "The statuses at which cancellation remains available, and any direct cost that may be retained, are operational decisions this draft does not fix.",
      ],
    },
    {
      id: "fourteen-day-request-window",
      number: 3,
      title: "Fourteen-day request window",
      paragraphs: [
        "The proposed operational policy is that you may submit a return or refund request within fourteen (14) days after receiving the goods. This is a SupplyHub request window. It does not reduce any longer, broader or non-waivable statutory right.",
        "The fourteen-day cancellation right in section 28(3) of the Electronic Transactions Act is a different thing: it is linked to a supplier's failure to provide the required online-consumer information, and it is not a universal statutory right to return every product for any reason.",
        "The final published policy must keep statutory cancellation rights and voluntary platform returns visibly separate, and must not advertise this window as an unconditional statutory entitlement.",
      ],
      pending: [
        "Whether the fourteen-day window is adopted as written, and how it interacts with statutory rights in each territory, must be confirmed by a qualified Tanzanian lawyer before publication.",
      ],
    },
    {
      id: "eligible-reasons",
      number: 4,
      title: "Eligible reasons",
      paragraphs: ["A request is eligible where:"],
      bullets: [
        "the goods are damaged, defective, unsafe or materially different from the listing;",
        "the wrong item, quantity or a materially incorrect specification was delivered;",
        "the goods are counterfeit or unlawfully supplied;",
        "the Seller failed to fulfil the order, or delivery was not completed as agreed;",
        "another ground is required by applicable consumer law or expressly offered by the Seller.",
      ],
    },
    {
      id: "restricted-goods",
      number: 5,
      title: "Restricted goods and lawful exclusions",
      paragraphs: [
        "Any exclusion must be lawful, must be clearly disclosed before purchase, and must not remove a mandatory remedy.",
        "Potential exclusions for customised, perishable, hygiene-sensitive, digital or unsealed goods must be reviewed against applicable law and against the specific product category before they are published.",
      ],
      pending: [
        "No exclusion list is published in this draft. A blanket rule against refunds for a category is not permitted, and the category list remains undecided.",
      ],
    },
    {
      id: "evidence-and-assessment",
      number: 6,
      title: "Evidence and assessment",
      paragraphs: [
        "A request may require the order reference, the reason, photographs or other proportionate evidence. SupplyHub and the Seller should assess a request fairly and may ask for a return or an inspection where that is reasonable.",
        "A refund request is approved or rejected by an authorised Admin. A Seller and a Delivery Agent do not approve or refuse a refund.",
        "Evidence requirements must not be used to frustrate a legitimate consumer claim.",
      ],
      pending: [
        "The evidence rules and the Admin review workflow are product decisions that this draft does not describe.",
      ],
    },
    {
      id: "refund-method-and-timing",
      number: 7,
      title: "Refund method and timing",
      paragraphs: [
        "An approved product refund should ordinarily be returned through the original payment method where that method supports it. Where the original method is unavailable, an alternative must be agreed with the Buyer and must comply with applicable law.",
        "SupplyHub must not promise a fixed number of days for a refund until the payment-provider capability and settlement procedures are verified.",
      ],
      pending: [
        "No processing period or refund timeline is stated in this draft. The operational timeline is an open item in the framework's register.",
      ],
    },
    {
      id: "delivery-fee-treatment",
      number: 8,
      title: "Delivery fee treatment",
      paragraphs: [
        "Because you pay the delivery fee directly to the Delivery Agent in cash, SupplyHub cannot automatically reverse that cash payment through the product-payment system.",
        "Where delivery did not occur, or where the fee was wrongly collected, the relevant Delivery Agent or Seller must cooperate in resolving the fee claim. Nothing in this Policy implies that SupplyHub received or holds that cash.",
      ],
      pending: [
        "Who bears a wrongly collected delivery fee, and how the claim is settled, is a pending business decision recorded in the framework's register.",
      ],
    },
    {
      id: "disputes-chargebacks-and-reversals",
      number: 9,
      title: "Disputes, chargebacks and reversals",
      paragraphs: [
        "A refund may be subject to payment-provider processing, a chargeback, a fraud review or reconciliation. SupplyHub may request relevant evidence from the Buyer and the Seller.",
        "Any temporary hold or adjustment must be proportionate, documented and consistent with applicable law and the provider's rules.",
      ],
    },
    {
      id: "no-waiver",
      number: 10,
      title: "No waiver of statutory rights",
      paragraphs: [
        "Nothing in this Policy limits a Buyer's statutory rights, rights exercised before a competent consumer authority, or a remedy that cannot lawfully be excluded.",
        "This Policy describes a draft process. It does not yet govern any order, and a refund route described here is not presented as available in the current build.",
      ],
      pending: [
        "Support contact details and response times are not established, so this Policy names no channel for a request. The Dispute Resolution Policy describes the intended route.",
      ],
    },
  ],
};
