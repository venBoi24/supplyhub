import { describe, expect, it } from "vitest";

import { legalDocuments } from "@/content/legal/registry";
import { SECURITY_REPORTING_ADDRESS } from "@/content/legal/security-contact";
import type { LegalDocumentBody } from "@/content/legal/types";
import { LOCALES } from "@/i18n/config";
import { fallbackDictionary, loadDictionary } from "@/i18n/dictionary";

/** Every readable sentence the published drafts contain, in the order a reviewer meets them. */
function bodyText(body: LegalDocumentBody): string {
  return [
    ...body.preamble,
    ...(body.definitions ?? []).flatMap(({ term, meaning }) => [term, meaning]),
    ...body.sections.flatMap((section) => [
      section.title,
      ...(section.paragraphs ?? []),
      ...(section.bullets ?? []),
      ...(section.pending ?? []),
    ]),
  ].join(" ");
}

function pendingText(body: LegalDocumentBody): string {
  return body.sections.flatMap((section) => section.pending ?? []).join(" ");
}

/** The whole of one clause — heading, paragraphs, bullets and open items — as prose. */
function sectionText(slug: string, id: string): string {
  const document = legalDocuments.find((entry) => entry.slug === slug);
  const section = document?.body.sections.find((entry) => entry.id === id);
  if (!section) throw new Error(`${slug} has no clause "${id}"`);
  return [
    section.title,
    ...(section.paragraphs ?? []),
    ...(section.bullets ?? []),
    ...(section.pending ?? []),
  ].join(" ");
}

const texts = legalDocuments.map((document) => ({
  slug: document.slug,
  body: document.body,
  text: bodyText(document.body),
}));

async function dictionaryFor(locale: string) {
  return locale === "en" ? fallbackDictionary : await loadDictionary(locale as never);
}

