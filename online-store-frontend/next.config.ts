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
const builderBackendOrigin = process.env.NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN?.trim();
const configuredBackendOrigin = process.env.BACKEND_URL?.trim();
const configuredStorefrontOrigin = process.env.FRONTEND_URL?.trim();
let inferredBackendOrigin = '';

if (!builderBackendOrigin && !configuredBackendOrigin && configuredStorefrontOrigin) {
  let storefrontUrl: URL;
  try {
    storefrontUrl = new URL(configuredStorefrontOrigin);
  } catch {
    throw new Error('The configured storefront URL must be an absolute origin.');
  }

  const isLocalStorefront = ['localhost', '127.0.0.1'].includes(storefrontUrl.hostname);
  const isAllowedLocalHttp = process.env.NODE_ENV !== 'production' && isLocalStorefront && storefrontUrl.protocol === 'http:';
  if ((storefrontUrl.protocol !== 'https:' && !isAllowedLocalHttp)
    || storefrontUrl.username
    || storefrontUrl.password
    || storefrontUrl.pathname !== '/'
    || storefrontUrl.search
    || storefrontUrl.hash) {
    throw new Error('The configured storefront URL must be an HTTPS origin without credentials or a path.');
  }

  if (!isLocalStorefront) {
    inferredBackendOrigin = `https://backend.${storefrontUrl.hostname.replace(/^www\./i, '')}`;
  }
}

const rawBackendOrigin = builderBackendOrigin
  || configuredBackendOrigin
  || inferredBackendOrigin
  || (process.env.NODE_ENV === 'development' ? 'http://localhost:5000' : '');

if (!rawBackendOrigin) {
  throw new Error('Set FRONTEND_URL to derive the backend origin, or set BACKEND_URL or NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN to override it before building. See online-store-frontend/.env.example.');
}

let parsedBackendOrigin: URL;
try {
  parsedBackendOrigin = new URL(rawBackendOrigin);
} catch {
  throw new Error('The configured backend URL must be an absolute origin.');
}
const isLocalBackend = ['localhost', '127.0.0.1'].includes(parsedBackendOrigin.hostname);
const isAllowedLocalHttp = process.env.NODE_ENV !== 'production' && isLocalBackend && parsedBackendOrigin.protocol === 'http:';
if ((parsedBackendOrigin.protocol !== 'https:' && !isAllowedLocalHttp)
  || parsedBackendOrigin.username
  || parsedBackendOrigin.password
  || parsedBackendOrigin.pathname !== '/'
  || parsedBackendOrigin.search
  || parsedBackendOrigin.hash) {
  throw new Error('The configured backend URL must be an HTTPS origin without credentials or a path.');
}
const backendOrigin = parsedBackendOrigin.origin;

const nextConfig: NextConfig = {
  env: {
    APP_BACKEND_ORIGIN: backendOrigin,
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
  return {
    beforeFiles: [
      {
        source: '/api/:path*',
        destination: `${backendOrigin}/api/:path*`,
      },
      {
        source: '/sitemap.xml',
        destination: `${backendOrigin}/api/products/sitemap.xml`,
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
