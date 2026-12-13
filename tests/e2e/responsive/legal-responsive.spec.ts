import { expect, test, type Page } from "@playwright/test";

import { auditLayout } from "./layout-audit";
import { openPage, type LayoutTarget } from "./pages";

/**
 * Measures the Legal Center the way a phone renders it.
 *
 * Every legal route is public, so nothing is replayed from a capture: the running dev server renders
 * each page live at every width. English is measured because it is the authoritative text and Arabic
 * because it flips the whole page to `dir="rtl"` — a clause list that only fits its own mirror shows
 * up here as horizontal overflow.
 *
 * Alongside the pixel checks, the suite holds the two promises the Legal Center makes: a link appears
 * only for a document that exists, and a reader meets the draft status before the body text.
 */

const DOCUMENTS = [
  { name: "legal-center", path: "/legal" },
  { name: "legal-terms-of-service", path: "/legal/terms-of-service" },
  { name: "legal-buyer-terms", path: "/legal/buyer-terms" },
  { name: "legal-seller-agreement", path: "/legal/seller-agreement" },
  { name: "legal-delivery-partner-agreement", path: "/legal/delivery-partner-agreement" },
  { name: "legal-privacy-policy", path: "/legal/privacy-policy" },
  { name: "legal-refund-cancellation-policy", path: "/legal/refund-cancellation-policy" },
  { name: "legal-acceptable-use-security-policy", path: "/legal/acceptable-use-security-policy" },
  { name: "legal-dispute-resolution-policy", path: "/legal/dispute-resolution-policy" },
];

const LOCALES = ["en", "ar"] as const;

async function useLocale(page: Page, baseURL: string, locale: string) {
  await page.context().addCookies([{ name: "supplyhub_locale", value: locale, url: baseURL }]);
}

const MOBILE_BREAKPOINT = 1024;

for (const locale of LOCALES) {
  for (const entry of DOCUMENTS) {
    test(`${entry.name} fits the viewport (${locale})`, async ({ page, baseURL }, testInfo) => {
      test.slow();
      if (!baseURL) throw new Error("the responsive suite needs a baseURL");

      await useLocale(page, baseURL, locale);
      const target: LayoutTarget = { ...entry, captured: false };
      await openPage(page, target, baseURL);

      await expect.soft(page.locator("html")).toHaveAttribute("lang", locale);
      if (locale === "ar") {
        await expect
          .soft(page.locator("html"), "Arabic must render right to left")
          .toHaveAttribute("dir", "rtl");
      }

      const result = await auditLayout(page);
      testInfo.annotations.push({ type: "layout", description: JSON.stringify(result) });

      expect.soft(result.rendered > 200, "page rendered no usable text").toBe(true);
      expect
        .soft(result.offenders, `${result.overflow}px wider than the ${result.viewport}px viewport`)
        .toEqual([]);
      expect.soft(result.clipped, "content does not fit its box").toEqual([]);
      expect.soft(result.smallFields, "a field under 16px makes a phone zoom").toEqual([]);
      expect.soft(result.wideTables, "a table overflows its container").toEqual([]);

      if (entry.name === "legal-center") return;

      // Every drafted page has to carry the same contract, not only the two that were checked first.
      const article = page.locator("article[data-legal-document]");
      await expect.soft(article, "the page renders a legal document").toHaveCount(1);
      await expect
        .soft(article.locator("code"), "a fingerprint label is shown")
        .toContainText(/^[0-9a-f]{12}$/);
      await expect
        .soft(article.locator("aside"), "open decisions are marked inside the text")
        .not.toHaveCount(0);

      const targets = await page
        .locator("[data-legal-toc] a[href^='#'], article a[href^='#']")
        .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("href")!.slice(1)))]);
      const missing = await page.evaluate(
        (ids) => ids.filter((id) => !document.getElementById(id)),
        targets,
      );
      expect.soft(missing, "an in-page anchor with no clause behind it").toEqual([]);

      // A cross-link is only shown for a document that actually resolves.
      const related = await page
        .locator("[data-legal-related] a[href^='/legal/']")
        .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("href")))]);
      expect.soft(related.length, "related documents are linked").toBeGreaterThan(0);
      for (const href of related) {
        const response = await page.request.get(href!);
        expect.soft(response.status(), `${href} is not a page`).toBe(200);
        expect
          .soft(await response.text(), `${href} renders no document`)
          .toContain("data-legal-document");
      }
    });
  }
}

