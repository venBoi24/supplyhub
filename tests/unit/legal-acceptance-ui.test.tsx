// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ui = vi.hoisted(() => ({ publish: [] as string[] }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/account/settings",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/i18n/server", async () => {
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return {
    getServerI18n: async () => ({
      t: defaultTranslator,
      locale: "en",
      dir: "ltr",
      formatDate: (value: unknown) => String(value),
    }),
  };
});
// The acceptance action is a server module; this suite only asks what the surface requests.
vi.mock("@/features/legal/actions", () => ({
  acceptLegalDocumentsAction: async () => ({ status: "idle" }),
}));
vi.mock("@/components/storefront/page-shell", () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/content/legal/registry", async () => {
  const real =
    (await import("@/content/legal/registry")) as typeof import("@/content/legal/registry");

  return {
    ...real,
    // Publication is the single fact every acceptance surface branches on, so the suite has to be able
    // to move the pack toward published without touching the drafted wording.
    get legalDocuments() {
      return real.legalDocuments.map((document) =>
        ui.publish.includes(document.code)
          ? { ...document, status: "PUBLISHED" as const }
          : document,
      );
    },
  };
});

import { LegalDocumentView } from "@/components/legal/legal-document";
import LegalCenterPage from "@/app/(storefront)/legal/page";
import { fingerprintLabel, legalDocuments } from "@/content/legal/registry";
import type { PublishedLegalDocument } from "@/content/legal/registry";
import { LegalAcceptanceChecks, LegalAcceptanceForm } from "@/features/legal/legal-acceptance-form";
import { defaultTranslator as t } from "@/i18n/dictionary";
import { I18nProvider } from "@/i18n/client";
import { legalAcceptanceTickName, type LegalAcceptanceControl } from "@/features/legal/ticks";

/** The controls the server would hand a buyer today: everything the registry binds to that capacity. */
function controlsFor(role: "BUYER" | "SELLER"): LegalAcceptanceControl[] {
  return legalDocuments
    .filter((document) => (document.appliesTo as readonly string[]).includes(role))
    .map((document) => ({
      code: document.code,
      labelKey: document.labelKey,
      title: document.title,
      version: document.version,
      slug: document.slug,
      fingerprintLabel: fingerprintLabel(document.fingerprint),
    }));
}

const buyerControls = controlsFor("BUYER");

function renderClient(node: React.ReactElement) {
  return render(<I18nProvider>{node}</I18nProvider>);
}

async function renderServer(node: Promise<React.ReactElement>) {
  return render(<I18nProvider>{await node}</I18nProvider>);
}

function checkboxes() {
  return Array.from(document.querySelectorAll<HTMLInputElement>("input[type=checkbox]"));
}

beforeEach(() => {
  ui.publish = [];
});

