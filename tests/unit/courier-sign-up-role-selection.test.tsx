import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/identity/actions", () => ({
  signUpAction: vi.fn(),
}));

vi.mock("@/i18n/client", () => ({
  useT: () => (key: string) => key,
}));

import { SignUpForm } from "@/components/auth/sign-up-form";

describe("Create Account role selection", () => {
  it("opens on the role choice alone, with no details field in view", () => {
    render(<SignUpForm />);

    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByLabelText(/auth\.buyProducts/)).not.toBeChecked();
    expect(screen.getByLabelText(/auth\.sellProducts/)).not.toBeChecked();
    expect(screen.getByLabelText(/auth\.courierRole/)).not.toBeChecked();
    expect(screen.queryByText("auth.deliveryCompanyRole")).not.toBeInTheDocument();

    // Nothing pre-selected means nothing is answered for the applicant, and the
    // details stay in the form until a role picks them up.
    expect(screen.getByLabelText("auth.name").closest("[hidden]")).not.toBeNull();
    expect(screen.getByLabelText("auth.email").closest("[hidden]")).not.toBeNull();
    expect(screen.getByLabelText("auth.password").closest("[hidden]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "common.next" })).not.toBeInTheDocument();
  });

  it("advances to the details step when a role is chosen", () => {
    render(<SignUpForm />);

    fireEvent.click(screen.getByLabelText(/auth\.sellProducts/));

    expect(screen.getByLabelText(/auth\.sellProducts/)).toBeChecked();
    expect(screen.getByLabelText(/auth\.buyProducts/)).not.toBeChecked();
    expect(screen.getByLabelText("auth.name").closest("[hidden]")).toBeNull();
    expect(screen.getByText("auth.stepBasics")).toBeInTheDocument();
  });

  it("returns to the role step without losing the answers already typed", () => {
    render(<SignUpForm />);

    fireEvent.click(screen.getByLabelText(/auth\.sellProducts/));
    fireEvent.change(screen.getByLabelText("auth.name"), { target: { value: "Amina Juma" } });

    fireEvent.click(screen.getByRole("button", { name: "auth.changeRole" }));

    expect(screen.getByLabelText(/auth\.sellProducts/)).toBeChecked();
    expect(screen.getByLabelText("auth.name").closest("[hidden]")).not.toBeNull();

    fireEvent.click(screen.getByLabelText(/auth\.buyProducts/));

    expect(screen.getByLabelText("auth.name").closest("[hidden]")).toBeNull();
    expect(screen.getByLabelText("auth.name")).toHaveValue("Amina Juma");
  });

  it("gives a seller the review step before submission", () => {
    render(<SignUpForm initialAccountType="SELLER" />);

    expect(screen.getByLabelText(/auth\.sellProducts/)).toBeChecked();

    fireEvent.change(screen.getByLabelText("auth.name"), { target: { value: "Amina Juma" } });
    fireEvent.change(screen.getByLabelText("auth.email"), {
      target: { value: "amina@example.com" },
    });
    fireEvent.change(screen.getByLabelText("auth.password"), {
      target: { value: "twelve-characters" },
    });
    fireEvent.change(screen.getByLabelText("auth.confirmPassword"), {
      target: { value: "twelve-characters" },
    });

    fireEvent.click(screen.getByRole("button", { name: "common.next" }));

    expect(screen.getByText("auth.stepReview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "auth.createAnAccount" })).toBeInTheDocument();
  });

  it("offers buyer, seller and independent courier accounts only", () => {
    render(<SignUpForm />);

    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByLabelText(/auth\.buyProducts/)).toBeInTheDocument();
    expect(screen.getByLabelText(/auth\.sellProducts/)).toBeInTheDocument();
    expect(screen.getByLabelText(/auth\.courierRole/)).toBeInTheDocument();
    expect(screen.queryByText("auth.deliveryCompanyRole")).not.toBeInTheDocument();
  });

  it("opens with the courier role when the page presets it", () => {
    render(<SignUpForm initialAccountType="COURIER" />);

    expect(screen.getByLabelText(/auth\.courierRole/)).toBeChecked();
    expect(screen.getByLabelText(/auth\.buyProducts/)).not.toBeChecked();

    fireEvent.change(screen.getByLabelText("auth.name"), { target: { value: "Amina Juma" } });
    fireEvent.change(screen.getByLabelText("auth.email"), {
      target: { value: "amina@example.com" },
    });
    fireEvent.change(screen.getByLabelText("auth.phone"), {
      target: { value: "+255 754 123 456" },
    });
    fireEvent.change(screen.getByLabelText("auth.password"), {
      target: { value: "twelve-characters" },
    });
    fireEvent.change(screen.getByLabelText("auth.confirmPassword"), {
      target: { value: "twelve-characters" },
    });

    fireEvent.click(screen.getByRole("button", { name: "common.next" }));

    expect(screen.getByLabelText("auth.legalName").closest("[hidden]")).toBeNull();
  });

  it("shows only the active courier step and keeps the rest in the form", () => {
    render(<SignUpForm />);

    expect(screen.queryByLabelText("auth.legalName")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/auth\.courierRole/));

    expect(screen.getByLabelText("auth.name").closest("[hidden]")).toBeNull();
    expect(screen.getByLabelText("auth.legalName").closest("[hidden]")).not.toBeNull();
    expect(screen.getByLabelText("auth.nationalIdDocument").closest("[hidden]")).not.toBeNull();
    expect(
      screen.getByLabelText("auth.vehicleRegistrationDocument").closest("[hidden]"),
    ).not.toBeNull();
    expect(screen.getByLabelText("auth.courierServiceAreas").closest("[hidden]")).not.toBeNull();

    expect(screen.getByLabelText("auth.availabilityPreference")).toBeInTheDocument();
    expect(screen.getByLabelText("auth.emergencyContactName")).toBeInTheDocument();
    expect(screen.getByLabelText("auth.nationalIdNumber")).toBeInTheDocument();
    expect(screen.getByLabelText("auth.licenceClass")).toBeInTheDocument();
    expect(screen.getByLabelText("auth.vehicleCapacityKg")).toBeInTheDocument();
    expect(screen.queryByLabelText("auth.courierServicePreferences")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/auth\.buyProducts/));

    expect(screen.queryByLabelText("auth.legalName")).not.toBeInTheDocument();
  });

  it("enforces required answers only on the step that owns them", () => {
    render(<SignUpForm />);
    fireEvent.click(screen.getByLabelText(/auth\.courierRole/));

    expect(screen.getByLabelText("auth.name")).toBeRequired();
    expect(screen.getByLabelText("auth.email")).toBeRequired();
    expect(screen.getByLabelText("auth.phone")).toBeRequired();

    expect(screen.getByLabelText("auth.legalName")).not.toBeRequired();
    expect(screen.getByLabelText("auth.nationalIdDocument")).not.toBeRequired();
    expect(screen.getByLabelText("auth.vehicleType")).not.toBeRequired();
    expect(screen.getByLabelText("auth.serviceRegion")).not.toBeRequired();
  });

  it("stays on the basics step until its answers are complete", () => {
    render(<SignUpForm />);
    fireEvent.click(screen.getByLabelText(/auth\.courierRole/));

    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    expect(screen.getByLabelText("auth.legalName").closest("[hidden]")).not.toBeNull();

    fireEvent.change(screen.getByLabelText("auth.name"), { target: { value: "Amina Juma" } });
    fireEvent.change(screen.getByLabelText("auth.email"), {
      target: { value: "amina@example.com" },
    });
    fireEvent.change(screen.getByLabelText("auth.phone"), {
      target: { value: "+255 754 123 456" },
    });
    fireEvent.change(screen.getByLabelText("auth.password"), {
      target: { value: "twelve-characters" },
    });
    fireEvent.change(screen.getByLabelText("auth.confirmPassword"), {
      target: { value: "twelve-characters" },
    });

    fireEvent.click(screen.getByRole("button", { name: "common.next" }));

    expect(screen.getByLabelText("auth.legalName").closest("[hidden]")).toBeNull();
    expect(screen.getByLabelText("auth.residentialAddress")).toBeRequired();
  });
});
