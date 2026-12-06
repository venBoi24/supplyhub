// @vitest-environment jsdom

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The form's auto-save reads the route, and `I18nProvider` reads the locale from it.
vi.mock("next/navigation", () => ({
  usePathname: () => "/vendor/onboarding/company",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

// Rendering the step must not submit it. The submit path is `seller-company-step.test.ts`.
vi.mock("@/features/vendors/onboarding-actions", () => ({
  saveCompanyStepAction: vi.fn(async () => ({ status: "idle" })),
}));

import { CompanyDetailsForm } from "@/components/vendor/company-details-form";
import { saveCompanyStepAction } from "@/features/vendors/onboarding-actions";
import { COMPANY_STEP_LIMITS } from "@/features/vendors/onboarding";
import { I18nProvider } from "@/i18n/client";

const CERAMICS = "6f1a2c34-0b0d-4a51-9cde-1b2f3a4c5d6e";
const TEXTILES = "2b7c9d10-4e5f-4a6b-8c9d-0e1f2a3b4c5d";
const departments = [
  { id: CERAMICS, name: "Ceramics" },
  { id: TEXTILES, name: "Textiles" },
];

let posts: string[] = [];

/** The page's own props, in the shapes the server hands them over. */
function renderForm(overrides: Partial<React.ComponentProps<typeof CompanyDetailsForm>> = {}) {
  return render(
    <I18nProvider>
      <CompanyDetailsForm
        defaultCompanyName="Nyota Pamoja Ventures"
        defaultBusinessType="Manufacturer"
        defaultDescription="We weave and sell cotton fabric."
        defaultAdditional={null}
        defaultDepartmentIds={[CERAMICS]}
        departments={departments}
        {...overrides}
      />
    </I18nProvider>,
  );
}

async function settle(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  posts = [];
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: unknown, init: RequestInit) => {
      posts.push(String(init.body));
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("company step rendering", () => {
  it("renders the whole form, Continue included", () => {
    renderForm();

    // Step two used to crash here on the department list, which replaced the entire form —
    // including the auto-save indicator this step exists for — with the error boundary.
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    expect(screen.getByLabelText("Company name")).toBeInTheDocument();
    expect(screen.getByLabelText("Products you intend to sell")).toBeInTheDocument();
    expect(screen.getByLabelText("Ceramics")).toBeInstanceOf(HTMLInputElement);
    expect(screen.getByText("Textiles")).toBeInTheDocument();
    // One default category is ticked, and the ceiling comes from the same constant the server
    // schema reads, so this line cannot drift the way a hardcoded "2 of 2" did.
    expect(
      screen.getByText(`1 of ${COMPANY_STEP_LIMITS.departments.max} categories selected`),
    ).toBeInTheDocument();
  });

  it("refuses a department list it cannot render as text", () => {
    renderForm({ departments: [], defaultDepartmentIds: [] });

    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(
      screen.getByText(`0 of ${COMPANY_STEP_LIMITS.departments.max} categories selected`),
    ).toBeInTheDocument();
    expect(screen.getByText("Select all categories that apply.")).toBeInTheDocument();
  });

  it("puts back what the seller left on their own row", () => {
    renderForm();

    expect(screen.getByLabelText("Company name")).toHaveValue("Nyota Pamoja Ventures");
    expect(screen.getByLabelText("Business type")).toHaveValue("Manufacturer");
    expect(screen.getByLabelText("Business description")).toHaveValue(
      "We weave and sell cotton fabric.",
    );
    expect(screen.getByLabelText("Ceramics")).toBeChecked();
    expect(screen.getByLabelText("Textiles")).not.toBeChecked();
    expect(screen.getByLabelText("Additional details")).toHaveValue("");
  });

  it("saves what is typed without a button press, and submits nothing", async () => {
    renderForm();
    const company = screen.getByLabelText("Company name");

    fireEvent.change(company, { target: { value: "Nyota Pamoja Ventures Ltd" } });
    await settle(1_500);

    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]!)).toEqual({
      step: "company",
      values: {
        companyName: "Nyota Pamoja Ventures Ltd",
        businessType: "Manufacturer",
        businessTypeOther: "",
        businessDescription: "We weave and sell cotton fabric.",
        additionalDetails: "",
        departmentIds: [CERAMICS],
      },
    });
    expect(saveCompanyStepAction).not.toHaveBeenCalled();
  });

  it("keeps a ticked department in the draft and out of nothing", async () => {
    renderForm();
    const textiles = screen.getByLabelText("Textiles");

    fireEvent.click(textiles);
    expect(textiles).toBeChecked();
    await settle(1_500);

    expect(JSON.parse(posts[0]!).values.departmentIds).toEqual([CERAMICS, TEXTILES]);
    expect(saveCompanyStepAction).not.toHaveBeenCalled();
  });

  it("asks for a category before it will complete the step", async () => {
    renderForm({ defaultDepartmentIds: [] });
    const company = screen.getByLabelText("Company name");
    fireEvent.change(company, { target: { value: "Nyota Pamoja Ventures" } });

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // The words come from the dictionary, so a missing key would show the raw key here.
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one category.");
    expect(screen.getByLabelText("Ceramics")).toHaveFocus();
    expect(saveCompanyStepAction).not.toHaveBeenCalled();
  });

  it("caps the department boxes at the number the server allows", () => {
    renderForm({
      departments: Array.from({ length: COMPANY_STEP_LIMITS.departments.max }, (_, i) => ({
        id: `${i}`,
        name: `Category ${i}`,
      })),
    });

    expect(screen.getAllByRole("checkbox")).toHaveLength(COMPANY_STEP_LIMITS.departments.max);
  });
});
