import { SECURITY_REPORTING_ADDRESS } from "./security-contact";
import type { LegalDocumentBody } from "./types";

/**
 * Acceptable Use & Security Policy — drafted from the approved framework §VII.
 *
 * The framework's security-testing rule is a permission gate, not a bug-bounty invitation: written
 * authorisation must exist before any active testing. The clause keeps that gate intact and states no
 * safe-harbour promise the project owner has not made. §VII.4 carries the one contact the owner has
 * designated — the security-reporting address — and says plainly that it is not support and not the
 * privacy contact, which stays undesignated.
 */
export const acceptableUseSecurityPolicyBody: LegalDocumentBody = {
  preamble: [
    "This Acceptable Use & Security Policy applies in addition to the General Terms of Service to anyone who uses SupplyHub, including Buyers, Sellers, Delivery Agents, visitors and security researchers. Where a provision here is more specific than the General Terms, it governs use and security activity; mandatory law prevails over both.",
    "This document is a working draft. It has not been reviewed by a qualified lawyer practising in Tanzania and it is not published for reliance. Mandatory rights under applicable law prevail over any inconsistent wording in this draft.",
    "The legal review and approval record for this document pack is unfilled: no reviewer, review date, approved version, outstanding condition, project-owner approval or publication date has been recorded. Until that record is completed, this document remains a working draft and must not be represented as a final legally approved policy pack.",
  ],
  sections: [
    {
      id: "acceptable-use",
      number: 1,
      title: "Acceptable use",
      paragraphs: [
        "You may use SupplyHub only for lawful marketplace and delivery activities. You must not misuse accounts, attempt unauthorised access, interfere with systems, submit malicious code, scrape protected information, manipulate transactions or exploit vulnerabilities.",
      ],
    },
    {
      id: "security-testing-requires-written-authorisation",
      number: 2,
      title: "Security testing requires written authorisation",
      paragraphs: [
        "A security researcher or any other person must submit a written request before conducting security testing against SupplyHub, and SupplyHub must issue written authorisation before any test begins.",
        "The authorisation must specify the approved systems, the scope, the testing window, the permitted methods, any rate limits, the contacts to use, the data-handling rules and the stop conditions.",
        "Without that written authorisation, the following are prohibited:",
      ],
      bullets: [
        "penetration testing of any environment;",
        "vulnerability scanning and automated probing;",
        "exploitation of a weakness, including proof-of-concept exploitation that reaches another user's data;",
        "credential attacks, including guessing, spraying and brute force;",
        "denial-of-service and load testing intended to degrade the service;",
        "any other active testing not covered by a written authorisation.",
      ],
      pending: [
        "No authorisation route, response commitment or safe-harbour promise is published in this draft. The request channel and the approval process must be confirmed by the project owner before launch.",
      ],
    },
    {
      id: "vulnerability-reporting",
      number: 3,
      title: "Vulnerability reporting",
      paragraphs: [
        "You may report a suspected vulnerability without conducting unauthorised testing. A report should include a concise description, the affected URL or component, the potential impact, and safe reproduction information that was already lawfully obtained.",
        "You must not access, modify, download, disclose or retain another person's data; you must not establish persistence; and you must stop as soon as you encounter sensitive data or cause a service disruption.",
      ],
    },
    {
      id: "security-reporting-contact",
      number: 4,
      title: "Security reporting contact",
      paragraphs: [
        `Security reports go to the address the project owner designated for that purpose: ${SECURITY_REPORTING_ADDRESS}. That address receives security reports and nothing else.`,
        "It is not a general support contact, not an order or account contact, and not the privacy contact. A message sent there is not treated as a privacy request, a refund request or a legal notice, and this pack designates no support or privacy address.",
      ],
      pending: [
        "The acknowledgement practice and the disclosure terms for a report sent to this address are open items in the framework's register and are not stated here. A support contact and a privacy contact remain unpublished until the operator's official contacts are confirmed.",
      ],
    },
    {
      id: "user-security-duties",
      number: 5,
      title: "User security duties",
      paragraphs: [
        "You must use a unique password, protect your authentication factors, keep your devices reasonably secure, report a suspected compromise, and avoid sharing verification codes.",
        "Sellers and Delivery Agents must protect the personal data they access through their role and use it only to complete legitimate transactions.",
      ],
    },
    {
      id: "enforcement",
      number: 6,
      title: "Enforcement",
      paragraphs: [
        "SupplyHub may investigate suspected abuse, preserve relevant logs, restrict accounts, remove harmful content and refer suspected unlawful conduct to a competent authority. Enforcement should be proportionate and documented.",
        "Nothing in this Policy authorises SupplyHub or any user to conduct unlawful surveillance or unlawful access.",
      ],
      pending: [
        "The retention period for preserved logs depends on the retention schedule that has not been produced, so no period is stated.",
      ],
    },
  ],
};
