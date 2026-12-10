// @vitest-environment jsdom

import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

vi.mock("@/i18n/client", () => ({ useT: () => defaultTranslator }));

import { PasswordInput } from "@/components/forms/password-input";

function field(container: HTMLElement) {
  return container.querySelector("input") as HTMLInputElement;
}

describe("PasswordInput minimum length", () => {
  it("raises a custom error while the value is shorter than minLength", () => {
    const { container } = render(<PasswordInput id="pw" minLength={12} />);
    const input = field(container);

    fireEvent.input(input, { target: { value: "elevenchars" } });

    expect(input.getAttribute("minlength")).toBe("12");
    expect(input.validity.customError).toBe(true);
    expect(input.checkValidity()).toBe(false);
    expect(input.validationMessage).toBe("Use at least 12 characters.");
  });

  it("clears its own error once the value reaches the minimum", () => {
    const { container } = render(<PasswordInput id="pw" minLength={12} />);
    const input = field(container);

    fireEvent.input(input, { target: { value: "elevenchars" } });
    fireEvent.input(input, { target: { value: "twelve-chars" } });

    expect(input.validity.customError).toBe(false);
    expect(input.checkValidity()).toBe(true);
  });

  it("leaves a caller-set error alone, so a confirmation mismatch keeps its message", () => {
    const { container } = render(
      <PasswordInput
        id="pw"
        minLength={12}
        onInput={(event) => {
          event.currentTarget.setCustomValidity("Passwords do not match.");
        }}
      />,
    );
    const input = field(container);

    fireEvent.input(input, { target: { value: "twelve-chars" } });

    expect(input.validationMessage).toBe("Passwords do not match.");
  });

  it("ignores an empty value, which is the required rule's job", () => {
    const { container } = render(<PasswordInput id="pw" minLength={12} />);
    const input = field(container);

    fireEvent.input(input, { target: { value: "" } });

    expect(input.validity.customError).toBe(false);
  });

  it("forwards input to the caller when no minimum is given", () => {
    const onInput = vi.fn();
    const { container } = render(<PasswordInput id="pw" onInput={onInput} />);
    const input = field(container);

    fireEvent.input(input, { target: { value: "anything" } });

    expect(onInput).toHaveBeenCalledTimes(1);
    expect(input.validity.customError).toBe(false);
  });
});