describe("the acceptance controls", () => {
  it("asks for every document separately, with nothing answered in advance", () => {
    renderClient(
      <LegalAcceptanceChecks documents={buyerControls} heading={t("legal.acceptHeading")} />,
    );

    expect(
      checkboxes()
        .map((box) => box.name)
        .sort(),
    ).toEqual(buyerControls.map((control) => legalAcceptanceTickName(control.code)).sort());

    // A box that can be left unticked is a box that means something, so each is required, none is
    // pre-selected, and there is no bulk action that could stand in for reading them.
    for (const box of checkboxes()) {
      expect(box.checked, box.name).toBe(false);
      expect(box.required, box.name).toBe(true);
      expect(box.value).toBe("true");
    }
    expect(screen.queryByText(/select all/i)).toBeNull();
  });

  it("names the document each tick covers, with its version and title", () => {
    renderClient(<LegalAcceptanceChecks documents={buyerControls} />);

    for (const control of buyerControls) {
      const label = screen.getByText(t("legal.acceptCheckbox", { label: t(control.labelKey) }));
      const box = document.querySelector<HTMLInputElement>(
        `input[name="${legalAcceptanceTickName(control.code)}"]`,
      );
      expect(label.getAttribute("for")).toBe(box?.id);

      const meta = document.getElementById(`${legalAcceptanceTickName(control.code)}-meta`);
      expect(meta?.textContent).toContain(t("legal.acceptVersion", { version: control.version }));
      expect(meta?.textContent).toContain(control.title);
      expect(meta?.textContent).toContain(control.fingerprintLabel);
    }
  });

  it("identifies the wording by its short fingerprint and never ships the stored digest", () => {
    renderClient(<LegalAcceptanceChecks documents={buyerControls} />);

    const text = document.body.textContent ?? "";

    for (const entry of legalDocuments.filter((document) => document.appliesTo.includes("BUYER"))) {
      expect(entry.fingerprint.length).toBeGreaterThan(12);
      expect(text).not.toContain(entry.fingerprint);
      expect(text).toContain(fingerprintLabel(entry.fingerprint));
    }
  });

  it("links each document so a person can read what they are agreeing to", () => {
    renderClient(<LegalAcceptanceChecks documents={buyerControls} />);

    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href^='/legal/']"));
    expect(links.map((link) => link.getAttribute("href")).sort()).toEqual(
      buyerControls.map((control) => `/legal/${control.slug}`).sort(),
    );
    // It opens beside the form so the unfinished registration stays on screen, and the target cannot
    // reach back into the page that linked to it.
    for (const link of links) {
      expect(link.target).toBe("_blank");
      expect(link.rel).toContain("noreferrer");
    }
  });

  it("offers no control at all while nothing in the capacity is published", () => {
    // Inertness has to hold in the DOM and not only in the write path: a registration form keeps the
    // shape it had before this feature existed.
    const { container } = renderClient(
      <LegalAcceptanceChecks documents={[]} heading={t("legal.acceptHeading")} />,
    );

    expect(container.innerHTML).toBe("");
    expect(checkboxes()).toHaveLength(0);
  });

  it("asks about a republished document again, beside the new version label", () => {
    const republished = buyerControls.map((control, index) =>
      index === 0 ? { ...control, version: "2.0" } : control,
    );

    renderClient(<LegalAcceptanceChecks documents={republished} />);

    expect(checkboxes()).toHaveLength(republished.length);
    expect(document.body.textContent).toContain(
      t("legal.acceptVersion", { version: republished[0]?.version ?? "" }),
    );
  });

  it("bundles no consent of any other kind into the acceptance", () => {
    renderClient(<LegalAcceptanceForm documents={buyerControls} />);

    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>("input"));
    expect(inputs).toHaveLength(buyerControls.length);
    for (const input of inputs) {
      expect(input.type).toBe("checkbox");
      expect(input.name).toMatch(/^legalAcceptance:/);
    }
    expect(document.body.textContent).not.toMatch(/marketing|newsletter/i);
  });
});

describe("the self-service acceptance form", () => {
  it("renders the ticks it was given and one way to record them", () => {
    renderClient(<LegalAcceptanceForm documents={buyerControls} />);

    const form = document.querySelector("form[data-legal-acceptance='form']");
    expect(form).not.toBeNull();
    expect(form?.querySelector("button")).not.toBeNull();
    expect(screen.getByText(t("legal.acceptSubmit"))).toBeInTheDocument();
  });

  it("says so when there is nothing outstanding instead of showing an empty box", () => {
    renderClient(<LegalAcceptanceForm documents={[]} note={t("legal.acceptNothingOutstanding")} />);

    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector("[data-legal-acceptance='nothing']")).not.toBeNull();
    expect(screen.getByText(t("legal.acceptNothingOutstanding"))).toBeInTheDocument();
  });

  it("tells a returning account that it is already current", () => {
    renderClient(<LegalAcceptanceForm documents={[]} note={t("legal.acceptCurrentNote")} />);

    expect(screen.getByText(t("legal.acceptCurrentNote"))).toBeInTheDocument();
  });
});

