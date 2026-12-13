import { defineConfig } from "@playwright/test";

/**
 * Layout-only suite. It never starts a server: it reuses whichever SupplyHub
 * instance answers PLAYWRIGHT_BASE_URL and never signs in or submits a form.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

const WIDTHS = [
  320, 344, 360, 375, 390, 414, 430, 480, 540, 600, 768, 820, 825, 1024, 1280, 1366, 1440, 1600,
  1920, 2560,
];

/** Typical device height for each phone and tablet width. */
const HEIGHTS: Record<number, number> = {
  320: 568,
  344: 882,
  360: 640,
  375: 667,
  390: 844,
  414: 896,
  430: 932,
  480: 800,
  540: 960,
  600: 960,
  768: 1024,
  820: 1180,
  // The Desktop preview pane is roughly this wide, and it is still below the app's `lg`
  // breakpoint, so a phone layout has to work here rather than only at 390px.
  825: 1200,
};

const heightFor = (width: number) => HEIGHTS[width] ?? (width >= 1920 ? 1440 : 900);

const layoutMatch = /(?:(?:delivery|account|vendor|legal)-responsive)\.spec\.ts/;

const portrait = WIDTHS.map((width) => ({
  name: `w${width}`,
  testMatch: layoutMatch,
  use: {
    viewport: { width, height: heightFor(width) },
    isMobile: width <= 430,
    hasTouch: width <= 820,
  },
}));

const landscape = WIDTHS.filter((width) => width <= 820).map((width) => ({
  name: `w${width}-landscape`,
  testMatch: layoutMatch,
  use: { viewport: { width: heightFor(width), height: width }, hasTouch: true },
}));

/** Text-only enlargement at 200%, the way a browser's text zoom behaves. */
const textZoom = [390, 768].map((width) => ({
  name: `text200-w${width}`,
  testMatch: /text-zoom\.spec\.ts/,
  use: { viewport: { width, height: heightFor(width) } },
}));

/** Drawers are exercised at phone, tablet and small-desktop widths. */
const DRAWER_WIDTHS = [320, 390, 768, 1100];
const drawers = DRAWER_WIDTHS.map((width) => ({
  name: `drawer-w${width}`,
  testMatch: /delivery-navigation\.spec\.ts/,
  use: { viewport: { width, height: heightFor(width) }, hasTouch: width <= 820 },
}));

export default defineConfig({
  testDir: "./tests/e2e/responsive",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  // Replay requires a local-network-access permission: a page served from a
  // test route is otherwise kept from the dev server's websocket, and the dev
  // build will not hydrate without it. It changes nothing in the application.
  use: {
    baseURL,
    permissions: ["local-network-access"],
    trace: "off",
    video: "off",
    screenshot: "off",
  },
  projects: [...portrait, ...landscape, ...textZoom, ...drawers],
});
