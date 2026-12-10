import { useRouter } from "next/navigation";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/identity/actions", () => ({
  signUpAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn() })),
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

  it("lets a seller through the details step without a phone number", () => {
    render(<SignUpForm initialAccountType="SELLER" />);

    // Both the buyer and the seller schema accept an absent phone, so demanding one in
    // this form would stop a registration the server is happy to finish.
    expect(screen.getByLabelText("auth.phone")).not.toBeRequired();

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
  });

  it("offers buyer, seller and independent courier accounts only", () => {
    render(<SignUpForm />);

    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByLabelText(/auth\.buyProducts/)).toBeInTheDocument();
    expect(screen.getByLabelText(/auth\.sellProducts/)).toBeInTheDocument();
    expect(screen.getByLabelText(/auth\.courierRole/)).toBeInTheDocument();
    expect(screen.queryByText("auth.deliveryCompanyRole")).not.toBeInTheDocument();
  });

  it("sends a courier applicant to the page-per-step registration instead of this form", () => {
    const push = vi.fn();
    vi.mocked(useRouter).mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>);

    render(<SignUpForm />);
    fireEvent.click(screen.getByLabelText(/auth\.courierRole/));

    // The shared wizard owns no courier fields any more: a weak password used to survive
    // four more steps and four uploads before the server bounced it back here.
    expect(push).toHaveBeenCalledWith("/courier/register/account");
    expect(screen.queryByLabelText("auth.legalName")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("auth.nationalIdDocument")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/auth\.courierRole/)).not.toBeChecked();
  });
});