describe("a document page states its own approval status", () => {
  /**
   * The pending-decision notes render through an async server component, which react-dom cannot mount
   * in a browser realm. The status strip under test does not depend on them, so the body arrives with
   * those gaps removed and everything else exactly as the registry stores it.
   */
  function viewDocument(over: Record<string, unknown>) {
    const terms = legalDocuments.find((document) => document.code === "TERMS_OF_SERVICE");
    const body = terms?.body;
    if (!terms || !body) {
      throw new Error("the registry must carry the general terms and a body for them");
    }

    return {
      ...terms,
      body: {
        ...body,
        // The pending-decision note renders on truthiness, so clearing the field is the strip.
        sections: body.sections.map((section) => ({ ...section, pending: undefined })),
      },
      ...over,
    } as unknown as PublishedLegalDocument;
  }

  it("keeps a draft marked as a draft", async () => {
    await renderServer(
      LegalDocumentView({ legalDocument: viewDocument({ status: "DRAFT_UNPUBLISHED" }) }),
    );

    expect(document.querySelector("[data-legal-status='DRAFT_UNPUBLISHED']")).not.toBeNull();
    expect(screen.getByText(t("legal.statusDraft"))).toBeInTheDocument();
    expect(screen.getByText(t("legal.draftNoticeBody"))).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(t("legal.publishedNoticeTitle"));
  });

  it("drops the working-draft warning once that text is published", async () => {
    await renderServer(
      LegalDocumentView({
        legalDocument: viewDocument({ status: "PUBLISHED", effectiveFrom: "2026-12-10" }),
      }),
    );

    expect(document.querySelector("[data-legal-status='PUBLISHED']")).not.toBeNull();
    expect(screen.getByText(t("legal.publishedNoticeTitle"))).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(t("legal.draftNoticeBody"));
    // A published document has to show the date it starts governing, not a placeholder.
    expect(document.body.textContent).toContain("2026-12-10");
  });
});

describe("the legal index states the pack status instead of assuming it", () => {
  it("says every document is a draft while that is the truth", async () => {
    await renderServer(Promise.resolve(LegalCenterPage()));

    expect(screen.getByText(t("legal.draftNoticeTitle"))).toBeInTheDocument();
    expect(screen.getByText(t("legal.centerDraftBody"))).toBeInTheDocument();
    expect(screen.getAllByText(t("legal.statusDraft")).length).toBeGreaterThan(1);
    expect(document.body.textContent).not.toContain(t("legal.statusPublished"));
  });

  it("counts the drafts that remain once part of the pack is published", async () => {
    ui.publish = ["TERMS_OF_SERVICE", "PRIVACY_POLICY"];

    await renderServer(Promise.resolve(LegalCenterPage()));

    const draftsLeft = legalDocuments.filter((document) => document.status !== "PUBLISHED").length;

    expect(screen.getByText(t("legal.centerMixedTitle"))).toBeInTheDocument();
    expect(
      screen.getByText(t("legal.centerMixedBody", { count: String(draftsLeft) })),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Every document below is a draft");
    expect(document.body.textContent).not.toContain(t("legal.reviewStatus"));
    // Both states are visible at once: published rows say Published, drafts keep saying Working draft.
    expect(screen.getAllByText(t("legal.statusPublished")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t("legal.statusDraft")).length).toBe(draftsLeft);
  });

  it("retires the draft banner entirely once the whole pack is published", async () => {
    ui.publish = legalDocuments.map((document) => document.code);

    await renderServer(Promise.resolve(LegalCenterPage()));

    expect(document.body.textContent).not.toContain(t("legal.centerDraftBody"));
    expect(document.body.textContent).not.toContain(t("legal.centerMixedBody", { count: "0" }));
    expect(screen.getAllByText(t("legal.statusPublished")).length).toBe(legalDocuments.length);
  });
});
