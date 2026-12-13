import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/** A page the layout suites measure: live, or replayed from a captured signed-in response. */
export interface LayoutTarget {
  name: string;
  path: string;
  captured: boolean;
}

const captureDir = path.join(process.cwd(), ".local", "responsive");

/** Signed-in pages captured read-only from an authenticated session. */
export function listCapturedPages(): LayoutTarget[] {
  const manifestPath = path.join(captureDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) return [];
  const entries = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    name: string;
    path: string;
  }[];
  return entries.map((entry) => ({ ...entry, captured: true }));
}

/** The captured heading, to prove the replayed page was not swapped for a sign-in form. */
function capturedHeading(html: string) {
  const [, text] = /<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/.exec(html) ?? [];
  if (!text) return "";
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A capture links the stylesheet build it was saved against, and a dev rebuild renames those chunks.
 * When one disappears the replay loses rules the real page has, and the layout audit then reports the
 * overflow those rules were preventing: the shop step's Leaflet panes hang 18px past a 390px viewport
 * without `.leaflet-container { overflow: hidden }`. The package is where that CSS comes from, so a
 * replay reads it from there instead of from a build artifact.
 */
const VENDOR_STYLESHEETS: [RegExp, string][] = [
  [/leaflet.*\.css(?:$|\?)/i, "node_modules/leaflet/dist/leaflet.css"],
];

/**
 * Stylesheets the page asked for and did not get: `responseStatus` is 0 for a fetch that produced no
 * usable resource, and reading `cssRules` throws for a body that never became a sheet.
 */
function unloadedStylesheetsScript() {
  return [...document.querySelectorAll('link[rel="stylesheet"]')]
    .filter((link) => {
      const href = link.getAttribute("href") ?? "";
      const entry = performance.getEntriesByName(
        new URL(href, location.href).href,
        "resource",
      )[0] as PerformanceResourceTiming | undefined;
      if (entry && entry.responseStatus !== 200) return true;
      const sheet = [...document.styleSheets].find((candidate) => candidate.ownerNode === link);
      if (!sheet) return false;
      try {
        void sheet.cssRules.length;
        return false;
      } catch {
        return true;
      }
    })
    .map((link) => link.getAttribute("href") ?? "a stylesheet");
}

export async function openPage(
  page: Page,
  target: LayoutTarget,
  baseURL: string | undefined,
): Promise<{ heading: string; renderedHeading: string }> {
  if (!baseURL) throw new Error("the responsive suite needs a baseURL");
  const url = new URL(target.path, baseURL);
  let heading = "";

  if (target.captured) {
    const html = fs.readFileSync(path.join(captureDir, `${target.name}.html`), "utf8");
    heading = capturedHeading(html);
    // The replayed page carries no session cookie, so once it hydrates the app
    // would refresh into a sign-in screen. Block every later document or
    // router request and keep the authenticated markup on screen.
    await page.route("**/*", (route) => {
      const request = route.request();
      if (request.headers().rsc === "1") return route.abort();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        return route.abort();
      }
      return route.fallback();
    });
    // A capture taken before a code edit no longer matches the development
    // build, whose live-reload socket would otherwise tell the page to reload
    // forever. Keep that one dev-only signal away from the replayed page.
    await page.routeWebSocket(/\/_next\/hmr/, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (!String(message).includes('"reloadPage"')) socket.send(message);
      });
    });
    // Registered last so it wins for the page itself. Same URL as captured, so
    // stylesheets, fonts and scripts resolve against the running server.
    await page.route(target.path, (route) =>
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }),
    );
    // Last again so it outranks `**/*` for the vendor sheet, whose captured URL is a build artifact.
    for (const [pattern, file] of VENDOR_STYLESHEETS) {
      await page.route(pattern, (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/css",
          body: fs.readFileSync(path.join(process.cwd(), file), "utf8"),
        }),
      );
    }
  }

  await page.goto(url.href, { waitUntil: "load", timeout: 240_000 });
  // Dev builds stream content in after first paint; wait for layout to settle.
  // Interval polling: background test pages do not run animation frames.
  // A captured page is complete markup with no stream left to arrive, so a short one — the studio
  // More list is a handful of links — counts as ready once its skeletons are gone. A live route
  // still has content streaming in, so only its paragraph count proves it finished.
  await page.waitForFunction(
    (complete: boolean) => {
      const text = document.body.innerText.trim().length;
      if (text > 200) return true;
      return complete && text > 20 && !document.querySelector(".animate-pulse");
    },
    target.captured,
    { timeout: 120_000, polling: 500 },
  );
  await page.evaluate(() => document.fonts.ready);
  // Give hydration a moment to run before measuring, as a visitor would see it.
  await page.waitForTimeout(500);

  // A sheet the replay could not load at all would leave the audit measuring markup with no rules
  // against it, and reporting that as a pixel count blames the page for a missing fixture.
  if (target.captured) {
    const unloaded = await page.evaluate(unloadedStylesheetsScript);
    if (unloaded.length > 0) {
      throw new Error(
        `${target.name} was captured against a build that no longer serves ${unloaded.join(
          ", ",
        )}; re-capture it before trusting its layout`,
      );
    }
  }

  const renderedHeading = target.captured
    ? (
        await page
          .locator("h1, h2")
          .first()
          .innerText()
          .catch(() => "")
      )
        .replace(/\s+/g, " ")
        .trim()
    : "";
  return { heading, renderedHeading };
}
