import { createContext, type Context } from "react";

/**
 * `createContext` whose identity is stable for the whole JS realm.
 *
 * A provider and its consumers only share state if they read the *same* context object. Next.js
 * does not guarantee that: Turbopack dev ships a shared client module inside per-route chunks and
 * re-evaluates it on every edit, so one realm can hold a dozen live copies of the same file. Each
 * plain `createContext` call mints a new object, so a render that mixes copies resolves to two
 * different contexts and `useContext` answers the default — the classic
 * "useX must be used within <XProvider>" failure that is impossible to reproduce from the source,
 * because every file is correctly nested. When it happens during a server render, Next logs
 * "Switched to client rendering because the server rendering errored" and the segment silently
 * loses its SSR.
 *
 * Caching on the realm makes the first copy to evaluate win, and every later copy reuse that
 * context — inside one realm. Separate realms (the RSC graph and the SSR graph, or a browser tab)
 * keep their own context, which is what they must do: they never share an element tree.
 *
 * `name` is the registry key, so it has to be unique per context and stable across refactors. Call
 * this at module scope, like the `createContext` call it replaces.
 */
const CONTEXTS_KEY = "__supplyhubRealmContexts";

/**
 * Values are stored erased: `Context<T>` is invariant in `T`, so one map cannot hold differently
 * typed contexts. Every name is only ever read back by the module that wrote it.
 */
type ContextRealm = typeof globalThis & { [CONTEXTS_KEY]?: Map<string, unknown> };

export function createRealmContext<T>(name: string): Context<T | null> {
  const realm = globalThis as ContextRealm;
  const registry = (realm[CONTEXTS_KEY] ??= new Map<string, unknown>());

  const existing = registry.get(name) as Context<T | null> | undefined;
  if (existing) return existing;

  const created = createContext<T | null>(null);
  registry.set(name, created);
  return created;
}
