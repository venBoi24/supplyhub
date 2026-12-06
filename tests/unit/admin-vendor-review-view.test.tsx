// @vitest-environment jsdom

import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

/** The dotted-key lookup the server translator performs, without pulling in the cookie reader. */
function translate(key: string) {
  const value = key.split(".").reduce<unknown>((current, part) => {
    if (current && typeof current === "object" && part in current) {
      return (current as Record<string, unknown>)[part];
    }
    return undefined;
  }, en);
  return typeof value === "string" ? value : key;
}

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({
    t: translate,
    locale: "en",
    dir: "ltr",
    formatDate: (value: Date) => new Date(value).toISOString().slice(0, 10),
    formatDateTime: (value: Date) => new Date(value).toISOString(),
    formatCurrency: (value: unknown) => String(value),
    formatNumber: (value: unknown) => String(value),
  }),
}));

// The page's own authorization is `guards.test.ts`'s subject; here the question is what an
// administrator is shown once that check has passed.
vi.mock("@/server/auth/guards", () => ({
  requireAdmin: async () => ({ id: "admin-1", role: "ADMIN" }),
}));

const vendor = {
  id: "ef642676-f236-4171-b126-14bdcb16b535",
  name: "Nyota Basket & Clay Studio",
  companyName: "Nyota Pamoja Ventures",
  slug: "qoder-test-seller-202612061954",
  description: "Fictional studio storefront for onboarding tests.",
  monogram: "NB",
  location: "Makuburi, Ubungo Municipal, Dar es Salaam, Coastal Zone, 21493, Tanzania",
  city: null,
  street: null,
  address: "Makuburi, Ubungo Municipal, Dar es Salaam, Coastal Zone, 21493, Tanzania",
  latitude: -6.7962461,
  longitude: 39.203167,
  discipline: null,
  contactPhone: "+255240000111",
  businessType: "Manufacturer",
  businessDescription: "A fictional maker of hand-woven baskets and glazed ceramic tableware.",
  additionalInfo: "Synthetic QA record. This company does not exist.",
  intendedCategories: ["a", "b", "c"],
  businessLicenceKey: null,
  nidaKey: null,
  registrationCertKey: null,
  verificationStatus: "PENDING",
  verifiedAt: null,
  companyCompletedAt: new Date("2026-12-06T20:53:03.000Z"),
  shopCompletedAt: new Date("2026-12-06T20:53:29.000Z"),
  verificationSubmittedAt: null,
  status: "ONBOARDING",
  createdAt: new Date("2026-12-06T19:54:00.000Z"),
  reviewedAt: null,
  reviewNote: null,
  appealedAt: null,
  appealReason: null,
  appealReviewedAt: null,
  appealReviewNote: null,
  departments: [
    { categoryId: "a", category: { name: "Ceramics" } },
    { categoryId: "b", category: { name: "Leather goods" } },
    { categoryId: "c", category: { name: "Textiles" } },
  ],
  documents: [],
  owner: {
    id: "7c952eb6-cce7-498a-b23d-14c2b9f41e42",
    name: "Amina Juma",
    email: "qoder.seller.202612061954@example.com",
    role: "CUSTOMER",
  },
};

vi.mock("@/features/vendors/queries", () => ({
  getVendorById: async () => vendor,
}));

// The decision controls and the per-document form are covered by their own tests; they need a
// running action runtime that this render does not have.
vi.mock("@/components/vendors/vendor-review-actions", () => ({
  VendorReviewActions: () => null,
}));
vi.mock("@/components/delivery/action-form", () => ({
  ActionForm: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/vendors/actions", () => ({
  reviewVendorDocumentAction: async () => ({ status: "idle" }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("redirect:not-found");
  },
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import AdminVendorReviewPage from "@/app/admin/vendors/[vendorId]/page";

/**
 * The page is a server component, and React refuses an async component in `render()`
 * ("<ReviewContent> is an async Client Component"). So the review screen is produced the way the
 * runtime produces it — through the server renderer — and the resulting markup is mounted for the
 * queries. That keeps the assertion on what an administrator's browser receives rather than on a
 * hand-copied JSX tree.
 */
async function renderReview() {
  const { renderToReadableStream } = await import("react-dom/server");
  const stream = await renderToReadableStream(
    <AdminVendorReviewPage
      params={Promise.resolve({ vendorId: vendor.id })}
      searchParams={Promise.resolve({})}
    />,
    {
      onError: (error: unknown) => {
        console.error("[admin-review-render]", error);
      },
    },
  );
  // `allReady` waits for every suspended boundary, then reading to the end collects the markup the
  // administrator's browser would receive.
  await stream.allReady;
  const host = document.createElement("div");
  host.innerHTML = await new Response(stream).text();
  document.body.appendChild(host);
}

afterEach(() => {
  document.body.replaceChildren();
});

/**
 * What an administrator can actually see about a seller. The task this covers asked for the
 * account, company and shop answers to be visible in the review screen, not only in the database,
 * so every assertion below is a label the page renders next to a value the seller typed.
 */
describe("admin vendor review", () => {
  it("shows the account and the seller it belongs to", async () => {
    await renderReview();

    expect(screen.getByText(vendor.owner.name)).toBeInTheDocument();
    expect(screen.getByText(vendor.owner.email)).toBeInTheDocument();
    expect(screen.getByText("Owner Label")).toBeInTheDocument();
    // The handle is shown twice: as the page's own subtitle and inside the shop card.
    expect(screen.getAllByText(`/${vendor.slug}`).length).toBeGreaterThan(0);
  });

  it("shows the company answers from step two", async () => {
    await renderReview();

    expect(screen.getByText("Company details")).toBeInTheDocument();
    expect(screen.getByText(vendor.companyName)).toBeInTheDocument();
    expect(screen.getByText(vendor.businessType)).toBeInTheDocument();
    expect(screen.getByText(vendor.businessDescription)).toBeInTheDocument();
    expect(screen.getByText(vendor.additionalInfo)).toBeInTheDocument();
    expect(screen.getByText("Ceramics, Leather goods, Textiles")).toBeInTheDocument();
  });

  it("shows the shop answers from step three, including the pin", async () => {
    await renderReview();

    expect(screen.getByText("Shop details")).toBeInTheDocument();
    // The studio title is both the page heading and the shop card's answer.
    expect(screen.getAllByText(vendor.name).length).toBe(2);
    expect(screen.getByText(vendor.contactPhone)).toBeInTheDocument();
    expect(screen.getByText(vendor.description)).toBeInTheDocument();
    expect(screen.getByText(vendor.address)).toBeInTheDocument();
    expect(screen.getByText("-6.7962461, 39.203167")).toBeInTheDocument();
  });

  it("says no document has been uploaded instead of inventing one", async () => {
    await renderReview();

    expect(screen.getByText("No documents uploaded yet.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
