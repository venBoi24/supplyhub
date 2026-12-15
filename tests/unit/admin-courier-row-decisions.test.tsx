// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";
import type { ServerI18n } from "@/i18n/server";
import { initialFormState, type FormState } from "@/features/identity/form-state";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { CourierDecisionControls } from "@/app/admin/delivery/_ui/panels";

function translate(key: string) {
  const value = key.split(".").reduce<unknown>((current, part) => {
    if (current && typeof current === "object" && part in current) {
      return (current as Record<string, unknown>)[part];
    }
    return undefined;
  }, en);
  return typeof value === "string" ? value : key;
}

const t = translate as ServerI18n["t"];

const decisionAction = vi.fn(async (): Promise<FormState> => initialFormState);

function renderRow(props: { applicationStatus: string; reviewOpen: boolean; canApprove: boolean }) {
  return render(
    <ul>
      <li>
        <CourierDecisionControls
          decisionAction={decisionAction}
          applicationId="app-1"
          applicationStatus={props.applicationStatus}
          reviewOpen={props.reviewOpen}
          canApprove={props.canApprove}
          t={t}
        />
      </li>
    </ul>,
  );
}

function formFor(buttonLabel: string) {
  const button = screen.getByRole("button", { name: buttonLabel });
  const form = button.closest("form");
  if (!form) throw new Error(`no form behind "${buttonLabel}"`);
  return form;
}

describe("admin courier row decisions", () => {
  it("offers approve and reject on the row of a reviewable, approvable application", () => {
    renderRow({ applicationStatus: "PENDING_REVIEW", reviewOpen: true, canApprove: true });

    const approve = formFor("Approve application");
    expect(approve.querySelector('input[name="applicationId"]')?.getAttribute("value")).toBe(
      "app-1",
    );
    expect(approve.querySelector('input[name="decision"]')?.getAttribute("value")).toBe("APPROVED");
    const confirm = approve.querySelector<HTMLInputElement>('input[name="confirm"]');
    expect(confirm).not.toBeNull();
    expect(confirm?.hasAttribute("required")).toBe(true);

    const reject = formFor("Reject application");
    expect(reject.querySelector('input[name="decision"]')?.getAttribute("value")).toBe("REJECTED");
    const note = reject.querySelector<HTMLTextAreaElement>('textarea[name="note"]');
    expect(note).not.toBeNull();
    expect(note?.hasAttribute("required")).toBe(true);
  });

  it("withholds approval but keeps rejection when the document pack is not approved", () => {
    renderRow({ applicationStatus: "PENDING_REVIEW", reviewOpen: true, canApprove: false });

    expect(screen.queryByRole("button", { name: "Approve application" })).toBeNull();
    expect(screen.getByText(translate("delivery.documentGate.approvalLocked"))).toBeDefined();
    expect(
      formFor("Reject application").querySelector<HTMLInputElement>('input[name="decision"]')
        ?.value,
    ).toBe("REJECTED");
  });

  it("records no decision for an application that was never handed in", () => {
    renderRow({ applicationStatus: "DRAFT", reviewOpen: false, canApprove: false });

    expect(document.querySelectorAll("form")).toHaveLength(0);
    expect(screen.getByText(translate("delivery.admin.rowDraft"))).toBeDefined();
  });

  it("offers only the confirmed reversal on an approved row", () => {
    renderRow({ applicationStatus: "APPROVED", reviewOpen: false, canApprove: false });

    expect(screen.queryByRole("button", { name: "Approve application" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject application" })).toBeNull();
    expect(screen.getByText(translate("delivery.admin.rowApproved"))).toBeDefined();

    const form = formFor("Return to review");
    expect(
      [...document.querySelectorAll<HTMLInputElement>('input[name="decision"]')].map(
        (input) => input.value,
      ),
    ).toEqual(["PENDING_REVIEW"]);
    expect(form.querySelector('input[name="applicationId"]')?.getAttribute("value")).toBe("app-1");
    const confirm = form.querySelector<HTMLInputElement>('input[name="confirm"]');
    expect(confirm?.hasAttribute("required")).toBe(true);
  });

  it("explains a file that waits on the delivery person instead of offering a dead button", () => {
    for (const applicationStatus of ["REJECTED", "RESUBMISSION_REQUIRED", "SUSPENDED"]) {
      const { container, unmount } = renderRow({
        applicationStatus,
        reviewOpen: false,
        canApprove: false,
      });
      expect(container.querySelectorAll("form")).toHaveLength(0);
      unmount();
    }
  });
});
