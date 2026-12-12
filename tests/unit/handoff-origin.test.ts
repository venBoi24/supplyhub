// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  isLoopbackHostname,
  isScannableLanAddress,
  lanAddresses,
} from "@/lib/security/network-address";
import { scannableOrigin } from "@/server/security/request-origin";

/**
 * The address that goes inside a device-hopping link.
 *
 * The failure these tests pin is the ordinary one: a seller mints a QR with the studio open at
 * `localhost`, a phone scans it, the phone resolves `localhost` to itself, and the seller is told the
 * server is not available. The other half of the promise is that this cannot be fixed by hardcoding a
 * laptop's network address, because the same code has to print the real domain after deployment.
 */

const headers = (init: Record<string, string>) => new Headers(init);
const LAN = ["192.168.100.4", "192.168.137.1"];

describe("scannableOrigin on a development machine", () => {
  const dev = { production: false, lan: LAN };

  it("turns a localhost tab into the address a phone can reach", () => {
    expect(
      scannableOrigin({
        ...dev,
        siteUrl: "http://localhost:3000",
        headers: headers({ host: "localhost:3000" }),
      }),
    ).toBe("http://192.168.100.4:3000");
  });

  it("treats the loopback address the same way as its name", () => {
    expect(
      scannableOrigin({
        ...dev,
        siteUrl: "http://127.0.0.1:3000",
        headers: headers({ host: "127.0.0.1:3000" }),
      }),
    ).toBe("http://192.168.100.4:3000");
  });

  it("keeps the address the seller is already using, and does not invent https for it", () => {
    expect(
      scannableOrigin({
        ...dev,
        siteUrl: "http://localhost:3000",
        headers: headers({ host: "192.168.100.4:3000" }),
      }),
    ).toBe("http://192.168.100.4:3000");
  });

  it("follows a tunnel that says who it is", () => {
    expect(
      scannableOrigin({
        ...dev,
        siteUrl: null,
        headers: headers({
          host: "127.0.0.1:3000",
          "x-forwarded-host": "studio.tunnel.example",
          "x-forwarded-proto": "https",
        }),
      }),
    ).toBe("https://studio.tunnel.example");
  });

  it("refuses to print anything when the machine has no network", () => {
    expect(
      scannableOrigin({
        ...dev,
        lan: [],
        siteUrl: null,
        headers: headers({ host: "localhost:3000" }),
      }),
    ).toBeNull();
  });
});

describe("scannableOrigin in production", () => {
  const prod = { production: true, lan: LAN };

  it("uses the configured public URL and ignores the host header", () => {
    expect(
      scannableOrigin({
        ...prod,
        siteUrl: "https://supplyhub.example",
        headers: headers({ host: "attacker.example" }),
      }),
    ).toBe("https://supplyhub.example");
  });

  it("names no production link when no public URL is configured", () => {
    // Without a configured URL every candidate production address came from a request header, and
    // a header is attacker content: the QR would mail a live token to whoever owns that host.
    expect(
      scannableOrigin({ ...prod, siteUrl: null, headers: headers({ host: "attacker.example" }) }),
    ).toBeNull();
  });

  it("refuses to repair a leftover localhost configuration from the request", () => {
    expect(
      scannableOrigin({
        ...prod,
        siteUrl: "http://localhost:3000",
        headers: headers({ host: "supplyhub.example" }),
      }),
    ).toBeNull();
  });

  it("never names a development machine's address on the public internet", () => {
    expect(
      scannableOrigin({
        ...prod,
        siteUrl: null,
        headers: headers({ host: "127.0.0.1:3000" }),
      }),
    ).toBeNull();
  });
});

describe("network addresses", () => {
  it("recognises the names that only mean this machine", () => {
    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("LOCALHOST:3000")).toBe(true);
    expect(isLoopbackHostname("127.0.0.53")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
    expect(isLoopbackHostname("192.168.100.4")).toBe(false);
    expect(isLoopbackHostname("supplyhub.example")).toBe(false);
  });

  it("rejects the addresses nobody can route to", () => {
    expect(isScannableLanAddress("127.0.0.1")).toBe(false);
    expect(isScannableLanAddress("169.254.12.9")).toBe(false);
    expect(isScannableLanAddress("0.0.0.0")).toBe(false);
    expect(isScannableLanAddress("192.168.100.4")).toBe(true);
    expect(isScannableLanAddress("10.8.0.6")).toBe(true);
  });

  it("prefers the network a phone is most likely sharing, and puts the tether last", () => {
    expect(
      lanAddresses({
        "Ethernet 2": [{ address: "192.168.137.1", internal: false }],
        "Wi-Fi 2": [{ address: "10.8.0.6", internal: false }],
        "Loopback Pseudo-Interface 1": [{ address: "127.0.0.1", internal: true }],
        Ethernet: [{ address: "192.168.100.4", internal: false }],
      }),
    ).toEqual(["10.8.0.6", "192.168.100.4", "192.168.137.1"]);
  });

  it("lists nothing for a machine with only loopback and a self-assigned address", () => {
    expect(
      lanAddresses({
        "Loopback Pseudo-Interface 1": [{ address: "127.0.0.1", internal: true }],
        "Wi-Fi": [{ address: "169.254.4.4", internal: false }],
      }),
    ).toEqual([]);
  });
});
