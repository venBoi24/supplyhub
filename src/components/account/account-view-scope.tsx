"use client";

import { useEffect } from "react";

/**
 * Marks the document while an account route is mounted so the marketplace
 * mega-footer can collapse in favour of the compact account footer. The
 * attribute lives on <html> because the site footer renders outside the
 * account layout's subtree.
 */
export function AccountViewScope() {
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-account-view", "1");

    return () => {
      root.removeAttribute("data-account-view");
    };
  }, []);

  return null;
}
