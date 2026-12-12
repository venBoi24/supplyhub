import "server-only";

import { getServerEnv } from "@/lib/config/env";
import { isLoopbackHostname, lanAddresses } from "@/lib/security/network-address";

/** The two parts of a request this check reads. Structural, so a route handler passes straight in. */
interface OriginBearingRequest {
  url: string;
  headers: Headers;
}

/**
 * `host[:port]` for an absolute URL, or for a bare `Host`-style value, lowercased.
 *
 * The port is part of the comparison because two origins on one machine — `localhost:3000` and
 * `127.0.0.1:3000` — are different origins to a browser and hold different cookies.
 */
function hostOf(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const absolute = /^[a-z][a-z\d+\-.]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(absolute).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Hosts this server believes it is addressed as.
 *
 * `request.url` alone is not enough: in development Next builds it from the server's own canonical
 * address, so a page opened at `http://127.0.0.1:3000` posts a request whose url reads
 * `http://localhost:3000`. Comparing the browser's `Origin` to that alone rejects every genuine
 * auto-save whenever the studio is reached by address instead of name. Behind a TLS terminator the
 * same trap appears in production, which is what `X-Forwarded-Host` exists to describe.
 */
function selfHosts(request: OriginBearingRequest): Set<string> {
  const hosts = new Set<string>();
  const forwarded = request.headers.get("x-forwarded-host");
  for (const candidate of [forwarded?.split(",")[0], request.headers.get("host"), request.url]) {
    const host = hostOf(candidate);
    if (host) hosts.add(host);
  }
  return hosts;
}

/**
 * True when a cookie-authenticated write came from this site's own page rather than from another
 * document that happens to carry a stolen session cookie.
 *
 * A browser always stamps `Origin` on a cross-origin POST and, for same-origin ones too, always
 * sends the UA-controlled `Sec-Fetch-Site`, so a request carrying neither was hand-made by a
 * script that is not this form. `Origin` can never be forged by a page, which is why the header
 * comparison holds even though the host list accepts a proxy-supplied value: for the two to line
 * up wrongly, the attacker's own document would have to be served from this host.
 */
export function isSameOriginWrite(request: OriginBearingRequest): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");

  if (!origin) return secFetchSite === "same-origin";

  const sent = hostOf(origin);
  if (!sent) return false;

  return selfHosts(request).has(sent) && secFetchSite !== "cross-site";
}

/**
 * The address to put inside a device-hopping link — a QR the seller scans with a phone.
 *
 * Three things have to be true at once, and they pull in different directions:
 *
 * - **It must be reachable from another device.** `localhost` and `127.0.0.1` are never the answer,
 *   because a phone resolves them to itself and reports that the server is not available. That is
 *   the whole class of bug this function exists to prevent.
 * - **It must still be right after deployment.** The address the seller is looking at is the
 *   correct one in production, where the app is served from its real domain on every device. In
 *   development the same rule would print a laptop-only address, so the two cases are ordered
 *   differently and only development is allowed to name a local network address.
 * - **It must not be whatever a request claims.** `Host` and `X-Forwarded-Host` are attacker
 *   content in the general case, and a handoff token is a credential-shaped thing: a QR that
 *   followed a forged host would mail a live code to someone else's domain. So in production the
 *   configured public URL outranks every header, and a header is only trusted for the
 *   *shape* of the address (port) when it agrees with it.
 *
 * Order, therefore:
 *
 * 1. production: the configured site URL alone, when it is a real origin and not loopback — and no
 *    configured URL means no link, never a header-derived one, because `Host` and `X-Forwarded-Host`
 *    are attacker content and this function decides where a live code is mailed;
 * 2. development: the address the request came to (`X-Forwarded-Host` then `Host`), when it is not
 *    loopback — the honest value behind a tunnel or a LAN address the developer typed on purpose;
 * 3. development only: this machine's own network address, on the port the dev server is answering,
 *    so a QR minted from a `localhost` tab still opens on the phone;
 * 4. otherwise `null`, and the caller fails closed rather than printing an unscannable code.
 */
export function scannableOrigin(input: {
  headers: Headers;
  /** Test seam; defaults to the validated server environment. */
  siteUrl?: string | null;
  /** Test seam; defaults to `NODE_ENV` from the validated server environment. */
  production?: boolean;
  /** Test seam; defaults to this machine's interface table. */
  lan?: readonly string[];
}): string | null {
  const headers = input.headers;
  // The environment is only read for whatever the caller did not decide. An injected `siteUrl: null`
  // means "this deployment configured nothing", not "go and look", and these tests prove that
  // distinction because a rule about addresses should not need a database URL to be checkable.
  const env =
    input.siteUrl === undefined || input.production === undefined ? getServerEnv() : undefined;
  const production = input.production ?? env?.NODE_ENV === "production";
  const siteUrl = input.siteUrl ?? env?.NEXT_PUBLIC_SITE_URL ?? null;
  const configured = absoluteOrigin(siteUrl);

  const forwardedHost = hostOf(headers.get("x-forwarded-host")?.split(",")[0]);
  const host = forwardedHost ?? hostOf(headers.get("host"));
  const forwardedProto = normalizedProto(headers.get("x-forwarded-proto"));

  // A deployment's own configuration is the only authority production has. Without it, every
  // production address the function could name came from a request header, and a QR built that way
  // is a token delivered to whoever owns that host — so an unconfigured production fails closed
  // instead, and the operator sees no link rather than a wrong one.
  if (production) {
    return configured && !isLoopbackHostname(configured.hostname) ? configured.origin : null;
  }

  if (host && !isLoopbackHostname(host)) {
    // A plain local server has no TLS terminator and no certificate, so the forwarded protocol is
    // only believed when a proxy actually sent one; otherwise the link is http and works on the LAN.
    const protocol = forwardedProto ?? "http";
    return `${protocol}://${host}`;
  }

  const address = (input.lan ?? lanAddresses())[0];
  const port = portOf(host);
  if (!address) return null;

  return `http://${address}${port ? `:${port}` : ""}`;
}

/** `scheme://host[:port]` plus the bare hostname, or null for a value that is not an absolute URL. */
function absoluteOrigin(
  value: string | null | undefined,
): { origin: string; hostname: string } | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return { origin: url.origin, hostname: url.hostname };
  } catch {
    return null;
  }
}

function normalizedProto(value: string | null | undefined): "http" | "https" | null {
  const proto = value?.split(",")[0]?.trim().toLowerCase();
  return proto === "http" || proto === "https" ? proto : null;
}

/** The `host[:port]` port, or null when the value carries none. Bracketed IPv6 has no port here. */
function portOf(host: string | null): string | null {
  if (!host) return null;
  const index = host.lastIndexOf(":");
  if (index === -1 || host.indexOf("]", index) !== -1) return null;
  const port = host.slice(index + 1);
  return /^\d+$/.test(port) ? port : null;
}
