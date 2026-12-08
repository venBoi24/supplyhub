import QRCode from "qrcode";

/**
 * Turns a string into a QR matrix this project can render without injecting markup.
 *
 * `qrcode` is used for the encoding only — Reed-Solomon block layout and mask selection are not
 * something to get approximately right by hand — and its own renderer is not used, because the
 * result has to reach the browser as data rather than as an SVG string pasted in with
 * `dangerouslySetInnerHTML`. The matrix comes back as plain numbers, and `components/ui/qr-code`
 * draws it.
 *
 * Error correction is M: enough redundancy that a scratched phone screen or a slightly out-of-focus
 * camera still scans, without pushing the grid so wide that it turns to mush on a 5-inch display.
 */

/** Row-major, `true` for a dark module. */
export interface QrMatrix {
  size: number;
  dark: boolean[];
}

const QR_MARGIN_MODULES = 2;

export function qrMatrix(value: string): QrMatrix {
  const code = QRCode.create(value, { errorCorrectionLevel: "M" });
  const size = code.modules.size;
  const raw = code.modules.data;

  return {
    size,
    dark: Array.from({ length: size * size }, (_, index) => Boolean(raw[index])),
  };
}

/**
 * One SVG path for the whole grid, with each row merged into runs so the `d` string stays small.
 * Rendered on a `size + 2*margin` viewBox, which is the quiet zone a scanner needs.
 */
export function qrPathData(matrix: QrMatrix): { viewBox: string; darkPath: string } {
  const edge = matrix.size + QR_MARGIN_MODULES * 2;
  const parts: string[] = [];

  for (let row = 0; row < matrix.size; row += 1) {
    let column = 0;
    while (column < matrix.size) {
      if (!matrix.dark[row * matrix.size + column]) {
        column += 1;
        continue;
      }

      let run = 1;
      while (column + run < matrix.size && matrix.dark[row * matrix.size + column + run]) {
        run += 1;
      }

      const x = column + QR_MARGIN_MODULES;
      const y = row + QR_MARGIN_MODULES;
      parts.push(`M${x} ${y}h${run}v1h-${run}z`);
      column += run;
    }
  }

  return { viewBox: `0 0 ${edge} ${edge}`, darkPath: parts.join("") };
}

/** Handy in tests and in the browser console: the grid as text. */
export function qrMatrixToText(matrix: QrMatrix): string {
  const lines: string[] = [];
  for (let row = 0; row < matrix.size; row += 1) {
    lines.push(
      Array.from({ length: matrix.size }, (_, column) =>
        matrix.dark[row * matrix.size + column] ? "#" : ".",
      ).join(""),
    );
  }
  return lines.join("\n");
}
