import "server-only";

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
