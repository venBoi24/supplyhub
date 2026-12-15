"use client";

import { FileDown, Printer } from "lucide-react";
import { useState } from "react";

/**
 * The two ways a seller takes a receipt away with them.
 *
 * Both open the browser's own print dialog, because that is what actually produces the file: "Save as PDF"
 * is a destination in it, and a hand-rolled PDF generator would add a dependency, a second rendering of the
 * document, and a copy of the money that could disagree with the page. The styles in `globals.css` are what
 * make the dialog's output look like the sheet on screen rather than like the whole workspace.
 */
export function ReceiptPrintControls({
  labels,
}: {
  labels: {
    print: string;
    pdf: string;
    pdfHint: string;
    pending: string;
  };
}) {
  const [busy, setBusy] = useState(false);

  function openDialog() {
    setBusy(true);
    try {
      window.print();
    } finally {
      // `print()` blocks until the dialog is dismissed in every engine that supports it; the flag is
      // cleared on the next frame so a browser that returns synchronously does not flash the label.
      requestAnimationFrame(() => setBusy(false));
    }
  }

  return (
    <div className="receipt-print-hide flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={openDialog}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <FileDown className="size-4" aria-hidden="true" />
        {busy ? labels.pending : labels.pdf}
      </button>
      <button
        type="button"
        onClick={openDialog}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3.5 text-sm font-medium transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <Printer className="size-4" aria-hidden="true" />
        {labels.print}
      </button>
      <p className="w-full text-[0.6875rem] leading-4 text-muted-foreground sm:w-auto">
        {labels.pdfHint}
      </p>
    </div>
  );
}
