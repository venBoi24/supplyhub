// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";
import type { ServerI18n } from "@/i18n/server";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { DeliveryNav } from "@/app/admin/delivery/_ui/panels";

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

describe("admin delivery navigation", () => {
  it("links the courier applications approval queue from every delivery screen", () => {
    render(<DeliveryNav active="/admin/delivery" t={t} />);

    const nav = screen.getByRole("navigation", { name: "Delivery sections" });
    const links = within(nav)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);

    expect(links).toContainEqual(["Courier applications", "/admin/delivery/couriers"]);
    expect(within(nav).getByRole("link", { name: "Overview" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("marks Courier applications as the current section on the queue page", () => {
    render(<DeliveryNav active="/admin/delivery/couriers" t={t} />);

    const link = screen.getByRole("link", { name: "Courier applications" });
    expect(link.getAttribute("href")).toBe("/admin/delivery/couriers");
    expect(link.getAttribute("aria-current")).toBe("page");
  });
});
