import type { NextConfig } from "next";

import { lanAddresses } from "./src/lib/security/network-address";

const isProduction = process.env.NODE_ENV === "production";

/**
 * Hostnames allowed to load the dev runtime, beyond `localhost` and the name `next dev` started on.
 *
 * Next serves its client chunks only for origins listed here, so a phone that opens the studio at a
 * network address gets HTML that paints and then stops: the page looks half-built and no button
 * works. Discovering the machine's own addresses at config time is what makes "scan this QR with my
 * phone" work on any network without editing this file, and it is development-only — the deployed
 * app serves its own public domain and needs nothing here.
 *
 * A DHCP lease that moves the address needs a dev-server restart, because this is read once. For a
 * tunnel or a fixed host that discovery cannot see, `DEV_ALLOWED_ORIGINS` adds entries (comma or
 * space separated, hostname only — no scheme, no port).
 */
function devAllowedOrigins(): string[] {
  const configured = (process.env.DEV_ALLOWED_ORIGINS ?? "")
    .split(/[\s,]+/)
    .map((entry) =>
      entry
        .trim()
        .replace(/^[a-z]+:\/\//i, "")
        .replace(/\/.*$/, ""),
    )
    .filter(Boolean);

  return [...new Set(["127.0.0.1", ...lanAddresses(), ...configured])];
}

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "frame-src https://maps.google.com https://www.google.com",
  "object-src 'none'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "media-src 'self' https:",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  isProduction ? "script-src 'self'" : "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
  isProduction ? "connect-src 'self' https:" : "connect-src 'self' https: ws: wss:",
  isProduction ? "upgrade-insecure-requests" : "",
]
  .filter(Boolean)
  .join("; ");

const securityHeaders = (permissionPolicy: string) => [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: permissionPolicy },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicy },
  ...(isProduction
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const PERMISSIONS_BASE = "geolocation=(self), microphone=(), payment=(), usb=()";
const DENY_CAMERA = `camera=(), ${PERMISSIONS_BASE}`;
const ALLOW_SELF_CAMERA = `camera=(self), ${PERMISSIONS_BASE}`;

/**
 * Every page whose seller or courier has to point a real camera at themselves. Two captures need
 * it — the courier identity photo and the seller's live selfie — and nothing else may have it, so
 * the list is also the negative lookahead that denies camera everywhere below the site root. The
 * selfie is its own route now, and the capture pages around it stay closed: a file input that lets
 * the phone open its camera app is not `getUserMedia`, so only the live preview needs this policy.
 */
const CAMERA_ROUTES = [
  "/courier/identity",
  "/courier/register/verification",
  "/courier/register/verification/handoff",
  "/vendor/onboarding/verification/selfie",
];

/**
 * Pages that must never be stored by a shared or browser cache, or restored from a back/forward
 * cache after the session has ended. Everything reached through a session belongs here: the
 * customer account, seller studio, admin, courier workspace, checkout and order history, plus the
 * sign-in and recovery pages whose forms carry one-time codes or tokens.
 */
const PRIVATE_ROUTES = [
  "/account/:path*",
  "/vendor/:path*",
  "/admin/:path*",
  "/courier/:path*",
  "/checkout/:path*",
  "/orders/:path*",
  "/sign-in/:path*",
  "/sign-up/:path*",
  "/forgot-password/:path*",
  "/reset-password/:path*",
  "/verify-email/:path*",
  "/verify-sign-in/:path*",
];

const PRIVATE_HEADERS = [
  { key: "Cache-Control", value: "private, no-store, max-age=0, must-revalidate" },
  { key: "Pragma", value: "no-cache" },
  { key: "Expires", value: "0" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  // Development only: the courier session runs on 127.0.0.1 so it keeps its own cookie jar, and
  // Next serves the client runtime to the phone-class origins the seller handoff points at.
  ...(isProduction ? {} : { allowedDevOrigins: devAllowedOrigins() }),
  serverExternalPackages: ["nodemailer"],
  experimental: {
    // Product images are validated and capped at 5 MB; leave headroom for multipart overhead.
    serverActions: { bodySizeLimit: "6mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    const denied = CAMERA_ROUTES.map((route) => `${route.slice(1)}$`).join("|");

    return [
      {
        // Path-scoped so only the listed capture routes are ever offered the camera.
        source: `/((?!${denied}).*)`,
        headers: securityHeaders(DENY_CAMERA),
      },
      ...CAMERA_ROUTES.map((route) => ({
        source: route,
        headers: securityHeaders(ALLOW_SELF_CAMERA),
      })),
      {
        // Always revalidate the worker so a deploy cannot keep serving old chunks.
        source: "/service-worker.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      ...PRIVATE_ROUTES.map((source) => ({
        source,
        headers: PRIVATE_HEADERS,
      })),
    ];
  },
};

export default nextConfig;
