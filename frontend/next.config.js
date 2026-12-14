/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  experimental: {
    // Room for a 10 MB proof file plus the rest of the form
    serverActions: { bodySizeLimit: "11mb" },
    middlewareClientMaxBodySize: "11mb",
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
  },
};

module.exports = nextConfig;