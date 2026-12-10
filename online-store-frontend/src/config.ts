/**
 * Cấu hình ứng dụng.
 * Tập trung cấu hình runtime cho URL backend.
 */

const backendOriginFromStorefront = (hostname: string, protocol = 'https:'): string =>
  `${protocol}//backend.${hostname.replace(/^www\./i, '')}`;

const backendOriginFromStorefrontUrl = (storefrontUrl: string): string => {
  try {
    const storefront = new URL(storefrontUrl);
    if (['localhost', '127.0.0.1'].includes(storefront.hostname)) return 'http://localhost:5000';
    return backendOriginFromStorefront(storefront.hostname, storefront.protocol);
  } catch {
    return '';
  }
};

export const getBackendOrigin = (): string => {
  const builderBackendOrigin = process.env.NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN?.trim().replace(/\/+$/, '');
  if (builderBackendOrigin) return builderBackendOrigin;

  if (typeof window !== 'undefined') {
    const { hostname } = window.location;
    if (['localhost', '127.0.0.1'].includes(hostname)) return 'http://localhost:5000';
    return backendOriginFromStorefront(hostname);
  }

  const backendUrl = process.env.BACKEND_URL?.trim();
  if (backendUrl) return backendUrl.replace(/\/+$/, '');

  const storefrontUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return storefrontUrl ? backendOriginFromStorefrontUrl(storefrontUrl) : '';
};

export const BACKEND_URL = getBackendOrigin();
export const getApiBaseUrl = (): string =>
  typeof window === 'undefined' ? `${getBackendOrigin()}/api` : '/api';

/**
 * Cổng frontend trong môi trường phát triển.
 */
export const FRONTEND_PORT = 3000;
