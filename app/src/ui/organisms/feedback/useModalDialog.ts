"use client";

import { useEffect, useRef } from "react";

/**
 * Syncs a native `<dialog>` with a controlled `open` prop.
 * `showModal()` gives us focus trapping, Esc-to-cancel, top-layer rendering
 * and focus return to the opener for free — no custom trap code.
 */
export function useModalDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return ref;
}
