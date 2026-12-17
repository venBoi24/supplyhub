import { cn } from "@/lib/utils/cn";

/**
 * The console glass language, shared by the workspaces: the seller studio and the buyer account.
 *
 * It is the arithmetic the courier workspace and the admin console already use — a 24px inset rounded
 * panel, a hairline edge, one long soft shadow, a blur that switches off where it is unsupported. The
 * desktop rails paint it on the palette scoped to their own `data-*-chrome` attribute in `globals.css`,
 * so the panel follows the console it belongs to, and the pages beside the rail stay adaptive.
 */
export const CONSOLE_GLASS = cn(
  "rounded-[24px] border border-border/70",
  "bg-surface/95 supports-[backdrop-filter]:bg-surface/92 backdrop-blur-xl",
  "shadow-[0_24px_60px_-36px_rgb(2_6_23/0.5),0_2px_10px_-6px_rgb(2_6_23/0.22)]",
);

/**
 * Light enters the top edge, which is what makes the panel read as glass rather than as paint. This chrome is
 * dark whatever the operating system prefers, so its sheen cannot reuse the `dark:` variants the adaptive panel
 * switches on — those follow the media query, not the scoped palette, and a 55% white wash on navy reads as fog.
 */
export const CONSOLE_GLASS_HIGHLIGHT = cn(
  "pointer-events-none absolute inset-0 rounded-[inherit]",
  "bg-[linear-gradient(152deg,rgb(255_255_255/0.1),rgb(255_255_255/0.04)_28%,transparent_58%)]",
  "shadow-[inset_0_1px_0_rgb(255_255_255/0.1)]",
);
