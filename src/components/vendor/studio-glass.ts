import { cn } from "@/lib/utils/cn";
import { CONSOLE_GLASS, CONSOLE_GLASS_HIGHLIGHT } from "@/components/console/console-glass";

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
 *
 * The panel itself is the shared console glass — the buyer account rail paints the same one, so the two
 * workspaces cannot drift apart.
 */
export const STUDIO_CHROME_GLASS = CONSOLE_GLASS;
export const STUDIO_CHROME_GLASS_HIGHLIGHT = CONSOLE_GLASS_HIGHLIGHT;
