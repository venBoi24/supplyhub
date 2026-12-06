"use client";

import { useContext, useSyncExternalStore, type ReactNode } from "react";

import { createRealmContext } from "@/lib/react/realm-context";

/**
 * A saved listing carries the fields the board needs to render without another fetch, so a
 * price change on the server does not rewrite what the buyer last saw.
 */
export interface SavedItem {
  slug: string;
  name: string;
  priceCents: number;
  inventory: number;
  image: string;
  currency: string;
}

export interface WishlistState {
  /** Slugs in the order they were saved. */
  wishlist: string[];
  /** Listing snapshot per slug. A slug with no snapshot renders as nothing until it is saved again. */
  watch: Record<string, SavedItem>;
}

const EMPTY_STATE: WishlistState = { wishlist: [], watch: {} };

/**
 * This key predates the store standing alone: it belonged to the buyer-protection sandbox
 * that also lived on this device storage. Reusing it keeps every already-saved listing
 * readable instead of silently emptying the wishlist board.
 */
const STORAGE_KEY = "supplyhub-experience-v1";
const CHANNEL = "supplyhub-wishlist";

function isSavedItem(value: unknown): value is SavedItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Partial<SavedItem>;
  return (
    typeof item.slug === "string" &&
    typeof item.name === "string" &&
    typeof item.priceCents === "number" &&
    typeof item.inventory === "number" &&
    typeof item.image === "string" &&
    typeof item.currency === "string"
  );
}

/** Storage is editable outside the app, so a malformed payload falls back to empty. */
function readStored(): WishlistState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return EMPTY_STATE;
    const { wishlist, watch } = parsed as Partial<WishlistState>;
    if (!Array.isArray(wishlist) || typeof watch !== "object" || watch === null) {
      return EMPTY_STATE;
    }
    const snapshots = Object.entries(watch).filter(([, item]) => isSavedItem(item));
    return {
      wishlist: wishlist.filter((slug): slug is string => typeof slug === "string"),
      watch: Object.fromEntries(snapshots),
    };
  } catch {
    return EMPTY_STATE;
  }
}

interface WishlistContextValue {
  state: WishlistState;
  isSaved: (slug: string) => boolean;
  toggle: (item: SavedItem) => void;
}

// Realm-stable identity, so a dev re-evaluation of this module cannot split provider and
// consumers onto two contexts: see src/lib/react/realm-context.ts.
const WishlistContext = createRealmContext<WishlistContextValue>("supplyhub.wishlist.context");

let state: WishlistState = EMPTY_STATE;
let started = false;
let channel: BroadcastChannel | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function persist(next: WishlistState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode: the tab keeps the list in memory for this session.
  }
}

function commit(next: WishlistState) {
  state = next;
  persist(next);
  channel?.postMessage(next);
  emit();
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (event: MessageEvent<WishlistState>) => {
      state = event.data;
      emit();
    };
  }
  // The stored list is read after the first paint, so the hydration render matches the
  // server's empty snapshot and the device state arrives as an ordinary update.
  window.setTimeout(() => {
    const stored = readStored();
    if (stored.wishlist.length > 0 || Object.keys(stored.watch).length > 0) {
      state = stored;
      emit();
    }
  }, 0);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => state;
const getServerSnapshot = () => EMPTY_STATE;

function toggle(item: SavedItem) {
  const has = state.wishlist.includes(item.slug);
  const watch = { ...state.watch };
  if (has) delete watch[item.slug];
  else watch[item.slug] = item;
  commit({
    wishlist: has
      ? state.wishlist.filter((slug) => slug !== item.slug)
      : [...state.wishlist, item.slug],
    watch,
  });
}

/**
 * Saved items are per browser, not per account: nothing is written to the server yet, which
 * is why the wishlist board labels them "Saved on this device".
 */
export function WishlistProvider({ children }: { children: ReactNode }) {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const value: WishlistContextValue = {
    state: current,
    isSaved: (slug) => current.wishlist.includes(slug),
    toggle,
  };
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist(): WishlistContextValue {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error("useWishlist must be used within WishlistProvider");
  return ctx;
}
