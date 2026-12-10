import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const imageHosts = [
  'images.unsplash.com',
  'cdn.hstatic.net',
  'product.hstatic.net',
  'upload.wikimedia.org',
];

const r2PublicPatterns = [
  process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL,
  ...Array.from({ length: 9 }, (_, index) => {
    const suffix = index === 0 ? '' : `_${index + 1}`;
    return process.env[`R2_PUBLIC_BASE_URL${suffix}`];
  }),
].flatMap((value) => {
  if (!value?.trim()) return [];
  try {
    const url = new URL(value.trim());
    return [{ protocol: url.protocol.replace(':', '') as 'http' | 'https', hostname: url.hostname, pathname: '/**' as const }];
  } catch {
    return [];
  }
});

const remotePatterns = [
  ...imageHosts.map((hostname) => ({ protocol: 'https' as const, hostname })),
  ...r2PublicPatterns,
];
const imageOptimizerSources = [...new Set(remotePatterns.map(({ hostname, protocol }) => `${protocol}://${hostname}`))];

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_IMAGE_OPTIMIZER_SOURCES: JSON.stringify(imageOptimizerSources),
  },
  outputFileTracingRoot: fileURLToPath(new URL('..', import.meta.url)),
  reactStrictMode: true,
  skipTrailingSlashRedirect: true,
  skipProxyUrlNormalize: true,

  experimental: {
    agentUpgrade: 'security',
  },

  images: {
    remotePatterns,
    qualities: [60, 75],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    formats: ['image/avif', 'image/webp'],
  },

  // Rewrite API và sitemap để trình duyệt dùng cùng origin với frontend.
  async rewrites() {
  let configuredBackendUrl = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredBackendUrl && configuredSiteUrl) {
    try {
      if (new URL(configuredBackendUrl).origin === new URL(configuredSiteUrl).origin) configuredBackendUrl = '';
    } catch {
      configuredBackendUrl = '';
    }
  }
  let inferredBackendUrl = '';
  if (configuredSiteUrl) {
    try {
      const storefront = new URL(configuredSiteUrl);
      inferredBackendUrl = ['localhost', '127.0.0.1'].includes(storefront.hostname)
        ? 'http://localhost:5000'
        : `${storefront.protocol}//backend.${storefront.hostname.replace(/^www\./i, '')}`;
    } catch {
      inferredBackendUrl = '';
    }
  }
  const backendUrl = configuredBackendUrl || inferredBackendUrl || (process.env.NODE_ENV === 'development' ? 'http://localhost:5000' : '');
  if (!backendUrl) throw new Error('Set NEXT_PUBLIC_SITE_URL to the storefront origin; set NEXT_PUBLIC_API_BASE_URL only when the API uses a different domain. See online-store-frontend/.env.example.');
  const normalizedBackendUrl = backendUrl.replace(/\/+$/, '');

  return {
    beforeFiles: [
      {
        source: '/api/:path*',
        destination: `${normalizedBackendUrl}/api/:path*`,
      },
      {
        source: '/sitemap.xml',
        destination: `${normalizedBackendUrl}/api/products/sitemap.xml`,
      },
      {
        source: '/sitemap',
        destination: '/site-map',
      },
    ],
  };
  },

  async headers() {
    return [
      {
        source: '/assets/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' },
        ],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
};

export default nextConfig;
