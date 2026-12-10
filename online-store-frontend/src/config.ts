/**
 * Cấu hình ứng dụng.
 * Tập trung cấu hình runtime cho URL backend.
 */

const getConfiguredBackendOrigin = (): string => {
  const configuredOrigin = (process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || '').replace(/\/+$/, '');
  const storefrontUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configuredOrigin || !storefrontUrl) return configuredOrigin;

  try {
    return new URL(configuredOrigin).origin === new URL(storefrontUrl).origin ? '' : configuredOrigin;
  } catch {
    return configuredOrigin;
  }
};

const backendOriginFromStorefront = (hostname: string): string =>
  `https://backend.${hostname.replace(/^www\./i, '')}`;

export const getBackendOrigin = (): string => {
  const configuredOrigin = getConfiguredBackendOrigin();
  if (configuredOrigin) return configuredOrigin;

  const storefrontUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (storefrontUrl) {
    try {
      const storefront = new URL(storefrontUrl);
      return backendOriginFromStorefront(storefront.hostname);
    } catch {
      return '';
    }
  }

  if (typeof window !== 'undefined') {
    const { hostname } = window.location;
    if (['localhost', '127.0.0.1'].includes(hostname)) return 'http://localhost:5000';
    return backendOriginFromStorefront(hostname);
  }

  return '';
};

export const BACKEND_URL = getBackendOrigin();
export const getApiBaseUrl = (): string =>
  typeof window === 'undefined' ? `${getBackendOrigin()}/api` : '/api';

/**
 * Cổng frontend trong môi trường phát triển.
 */
export const FRONTEND_PORT = 3000;
