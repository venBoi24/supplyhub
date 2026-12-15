import { cn } from "@/lib/utils/cn";

/**
 * The one glass language of the seller workspace, exported so the rail, the header and the mobile row are
 * provably the same panel rather than three near-copies that drift a pixel each.
 *
 * It is the arithmetic the courier workspace and the admin console already use — a 24px inset rounded panel,
 * a hairline edge, one long soft shadow, a blur that switches off where it is unsupported. The mobile row paints
 * it on the site's own tokens, so it follows the OS theme; the desktop rail and header paint the dark variant
 * below, which is what makes them read as the same console as the courier app.
 */
export const STUDIO_NAV_GLASS = cn(
  "rounded-[24px] border border-border/70",
  "bg-surface/85 supports-[backdrop-filter]:bg-surface/70 backdrop-blur-xl",
  "shadow-[0_24px_60px_-34px_rgb(2_6_23/0.28),0_2px_10px_-6px_rgb(2_6_23/0.14)]",
);

/**
 * The dark chrome: the courier rail's arithmetic painted on the palette scoped to `[data-studio-chrome="rail"]`
 * and `="header"` in `globals.css`. The shadow is heavier than the adaptive panel's because a dark box has to
 * cast more than a light one to look lifted off a light page.
 */
export const STUDIO_CHROME_GLASS = cn(
  "rounded-[24px] border border-border/70",
  "bg-surface/95 supports-[backdrop-filter]:bg-surface/92 backdrop-blur-xl",
  "shadow-[0_24px_60px_-36px_rgb(2_6_23/0.5),0_2px_10px_-6px_rgb(2_6_23/0.22)]",
);

/**
 * Light enters the top edge, which is what makes the panel read as glass rather than as paint. This chrome is
 * dark whatever the operating system prefers, so its sheen cannot reuse the `dark:` variants the adaptive panel
 * switches on — those follow the media query, not the scoped palette, and a 55% white wash on navy reads as fog.
 */
export const STUDIO_CHROME_GLASS_HIGHLIGHT = cn(
  "pointer-events-none absolute inset-0 rounded-[inherit]",
  "bg-[linear-gradient(152deg,rgb(255_255_255/0.1),rgb(255_255_255/0.04)_28%,transparent_58%)]",
  "shadow-[inset_0_1px_0_rgb(255_255_255/0.1)]",
);
