import { useRouter } from "next/navigation";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/identity/actions", () => ({
  signUpAction: vi.fn(),
}));
vi.mock("@/features/legal/actions", () => ({ acceptLegalDocumentsAction: vi.fn() }));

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

  it("advances to the details step when a buyer role is chosen", () => {
    render(<SignUpForm />);

    fireEvent.click(screen.getByLabelText(/auth\.buyProducts/));

    expect(screen.getByLabelText(/auth\.buyProducts/)).toBeChecked();
    expect(screen.getByLabelText(/auth\.sellProducts/)).not.toBeChecked();
    expect(screen.getByLabelText("auth.name").closest("[hidden]")).toBeNull();
    expect(screen.getByText("auth.stepBasics")).toBeInTheDocument();
  });

  it("returns to the role step without losing the answers already typed", () => {
    render(<SignUpForm />);

    fireEvent.click(screen.getByLabelText(/auth\.buyProducts/));
    fireEvent.change(screen.getByLabelText("auth.name"), { target: { value: "Amina Juma" } });

    fireEvent.click(screen.getByRole("button", { name: "auth.changeRole" }));

    expect(screen.getByLabelText(/auth\.buyProducts/)).toBeChecked();
    expect(screen.getByLabelText("auth.name").closest("[hidden]")).not.toBeNull();

    // Stepping back to an already-chosen role cannot be a dead end: the radio fires no change
    // event when it is already selected, so the step needs its own way forward.
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));

    expect(screen.getByLabelText("auth.name").closest("[hidden]")).toBeNull();
    expect(screen.getByLabelText("auth.name")).toHaveValue("Amina Juma");
  });

  it("sends a seller applicant to the page-per-step registration instead of this form", () => {
    const push = vi.fn();
    vi.mocked(useRouter).mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>);

    render(<SignUpForm />);
    fireEvent.click(screen.getByLabelText(/auth\.sellProducts/));

    // The seller application is one URL per step, so a refresh, a browser-back and a late server
    // error each stay on the page that owns the field instead of reopening this wizard.
    expect(push).toHaveBeenCalledWith("/vendor/register/account");
    expect(screen.getByLabelText(/auth\.sellProducts/)).not.toBeChecked();
    expect(screen.getByLabelText("auth.name").closest("[hidden]")).not.toBeNull();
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
