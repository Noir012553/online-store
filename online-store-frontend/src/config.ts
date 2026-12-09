/**
 * Cấu hình ứng dụng.
 * Tập trung cấu hình runtime cho URL backend.
 */

const getConfiguredBackendOrigin = (): string => (process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || '').replace(/\/+$/, '');

const backendOriginFromStorefront = (hostname: string): string =>
  `https://backend.${hostname.replace(/^www\./i, '')}`;

export const getBackendOrigin = (): string => {
  const configuredOrigin = getConfiguredBackendOrigin();
  if (configuredOrigin) return configuredOrigin;

  if (typeof window !== 'undefined') {
    const { hostname } = window.location;
    if (['localhost', '127.0.0.1'].includes(hostname)) return 'http://localhost:5000';
    return backendOriginFromStorefront(hostname);
  }

  const storefrontUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!storefrontUrl) return '';
  try {
    const storefront = new URL(storefrontUrl);
    return backendOriginFromStorefront(storefront.hostname);
  } catch {
    return '';
  }
};

export const BACKEND_URL = getBackendOrigin();
export const getApiBaseUrl = (): string => `${getBackendOrigin()}/api`;

/**
 * Cổng frontend trong môi trường phát triển.
 */
export const FRONTEND_PORT = 3000;
