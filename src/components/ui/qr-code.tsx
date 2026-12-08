/**
 * Draws a QR grid from the numbers `lib/security/qr.ts` produced.
 *
 * The component takes a path, not markup: nothing generated from a URL ever enters the DOM as HTML,
 * and the grid stays vector-crisp at whatever size a phone screen or a laptop display happens to
 * give it. `currentColor` on a plain white pad is what a camera reads best, and the pad itself is
 * the quiet zone every scanner spec asks for.
 */

export interface QrCodeProps {
  viewBox: string;
  darkPath: string;
  /** What this code is for, announced to a screen reader instead of the raw URL. */
  label: string;
  className?: string;
}

export function QrCode({ viewBox, darkPath, label, className }: QrCodeProps) {
  return (
    <svg
      viewBox={viewBox}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect x="0" y="0" width="100%" height="100%" fill="#ffffff" />
      <path d={darkPath} fill="#000000" />
    </svg>
  );
}
