import type { NextConfig } from "next";

const API_INTERNAL_URL = process.env.API_INTERNAL_URL || "http://127.0.0.1:3333";

const nextConfig: NextConfig = {
    transpilePackages: ["@4diac/shared"],
    poweredByHeader: false,
    async headers() {
        return [
            {
                source: "/:path*",
                headers: [
                    { key: "X-Content-Type-Options", value: "nosniff" },
                    { key: "X-Frame-Options", value: "DENY" },
                    { key: "X-DNS-Prefetch-Control", value: "off" },
                    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
                    {
                        key: "Permissions-Policy",
                        value: "camera=(), microphone=(), geolocation=(), payment=()",
                    },
                    {
                        key: "Strict-Transport-Security",
                        value: "max-age=63072000; includeSubDomains; preload",
                    },
                ],
            },
        ];
    },
    async rewrites() {
        return [
            {
                source: "/api/:path*",
                destination: `${API_INTERNAL_URL}/api/:path*`,
            },
        ];
    },
};

export default nextConfig;
