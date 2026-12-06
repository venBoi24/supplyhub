import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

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

const nextConfig: NextConfig = {
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  // Development only: the courier session runs on 127.0.0.1 so it keeps its own cookie
  // jar, and Next serves the client runtime only for origins listed here.
  ...(isProduction ? {} : { allowedDevOrigins: ["127.0.0.1"] }),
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
    return [
      {
        // Path-scoped so the live selfie is the only route the camera is ever offered on.
        source: "/((?!courier/identity$).*)",
        headers: securityHeaders(DENY_CAMERA),
      },
      {
        source: "/courier/identity",
        headers: securityHeaders(ALLOW_SELF_CAMERA),
      },
      {
        // Always revalidate the worker so a deploy cannot keep serving old chunks.
        source: "/service-worker.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default nextConfig;
