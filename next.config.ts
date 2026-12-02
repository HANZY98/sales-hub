import type { NextConfig } from "next";

/**
 * The hub is exported as static files: it runs inside Zoho CRM and reads data
 * through the signed-in user's Zoho session, so it needs no server of its own.
 *
 * NEXT_PUBLIC_BASE_PATH is the folder the files are served from. On GitHub
 * Pages that is "/sales-hub" (set by `npm run deploy`); locally it is empty.
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  images: { unoptimized: true },
  poweredByHeader: false,
  // Stops `next dev` writing an AGENTS.md file into the project.
  agentRules: false,
};

export default nextConfig;