describe("legal draft guardrails", () => {
  it.each(texts)("$slug states it is a draft that nothing may rely on", ({ text }) => {
    expect(text).toMatch(/working draft/i);
    expect(text).toMatch(/not (?:yet )?(?:published|in effect|binding)/i);
    expect(text).toMatch(/Tanzan/i);
    expect(text).toMatch(/counsel|lawyer/i);
  });

  it.each(texts)("$slug leaves every undecided point visibly open", ({ body }) => {
    const marked = body.sections.filter((section) => section.pending?.length);
    expect(
      marked.length,
      "a document that reads as finished cannot be reviewed safely",
    ).toBeGreaterThan(0);

    for (const section of marked) {
      for (const item of section.pending ?? []) {
        expect(item).toMatch(
          /open|pending|undecided|unresolved|not (?:yet )?(?:set|decided|drafted|confirmed|stated|fixed|established|described|produced|published|verified|final)|does not (?:fix|set|state|describe|claim|publish)|ha(?:s|ve) (?:not|yet) been|still being drafted|before (?:publication|launch)|must be (?:reviewed|published|inserted|calibrated|confirmed|documented|captured|verified|re-?audited)|(?:requires?|needs?) [^.]{0,40}review|remains? pending|no .* (?:window|timeline)/i,
        );
      }
    }
  });

  it.each(texts)("$slug contains no contact details or links", ({ slug, text }) => {
    // One pinned exception: the address the project owner designated for security reports, in the
    // clause that publishes it. Every other contact detail stays out of the pack.
    const readable =
      slug === "acceptable-use-security-policy"
        ? text.split(SECURITY_REPORTING_ADDRESS).join("")
        : text;
    expect(readable).not.toMatch(/[\w.+-]+@[\w-]+\.[A-Za-z]{2,}/);
    expect(readable).not.toMatch(/\bhttps?:\/\/\S+/i);
    expect(readable).not.toMatch(/\b(?:tel|tel:)\b/i);
    // A Tanzanian phone number, or any long digit run dressed up as one.
    expect(readable).not.toMatch(/\+?\d[\d\s-]{6,}\d/);
  });

  it("publishes the security address in one clause of one document", () => {
    let published = 0;
    for (const { slug, body } of texts) {
      const outsideClauses = [
        ...body.preamble,
        ...(body.definitions ?? []).flatMap(({ term, meaning }) => [term, meaning]),
      ].join(" ");
      expect(
        outsideClauses.includes(SECURITY_REPORTING_ADDRESS),
        `${slug} repeats the address outside a clause`,
      ).toBe(false);

      for (const section of body.sections) {
        const clause = [
          section.title,
          ...(section.paragraphs ?? []),
          ...(section.bullets ?? []),
          ...(section.pending ?? []),
        ].join(" ");
        if (!clause.includes(SECURITY_REPORTING_ADDRESS)) continue;
        published += 1;
        expect(slug).toBe("acceptable-use-security-policy");
        expect(section.id).toBe("security-reporting-contact");
      }
    }
    expect(published, "the designated address is actually published").toBe(1);
  });

  it("keeps the security address out of every other role", () => {
    const clause = sectionText("acceptable-use-security-policy", "security-reporting-contact");
    expect(clause).toMatch(/receives security reports and nothing else/i);
    expect(clause).toMatch(/not a general support contact/i);
    expect(clause).toMatch(/not the privacy contact/i);
    expect(clause).toMatch(/designates no support or privacy address/i);

    // The privacy contact stays undesignated: no address, and the security route is not borrowed for it.
    const privacy = texts.find((entry) => entry.slug === "privacy-policy");
    if (!privacy) throw new Error("privacy-policy missing from the registry");
    expect(privacy.text).not.toMatch(/@/);
    expect(privacy.text).toMatch(/no privacy contact/i);
    expect(privacy.text).toMatch(/is not automatically the privacy contact/i);

    const terms = texts.find((entry) => entry.slug === "terms-of-service");
    if (!terms) throw new Error("terms-of-service missing from the registry");
    expect(terms.text).not.toMatch(/@/);
    expect(terms.text).toMatch(/designated for security reports only/i);
  });

  it.each(texts)("$slug states no commission rate or platform fee percentage", ({ slug, text }) => {
    // The framework's one percentage is an agent's retention rule, so it is allowed only in the
    // sentence that says a delivery fee is retained. Nothing else in the pack may carry a figure.
    for (const percentage of text.match(/\d+(?:\.\d+)?\s?%/g) ?? []) {
      expect(percentage, `${slug} percentage`).toBe("100%");
      expect(text, `${slug} 100% must be the retention rule`).toMatch(
        /retain\w*[^.]{0,80}100%|100%[^.]{0,80}retain/i,
      );
    }
    // A commission may be discussed as an open decision, but never given a value.
    expect(text, `${slug} commission figure`).not.toMatch(
      /commission[^.]{0,80}(?:rate|percentage|percent)[^.]{0,24}\d/i,
    );
  });

  it.each(texts)("$slug makes no promise about a period it has not set", ({ text }) => {
    expect(text).not.toMatch(/\bwithin\s+\d+\b/i);
    expect(text).not.toMatch(
      /\b\d+\s+(?:calendar\s+|business\s+)?(?:days?|hours?|weeks?|months?)\b/i,
    );
  });

  it("does not claim a company registration it does not have", () => {
    const terms = texts.find((entry) => entry.slug === "terms-of-service");
    expect(terms?.text).toMatch(/has not been registered with the Business Registration/i);
    expect(terms?.text).not.toMatch(/\bis registered\b/i);
    expect(terms?.text).not.toMatch(/registration number: ?\w/i);
  });

  it("imposes no mandatory arbitration and no blanket liability cap", () => {
    for (const { slug, text } of texts) {
      // The framework's own disclaimer is the only permitted mention: internal support is *not*
      // mandatory arbitration. A sentence that sends a user to an arbitral forum is not.
      for (const mention of text.match(/[^.]*arbitrat[^.]*/gi) ?? []) {
        expect(mention.toLowerCase(), `${slug} arbitration wording`).toContain(
          "not mandatory arbitration",
        );
      }
      expect(text).not.toMatch(/class action/i);
      expect(text).not.toMatch(
        /(?:liability|damages)[^.]{0,60}(?:capped|limited to|shall not exceed)/i,
      );
    }
  });

  it.each(texts)("$slug keeps pre-contract consumer rights intact", ({ slug, text }) => {
    expect(text).not.toMatch(/(?:no refunds?|non-refundable|all sales are final)/i);
    // "does not waive" is the point; a draft that hands rights away is not.
    expect(text).not.toMatch(/\b(?:you|the buyer|a buyer)\s+(?:waive|forfeit|give up)\b/i);
    if (slug === "buyer-terms") {
      expect(text).toMatch(/does not waive/i);
      expect(text).toMatch(/latent defects/i);
    }
  });

  it("numbers and anchors every clause so a reviewer can cite it", () => {
    for (const { body, slug } of texts) {
      const ids = new Set<string>();
      body.sections.forEach((section, index) => {
        expect(section.number, `${slug} clause order`).toBe(index + 1);
        expect(section.id, `${slug} anchor`).toMatch(/^[a-z0-9-]+$/);
        expect(ids.has(section.id), `${slug} duplicate anchor ${section.id}`).toBe(false);
        ids.add(section.id);
        expect(section.title.trim().length).toBeGreaterThan(0);
        const hasContent = Boolean(
          section.paragraphs?.length || section.bullets?.length || section.pending?.length,
        );
        expect(hasContent, `${slug} #${section.number} is empty`).toBe(true);
      });
      expect(ids.has("definitions")).toBe(false);
    }
  });

  it("lists each defined term once and says what it means", () => {
    const terms = texts.find((entry) => entry.slug === "terms-of-service");
    const defined = terms?.body.definitions ?? [];
    expect(defined.length).toBeGreaterThan(5);

    const names = defined.map(({ term }) => term);
    expect(new Set(names).size).toBe(names.length);
    for (const { term, meaning } of defined) {
      expect(term.trim().length).toBeGreaterThan(1);
      expect(meaning.trim().length).toBeGreaterThan(20);
    }
  });

  it("never reads as a template placeholder", () => {
    for (const { text } of texts) {
      expect(text).not.toMatch(/lorem ipsum|\bTODO\b|\bTBD\b|\[insert[\s_]|XXX/i);
    }
  });

  it("keeps the pending markers about the open decision, not about the writing", () => {
    for (const { slug, body } of texts) {
      const pending = pendingText(body);
      expect(pending.trim().length, `${slug} pending notes`).toBeGreaterThan(0);
      expect(pending).not.toMatch(/asap|tba\b/i);
    }
  });

  it("never claims an acceptance was recorded", () => {
    for (const { slug, text } of texts) {
      expect(text, `${slug} acceptance wording`).not.toMatch(
        /acceptance (?:is|are|has been|will be) recorded|acceptances? are recorded/i,
      );
    }
    const terms = texts.find((entry) => entry.slug === "terms-of-service");
    expect(terms?.text).toMatch(/does not yet record acceptances/i);
  });

  it("carries the unfilled §XIII approval record in every draft", () => {
    for (const { slug, text } of texts) {
      expect(text, `${slug} approval record`).toMatch(/approval record/i);
      expect(text).toMatch(/working draft/i);
      expect(text).toMatch(/must not be represented as a final legally approved/i);
    }
  });

  it("keeps the security address out of the general-notice clause", () => {
    const terms = texts.find((entry) => entry.slug === "terms-of-service");
    const contact = terms?.body.sections.find((section) => section.id === "contact-and-notices");
    const contactText = [...(contact?.paragraphs ?? []), ...(contact?.pending ?? [])].join(" ");
    expect(contactText).toMatch(/designated for security reports only/i);
    expect(contactText).toMatch(/is not a general support address or a legal-notice address/i);
    // The address is published once, in the Acceptable Use & Security Policy. The general-notice clause
    // points there instead of repeating it, and still names no support or privacy contact.
    expect(contactText).not.toContain(SECURITY_REPORTING_ADDRESS);
    expect(contactText).toMatch(/support and legal-notice contact details are pending/i);
  });

  it("names the drafted policy behind every deferred buyer remedy", () => {
    const buyer = texts.find((entry) => entry.slug === "buyer-terms");
    const clauses = buyer?.body.sections ?? [];
    const refunds = clauses.find((section) => section.id === "cancellations-and-refunds");
    const refundPending = (refunds?.pending ?? []).join(" ");
    expect(refundPending).toMatch(/Refund & Cancellation Policy/i);
    expect(refundPending).toMatch(/drafted but unapproved/i);
    expect(refundPending).toMatch(/payment-provider capability/i);

    const inspection = clauses.find((section) => section.id === "inspection-and-receipt");
    const inspectionPending = (inspection?.pending ?? []).join(" ");
    expect(inspectionPending).toMatch(/Dispute Resolution Policy/i);
    expect(inspectionPending).toMatch(/working draft/i);
    expect(inspectionPending).toMatch(/no channel, address or response time/i);

    // The no-waiver rule the framework requires, kept in the clause rather than the note.
    const inspectionText = (inspection?.paragraphs ?? []).join(" ");
    expect(inspectionText).toMatch(/does not waive mandatory consumer rights/i);
    expect(inspectionText).toMatch(/latent defects/i);
  });

  it("describes the delivery fee as a display obligation, not a delivered fact", () => {
    const buyer = texts.find((entry) => entry.slug === "buyer-terms");
    const fee = buyer?.body.sections.find((section) => section.id === "separate-cash-delivery-fee");
    const feeText = (fee?.paragraphs ?? []).join(" ");
    expect(feeText).toMatch(/must be displayed to you before order confirmation/i);
    expect(feeText).toMatch(/does not charge commission on that delivery fee/i);
    expect(feeText).toMatch(/agent retains the delivery fee collected/i);
    expect(feeText).toMatch(/must not pay additional unapproved amounts/i);
    expect(fee?.title).toBe("Separate cash delivery fee");
    // Fee calculation is an open decision, so the clause may not imply a method exists.
    expect(feeText).not.toMatch(/(?:distance|zone|weight|per[- ]kilometre)/i);
  });

  it("marks the record-keeping claims the build has not confirmed", () => {
    const buyer = texts.find((entry) => entry.slug === "buyer-terms");
    const fee = buyer?.body.sections.find((section) => section.id === "separate-cash-delivery-fee");
    const feePending = (fee?.pending ?? []).join(" ");
    expect(feePending).toMatch(/expected and actual delivery-fee amounts/i);
    expect(feePending).toMatch(/does not describe the current build/i);
  });
});

describe("legal notice translations", () => {
  /** Per-locale wording for the four claims the Legal Center must never soften. */
  const claims = {
    en: {
      pendingLabel: /English \(translation pending\)/,
      noTranslation: /No translated version of it exists/i,
      notPublished: /are drafted in English first/i,
      noRecord: /No acceptance record exists today/i,
      notApproved: /has not been approved/i,
      draftUnapproved: /None has been approved for publication/i,
    },
    sw: {
      pendingLabel: /Kiingereza \(tafsiri inasubiri\)/,
      noTranslation: /Hakuna tafsiri yake iliyotengenezwa/i,
      notPublished: /huandaliwa kwanza kwa Kiingereza/i,
      noRecord: /Hakuna rekodi ya kukubali iliyopo/i,
      notApproved: /haujathibitishwa/i,
      draftUnapproved: /Hakuna iliyoidhinishwa kuchapishwa/i,
    },
    ar: {
      pendingLabel: /الإنجليزية \(الترجمة معلّقة\)/iu,
      noTranslation: /لا توجد نسخة مترجمة/iu,
      notPublished: /تُصاغ بالإنجليزية أولاً/iu,
      noRecord: /لا يوجد أي سجل قبول/iu,
      notApproved: /لم تُعتمد بعد/iu,
      draftUnapproved: /ولا أيٌّ منها معتمد للنشر/iu,
    },
    zh: {
      pendingLabel: /英文（译文待审）/,
      noTranslation: /目前不存在任何译本/,
      notPublished: /首先以英文起草/,
      noRecord: /目前不存在任何接受记录/,
      notApproved: /也尚未获批准/,
      draftUnapproved: /它们均未获批准发布/,
    },
    fr: {
      pendingLabel: /Anglais \(traduction en attente\)/,
      noTranslation: /Aucune version traduite n'existe/i,
      notPublished: /sont rédigés d'abord en anglais/i,
      noRecord: /Aucun enregistrement d'acceptation n'existe/i,
      notApproved: /n'a pas été approuvé/i,
      draftUnapproved: /Aucun n'est approuvé pour publication/i,
    },
  } as const;

  for (const locale of LOCALES) {
    it(`states in ${locale} that the page holds an English draft, not a translation`, async () => {
      const legal = (await dictionaryFor(locale)).legal;
      const claim = claims[locale];

      // Never "legal documents are published in English first": nothing here is published.
      expect(legal.englishOnlyBody).toMatch(claim.notPublished);
      expect(legal.englishOnlyBody).toMatch(claim.noTranslation);
      expect(legal.englishOnlyBody).not.toMatch(/is the official translation/i);
      expect(legal.languageEnglishPending).toMatch(claim.pendingLabel);
    });

    it(`records in ${locale} that the pack is unapproved and unreviewed`, async () => {
      const legal = (await dictionaryFor(locale)).legal;
      const claim = claims[locale];

      expect(legal.centerDraftBody).toMatch(claim.draftUnapproved);
      expect(legal.draftNoticeBody).toMatch(/Tanzan|تنزاني|坦桑尼亚|tanzanien/iu);
      expect(legal.reviewStatus).toMatch(/reviewer|审阅人|مراجع|relecteur|wakili/iu);
      expect(legal.reviewStatus).toMatch(
        /publication date|发布日期|تاريخ النشر|date de publication|tarehe ya kuchapishwa/iu,
      );
      expect(legal.pendingNote).toMatch(/counsel|lawyer|wakili|مستشار|法律顾问|conseil/iu);
      expect(legal.pendingNote).toMatch(/approv|批准|يعتمد|approuvé|idhinishwe/iu);
    });

    it(`says in ${locale} that no acceptance record exists or is approved`, async () => {
      const legal = (await dictionaryFor(locale)).legal;
      const claim = claims[locale];

      expect(legal.fingerprintNote).toMatch(claim.noRecord);
      expect(legal.fingerprintNote).toMatch(claim.notApproved);
      // A future tense alone ("once records exist") would imply the mechanism is already decided.
      expect(legal.fingerprintNote).not.toMatch(/^Once acceptance records exist/i);
    });
  }
});
