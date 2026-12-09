import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => {
  cleanup();
});

/**
 * jsdom implements no `matchMedia`, and the mobile chrome asks it before a bottom bar moves. Answer width
 * queries against the viewport the test actually gave the document, so a suite sets a screen rather than
 * asserting a preference, and treat reduced motion as off — a file that cares overrides this with its own
 * `Object.defineProperty(window, "matchMedia", …)`, which the descriptor below leaves configurable.
 *
 * Set up once here because every dock now asks, including suites that render one only to read its links.
 * Anything the evaluator does not recognise answers `false`, which is the answer jsdom gave while the
 * function did not exist at all.
 */
const REM_PX = 16;

function queryMatches(query: string): boolean {
  if (query.includes("prefers-reduced-motion")) return false;

  const width = query.match(/(?:^|[^-\w])width\s*([<>]=?)\s*([\d.]+)(rem|px)/);
  if (!width) return false;

  const bound = Number(width[2]) * (width[3] === "rem" ? REM_PX : 1);
  const value = window.innerWidth;

  if (width[1] === "<") return value < bound;
  if (width[1] === "<=") return value <= bound;
  if (width[1] === ">") return value > bound;
  return value >= bound;
}

/** Only environments with a document have the gap to fill; the node suites have nothing to answer. */
if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      get matches() {
        return queryMatches(query);
      },
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  });
}
