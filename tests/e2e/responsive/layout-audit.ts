import type { Page } from "@playwright/test";

/** What the layout audit measured for one rendered page. */
export interface LayoutAudit {
  viewport: number;
  /** How many pixels the document is wider than the viewport. */
  overflow: number;
  /** Elements reaching past the viewport with nothing scrolling or clipping them. */
  offenders: string[];
  /** Elements cut off by a box that hides its overflow. */
  clipped: string[];
  /** Controls smaller than the WCAG 2.5.8 minimum target, for review. */
  smallTargets: string[];
  /** Fields a phone would zoom the page to focus: computed text below 16px below the `lg` breakpoint. */
  smallFields: string[];
  wideTables: string[];
  rendered: number;
  tables: number;
}

/**
 * Measures the page a real browser has rendered. It runs in the browser, so
 * every page and viewport is judged by the same rules.
 */
export async function auditLayout(page: Page): Promise<LayoutAudit> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const viewport = root.clientWidth;

    const describe = (element: Element) => {
      const classes =
        typeof element.className === "string"
          ? element.className.trim().split(/\s+/).slice(0, 4).join(".")
          : "";
      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
      return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ""} "${text}"`;
    };

    const isInline = (element: Element) => getComputedStyle(element).display === "inline";
    const isVisible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
    };

    /** Widest unbreakable run of text in the element, as the browser lays it out. */
    const textWidth = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      let width = 0;
      for (const rect of Array.from(range.getClientRects())) width = Math.max(width, rect.width);
      return width;
    };

    /** Nearest ancestor that clips or scrolls horizontally, and which of the two it does. */
    const clipper = (element: Element) => {
      let parent = element.parentElement;
      while (parent && parent !== document.body) {
        const overflow = getComputedStyle(parent).overflowX;
        if (overflow === "auto" || overflow === "scroll") return { kind: "scroll" as const };
        // A map pane is a pannable surface: the tiles that hang over its edge are cut off on
        // purpose, exactly as a scroll area's off-screen content is. Only the pane itself can be
        // a layout offender, and the loop keeps walking up to find its real container.
        if (parent.classList.contains("leaflet-container")) return { kind: "scroll" as const };
        if (overflow === "hidden") return { kind: "hidden" as const, box: parent };
        parent = parent.parentElement;
      }
      return null;
    };

    const offenders: string[] = [];
    const clipped: string[] = [];
    for (const element of document.body.querySelectorAll("*")) {
      if (!isVisible(element)) continue;
      const right = element.getBoundingClientRect().right;
      const holder = clipper(element);
      if (right > viewport + 1) {
        if (!holder) offenders.push(`${describe(element)} ends at ${Math.round(right)}px`);
        // A box that hides overflow shows a cut-off element instead of scrolling to it.
        else if (
          holder.kind === "hidden" &&
          element.children.length === 0 &&
          holder.box.getBoundingClientRect().right <= viewport + 1
        ) {
          clipped.push(`${describe(element)} is cut off`);
        }
      }
    }

    const isVisuallyHidden = (element: Element) =>
      element.closest(".sr-only") !== null ||
      element.getBoundingClientRect().width <= 1 ||
      getComputedStyle(element).clip === "rect(0px, 0px, 0px, 0px)";

    /** Text the design deliberately shortens with an ellipsis, such as a long studio name. */
    const isEllipsized = (element: Element) => {
      const style = getComputedStyle(element);
      return style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap";
    };

    // Text that no longer fits the line box it was given (enlarged text in a fixed box).
    for (const element of document.querySelectorAll("h1, h2, h3, p, a, button, label, span")) {
      if (!isVisible(element) || isInline(element) || element.children.length > 0) continue;
      if (isVisuallyHidden(element) || isEllipsized(element)) continue;
      const box = element.getBoundingClientRect().width;
      const text = textWidth(element);
      if (text > box + 1) {
        clipped.push(`${describe(element)} needs ${Math.round(text)}px, has ${Math.round(box)}px`);
      }
    }

    // WCAG 2.5.8 minimum target size, measured for visible controls only.
    const smallTargets: string[] = [];
    for (const control of document.querySelectorAll(
      "a, button, input, select, textarea, summary, [role='button']",
    )) {
      if (!isVisible(control)) continue;
      const rect = control.getBoundingClientRect();
      if (
        rect.height < 24 ||
        (rect.width < 24 && control.tagName !== "INPUT" && control.tagName !== "TEXTAREA")
      ) {
        smallTargets.push(
          `${describe(control)} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
      }
    }

    // iOS raises the page's scale when a focused field computes to less than 16px, which is a lurch
    // sideways in the middle of typing an address. Only widths where the app's own field rule is
    // meant to hold are judged, and only fields a person types into: a file picker, a checkbox or a
    // hidden control never receives the caret that triggers the zoom.
    const ZOOM_FREE_PX = 16;
    const smallFields: string[] = [];
    if (viewport < 1024) {
      for (const field of document.querySelectorAll("input, select, textarea")) {
        if (!isVisible(field) || field.closest(".sr-only")) continue;
        const kind = field.getAttribute("type");
        if (
          field.tagName === "INPUT" &&
          kind !== "email" &&
          kind !== "number" &&
          kind !== "password" &&
          kind !== "search" &&
          kind !== "tel" &&
          kind !== "text" &&
          kind !== "url"
        ) {
          continue;
        }
        const size = Number.parseFloat(getComputedStyle(field).fontSize);
        if (size < ZOOM_FREE_PX) {
          smallFields.push(`${describe(field)} types at ${size}px`);
        }
      }
    }

    const wideTables = [...document.querySelectorAll("table")]
      .filter((table) => {
        const parent = table.parentElement;
        if (!parent) return false;
        const overflow = getComputedStyle(parent).overflowX;
        return (
          table.scrollWidth > parent.clientWidth + 1 &&
          overflow !== "auto" &&
          overflow !== "scroll" &&
          overflow !== "hidden"
        );
      })
      .map(describe);

    return {
      viewport,
      overflow: Math.max(0, root.scrollWidth - viewport),
      offenders: [...new Set(offenders)].slice(0, 12),
      clipped: [...new Set(clipped)].slice(0, 12),
      smallTargets: [...new Set(smallTargets)].slice(0, 10),
      smallFields: [...new Set(smallFields)].slice(0, 10),
      wideTables,
      rendered: document.body.innerText.trim().length,
      tables: document.querySelectorAll("table").length,
    };
  });
}