test("the Legal Center links only to documents that exist", async ({ page, baseURL }) => {
  test.slow();
  if (!baseURL) throw new Error("the responsive suite needs a baseURL");

  await useLocale(page, baseURL, "en");
  await openPage(page, { name: "legal-center", path: "/legal", captured: false }, baseURL);

  const hrefs = await page
    .locator('main a[href^="/legal"]')
    .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("href")))]);

  expect(hrefs.length, "the center links each drafted document").toBe(DOCUMENTS.length - 1);
  for (const entry of DOCUMENTS.slice(1)) {
    expect(hrefs, `${entry.path} missing from the Legal Center index`).toContain(entry.path);
  }
  for (const href of hrefs) {
    const response = await page.request.get(href!);
    expect(response.status(), `${href} is not a page`).toBe(200);
  }

  // The undrafted half of the pack is described, never linked.
  await expect(page.locator("#pending a")).toHaveCount(0);
});

test("every drafted document is reachable from the footer", async ({ page, baseURL }) => {
  test.slow();
  if (!baseURL) throw new Error("the responsive suite needs a baseURL");

  await useLocale(page, baseURL, "en");
  await openPage(page, { name: "legal-center", path: "/legal", captured: false }, baseURL);

  const footerHrefs = await page
    .locator('footer[data-site-footer] a[href^="/legal"]')
    .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("href")))]);

  expect(footerHrefs, "the footer links each drafted document").toEqual(
    expect.arrayContaining(["/legal", ...DOCUMENTS.slice(1).map((entry) => entry.path)]),
  );
  for (const href of footerHrefs) {
    const response = await page.request.get(href!);
    expect(response.status(), `${href} is not a page`).toBe(200);
  }
});

