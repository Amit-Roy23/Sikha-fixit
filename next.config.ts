import type { NextConfig } from "next";
const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
];
const config: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  serverExternalPackages: ["mongodb"],
  headers: async () => [
    { source: "/:path*", headers: security },
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
  ],
};
export default config;
