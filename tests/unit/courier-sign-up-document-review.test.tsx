import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/identity/actions", () => ({
  signUpAction: vi.fn(),
}));

vi.mock("@/i18n/client", () => ({
  useT: () => (key: string) => key,
}));

import { SignUpForm } from "@/components/auth/sign-up-form";

function setText(name: string, value: string) {
  const el = screen.getByLabelText(new RegExp(`^${name}$`)) as HTMLInputElement;
  fireEvent.change(el, { target: { value } });
}

function attachFile(name: string, fileName: string) {
  const input = screen.getByLabelText(new RegExp(`^${name}$`)) as HTMLInputElement;
  const file = new File(["bytes"], fileName, { type: "application/pdf" });
  Object.defineProperty(input, "files", { value: [file], configurable: true, writable: true });
  fireEvent.change(input);

  // jsdom reports "Constraints not satisfied" for a required file input even once
  // files are present, so the step gate is lifted here. The real browser enforces it,
  // and what this test targets is that the picker name reaches the review summary.
  input.required = false;
}

function next() {
  fireEvent.click(screen.getByRole("button", { name: "common.next" }));
}

function chooseFirstOption(label: string) {
  const select = screen.getByLabelText(new RegExp(`^${label}$`)) as HTMLSelectElement;
  fireEvent.change(select, { target: { value: select.options[1]?.value ?? "" } });
}

function atStep(titleKey: string) {
  const reached = screen.queryByRole("heading", { name: titleKey });
  if (reached) return;

  const blocked = Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      "form [name]",
    ),
  )
    .filter((el) => !el.closest("div[hidden]"))
    .filter((el) => el.willValidate && !el.checkValidity())
    .map((el) => `${el.getAttribute("name")}(${el.validationMessage})`);

  throw new Error(
    `wizard did not advance to "${titleKey}"; blocked by: ${blocked.join(", ") || "unknown"}`,
  );
}

describe("Courier wizard review", () => {
  it("lists the attached documents by name on the review step", () => {
    render(<SignUpForm initialAccountType="COURIER" />);

    setText("auth.name", "Test Courier One");
    setText("auth.email", "test.courier.one@example.com");
    setText("auth.phone", "+255 700 000 111");
    setText("auth.password", "twelve-character-pw");
    setText("auth.confirmPassword", "twelve-character-pw");
    next();
    atStep("auth.courierSectionPersonal");

    setText("auth.legalName", "Test Courier One Ltd");
    setText("auth.dateOfBirth", "1994-03-12");
    setText("auth.residentialAddress", "Plot 44, Mwananyamala, Dar es Salaam");
    next();
    atStep("auth.courierSectionIdentity");

    attachFile("auth.nationalIdDocument", "nida-card.pdf");
    setText("auth.nationalIdNumber", "NIDA-TEST-0001");
    setText("auth.drivingLicenceNumber", "DL-TEST-999");
    setText("auth.licenceClass", "B1");
    next();
    atStep("auth.courierSectionVehicle");

    chooseFirstOption("auth.vehicleType");
    setText("auth.vehiclePlateNumber", "TZ-TEST-1234");
    setText("auth.vehicleCapacityKg", "180");
    next();
    atStep("auth.courierSectionService");

    setText("auth.serviceRegion", "Dar es Salaam");
    setText("auth.serviceDistrict", "Kinondoni");
    next();
    atStep("auth.stepReview");

    const summary = screen.getByText("auth.courierDocumentsSummary");
    const row = summary.parentElement;
    if (!row) throw new Error("documents summary row label is not inside a row");

    expect(within(row).getByText(/nida-card\.pdf/)).toBeInTheDocument();
    expect(row.textContent).toContain("auth.nationalIdDocument");
  });

  it("says so when no documents were attached", () => {
    render(<SignUpForm initialAccountType="COURIER" />);

    setText("auth.name", "Test Courier Two");
    setText("auth.email", "test.courier.two@example.com");
    setText("auth.phone", "+255 700 000 222");
    setText("auth.password", "twelve-character-pw");
    setText("auth.confirmPassword", "twelve-character-pw");
    next();

    setText("auth.legalName", "Test Courier Two Ltd");
    setText("auth.residentialAddress", "Plot 7, Arusha");
    next();

    const nationalId = screen.getByLabelText(/^auth\.nationalIdDocument$/) as HTMLInputElement;
    nationalId.required = false;
    next();

    chooseFirstOption("auth.vehicleType");
    next();

    setText("auth.serviceRegion", "Arusha");
    setText("auth.serviceDistrict", "Arusha City");
    next();

    expect(screen.getByText("auth.courierDocumentsNone")).toBeInTheDocument();
  });
});
