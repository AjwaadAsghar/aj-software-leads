import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // cheerio and robots-parser run only in server routes
  serverExternalPackages: ["cheerio"],
  poweredByHeader: false,
};

export default nextConfig;
