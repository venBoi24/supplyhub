/**
 * Full document navigation for auth transitions. It discards the Next Router Cache and every
 * provider's authenticated state in one step, so stale private UI cannot flash back after logout.
 */
export function navigateDocument(url: string): void {
  window.location.replace(url);
}

export function reloadDocument(): void {
  window.location.reload();
}
