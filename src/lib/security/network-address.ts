import { networkInterfaces } from "node:os";

/**
 * The two facts this app needs about its own network addresses, in one place because two very
 * different callers need them: `next.config.ts` has to tell Next which hostnames may load the dev
 * runtime, and the seller handoff has to decide which address to put inside a QR code.
 *
 * Both needs come down to the same question — "could a phone on this network reach the server at
 * this address?" — and both must be answered without guessing from a user-agent or a hostname
 * label. A desktop-to-phone link that carries `localhost` is the classic failure: the phone
 * resolves it to itself and reports that the server is not available.
 *
 * Nothing here is a security boundary. It chooses an *address to display*; every write behind that
 * address is still authorized from the session actor in the route handler.
 */

/** `127.0.0.0/8`, `::1`, and the names that resolve to them, all mean "this machine". */
export function isLoopbackHostname(value: string): boolean {
  const hostname = hostnamePart(value.trim().toLowerCase().replace(/\.$/, ""));

  return (
    hostname === "localhost" ||
    hostname === "::1" ||
    hostname === "0" ||
    hostname === "0.0.0.0" ||
    hostname.endsWith(".localhost") ||
    /^127\./.test(hostname)
  );
}

/**
 * The host without its port.
 *
 * Callers arrive here with a `Host` header, which carries the port, and with a URL's `hostname`,
 * which does not, so both shapes have to read the same way. An unbracketed IPv6 address is the
 * awkward case: `::1` has colons and no port, while `[::1]:3000` has both.
 */
function hostnamePart(raw: string): string {
  if (raw.startsWith("[")) return raw.replace(/^\[([^\]]*)].*$/, "$1");
  const colons = raw.split(":").length - 1;
  return colons <= 1 ? (raw.split(":")[0] ?? "") : raw;
}

/** RFC 1918: the only space a phone sharing a router, a hotspot or a tether can sit in. */
const PRIVATE_V4 = /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./;

/** Windows Internet Connection Sharing and most Android USB-tether gateways hand out this subnet. */
const ICS_V4 = /^192\.168\.137\./;

/** Self-assigned when nothing answered the DHCP request, so nobody can route to it. */
const LINK_LOCAL_V4 = /^169\.254\./;

/**
 * True for the addresses a device on the same network could open: the private ranges, plus any
 * public address bound to the machine. Loopback, self-assigned and unspecified addresses are never
 * scannable, in development or in production.
 */
export function isScannableLanAddress(address: string): boolean {
  const value = address.trim();
  if (!value || isLoopbackHostname(value) || value === "0.0.0.0") return false;
  if (LINK_LOCAL_V4.test(value)) return false;
  return PRIVATE_V4.test(value) || isPublicV4(value);
}

/** Routable IPv4, judged from the address alone; a bare dotted quad with no reserved prefix. */
function isPublicV4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

interface AddressFamily {
  address: string;
  internal: boolean;
}

type InterfaceTable = Partial<Record<string, AddressFamily[] | undefined>> | undefined;

/**
 * Lower is tried first. A phone joins the Wi-Fi or the LAN the machine is on, so the interface
 * carrying that network is the useful one; the tethering gateway is a genuine last resort because
 * it only exists while somebody is actually sharing a connection.
 *
 * Names are matched with punctuation removed, because the same adapter is variously called "Wi-Fi",
 * "WiFi" and "Wireless LAN card" depending on which driver Windows loaded.
 */
function rank(name: string, address: string): number {
  const label = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (ICS_V4.test(address)) return 40;
  if (label.includes("wifi") || label.includes("80211") || label.includes("wireless")) return 0;
  if (label.includes("ethernet") || label.includes("bridge")) return 10;
  return 20;
}

/**
 * Every scannable IPv4 this machine answers on, best guess first.
 *
 * `table` is a test seam: the answer is a property of the network, so the selection rule has to be
 * checkable without touching a real interface list.
 */
export function lanAddresses(table: InterfaceTable = networkInterfaces()): string[] {
  const found: { name: string; address: string }[] = [];

  for (const [name, entries] of Object.entries(table ?? {})) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      if (!isScannableLanAddress(entry.address)) continue;
      found.push({ name, address: entry.address });
    }
  }

  const unique = new Map(found.map((entry) => [entry.address, entry]));

  return [...unique.values()]
    .sort((a, b) => rank(a.name, a.address) - rank(b.name, b.address))
    .map((entry) => entry.address);
}
