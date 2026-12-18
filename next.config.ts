import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The browser tests open the development server by IP address.
  allowedDevOrigins: ["127.0.0.1"],
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