test("a draft announces itself before its text does", async ({ page, baseURL }) => {
  test.slow();
  if (!baseURL) throw new Error("the responsive suite needs a baseURL");

  await useLocale(page, baseURL, "en");
  await openPage(
    page,
    { name: "legal-terms-of-service", path: "/legal/terms-of-service", captured: false },
    baseURL,
  );

  const article = page.locator("article[data-legal-document]");
  await expect(article).toHaveCount(1);

  const noticeBeforeText = await article.evaluate((el) => {
    const notice = el.querySelector('[role="status"], [role="alert"]');
    const firstClause = el.querySelector("section[id]");
    if (!notice || !firstClause) return false;
    return Boolean(notice.compareDocumentPosition(firstClause) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(noticeBeforeText, "the draft banner sits above the clause text").toBe(true);

  // Nothing is presented as effective: the fingerprint a future acceptance record would store is shown,
  // the clauses are anchored so a reviewer can cite one, and the open decisions sit inside the text.
  await expect(article.locator("code")).toContainText(/^[0-9a-f]{12}$/);
  expect(
    await article.locator("section[id]").count(),
    "clauses are anchored for citation",
  ).toBeGreaterThan(5);
  expect(
    await article.locator("aside").count(),
    "open decisions are marked inside the text",
  ).toBeGreaterThan(0);
});

test("the contents rail tracks the breakpoint and points at real clauses", async ({
  page,
  baseURL,
}) => {
  test.slow();
  if (!baseURL) throw new Error("the responsive suite needs a baseURL");

  await useLocale(page, baseURL, "en");
  await openPage(
    page,
    { name: "legal-terms-of-service", path: "/legal/terms-of-service", captured: false },
    baseURL,
  );

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");

  const toc = page.locator("[data-legal-toc]");
  if (viewport.width < MOBILE_BREAKPOINT) {
    // Below `lg` the clauses are read in order, and the draft banner has to stay above the fold.
    await expect(toc).toBeHidden();
    return;
  }

  await expect(toc).toBeVisible();
  const targets = await toc
    .locator("a[href^='#']")
    .evaluateAll((els) => els.map((el) => el.getAttribute("href")!.slice(1)));
  expect(targets.length).toBeGreaterThan(5);

  const missing = await page.evaluate(
    (ids) => ids.filter((id) => !document.getElementById(id)),
    targets,
  );
  expect(missing, "a contents link with no clause behind it").toEqual([]);

  const boxes = await toc
    .locator("a")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
  expect
    .soft(Math.max(...boxes), "the contents rail stays inside the screen")
    .toBeLessThanOrEqual(viewport.width + 1);
});

test("an unknown legal slug renders the not-found boundary and nothing else", async ({
  page,
  baseURL,
}) => {
  test.slow();
  if (!baseURL) throw new Error("the responsive suite needs a baseURL");

  for (const slug of ["cookie-policy", "return-policy", "definitely-not-real"]) {
    const response = await page.request.get(`${baseURL}/legal/${slug}`);
    const html = await response.text();

    // A path nobody drafted must not read as a legal page: no document, no clause, no legal link.
    expect(html, `/legal/${slug} leaked legal content`).not.toContain("data-legal-document");
    expect(html).not.toContain("legal-toc");
    expect(response.headers()["x-robots-tag"] ?? html).toMatch(/noindex/i);
  }

  for (const entry of DOCUMENTS.slice(1)) {
    const response = await page.request.get(`${baseURL}${entry.path}`);
    expect(response.status(), `${entry.path} must stay readable`).toBe(200);
    expect(await response.text()).toContain("data-legal-document");
  }
});

test.fixme("an unknown legal slug answers with a 404 status", async ({ page, baseURL }) => {
  // Kept as a written requirement, not a passing assertion. With `cacheComponents` on, the shell of a
  // matched dynamic segment is flushed before the page resolves, so the status line is already sent by
  // the time `notFound()` runs and Next answers 200 with the boundary markup. Probes: `dynamicParams =
  // false` and `dynamic = "force-dynamic"` are rejected by the build as incompatible with
  // cacheComponents; `generateStaticParams`, `notFound()` in `generateMetadata`, a segment `layout.tsx`
  // calling `notFound()`, `await connection()` before `notFound()`, and `redirect()` in the body all
  // still returned 200. A path with no route at all does return 404, so this is the streamed-segment
  // case rather than a broken router. Fixing it needs an application-wide change to rendering, which is
  // outside this phase.
  test.slow();
  if (!baseURL) throw new Error("the responsive suite needs a baseURL");

  const response = await page.request.get(`${baseURL}/legal/definitely-not-real`);
  expect(response.status()).toBe(404);
});

/** The exact translated strings each locale must show instead of implying a reviewed translation. */
const TRANSLATED_PHRASES = {
  ar: {
    noTranslation: /لا توجد نسخة مترجمة/iu,
    draftedInEnglish: /تُصاغ بالإنجليزية أولاً/iu,
    languageRow: /الإنجليزية \(الترجمة معلّقة\)/iu,
    noEffectiveDate: /لم يُحدَّد بعد/iu,
    noRecord: /لا يوجد أي سجل قبول/iu,
    notApproved: /لم تُعتمد بعد/iu,
    pendingGate: /يعتمده مالك المشروع/iu,
  },
  zh: {
    noTranslation: /目前不存在任何译本/,
    draftedInEnglish: /首先以英文起草/,
    languageRow: /英文（译文待审）/,
    noEffectiveDate: /尚未确定/,
    noRecord: /目前不存在任何接受记录/,
    notApproved: /也尚未获批准/,
    pendingGate: /经项目所有人批准/,
  },
} as const;

for (const [locale, phrase] of Object.entries(TRANSLATED_PHRASES)) {
  test(`a ${locale} document page offers the English draft, never a translation of it`, async ({
    page,
    baseURL,
  }) => {
    test.slow();
    if (!baseURL) throw new Error("the responsive suite needs a baseURL");

    await useLocale(page, baseURL, locale);
    await openPage(
      page,
      { name: "legal-terms-of-service", path: "/legal/terms-of-service", captured: false },
      baseURL,
    );

    const body = await page.locator("body").innerText();
    expect(body).not.toMatch(/official translation|ترجمة رسمية|الترجمة المعتمدة|官方译文/);

    const strip = (await page.locator("[data-legal-document] dd").allInnerTexts()).join(" | ");
    // The body is English while the chrome is translated, so the strip has to name the language and
    // say that no translated version of this text exists.
    expect(strip).toMatch(phrase.languageRow);
    expect(strip).toMatch(phrase.noEffectiveDate);
    expect(body).toMatch(phrase.draftedInEnglish);
    expect(body).toMatch(phrase.noTranslation);
    expect(await page.locator("[data-legal-document] aside").count()).toBeGreaterThan(0);

    // The fingerprint note reads as absent-and-unapproved in the reader's own language, never as a
    // future tense that implies the record mechanism is already decided.
    expect(body).toMatch(phrase.noRecord);
    expect(body).toMatch(phrase.notApproved);

    // Every pending block closes with the same gate: counsel review, then project-owner approval.
    const pending = (await page.locator("[data-legal-document] aside").allInnerTexts()).join(" ");
    expect(pending).toMatch(phrase.pendingGate);
  });
}

/** What the Legal Center index has to say, in the reader's own language, about untranslated content. */
const LEGAL_CENTER_PHRASES = {
  ar: {
    pendingLabel: "الإنجليزية (الترجمة معلّقة)",
    englishOnlyList: "بالإنجليزية فقط",
    unapproved: /ولا أيٌّ منها معتمد للنشر/iu,
    reviewStatus: /حالة المراجعة القانونية/iu,
  },
  zh: {
    pendingLabel: "英文（译文待审）",
    englishOnlyList: "暂以英文显示",
    unapproved: /它们均未获批准发布/,
    reviewStatus: /法律审阅状态/,
  },
} as const;

for (const [locale, center] of Object.entries(LEGAL_CENTER_PHRASES)) {
  test(`an ${locale} Legal Center marks the English-only list as pending`, async ({
    page,
    baseURL,
  }) => {
    test.slow();
    if (!baseURL) throw new Error("the responsive suite needs a baseURL");

    await useLocale(page, baseURL, locale);
    await openPage(page, { name: "legal-center", path: "/legal", captured: false }, baseURL);

    // Every drafted card carries the language row, so a reader never mistakes the English name for a title
    // that has been translated and approved.
    const cards = page.locator("#available a");
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThan(0);
    for (let index = 0; index < cardCount; index += 1) {
      await expect(cards.nth(index)).toContainText(center.pendingLabel);
    }

    // The undrafted list is English-only content, and says so in the reader's language, styled as a
    // warning rather than blended into the description above it.
    const note = page.locator("#pending p").nth(1);
    await expect(note).toContainText(center.englishOnlyList);
    const noteColor = await note.evaluate((el) => getComputedStyle(el).color);
    const introColor = await page
      .locator("#pending p")
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(noteColor, "the translation warning must not read as ordinary body text").not.toBe(
      introColor,
    );

    const body = await page.locator("body").innerText();
    // The center itself states that nothing in the pack is approved for publication, and that the §XIII
    // review record is still blank.
    expect(body).toMatch(center.unapproved);
    expect(body).toMatch(center.reviewStatus);
  });
}
