/**
 * Application Configuration
 * Centralized runtime configuration for backend URLs
 */

/**
 * Browser production requests use backend.<storefront-hostname>; SSR and preview may use configured fallbacks.
 */
export const PRODUCTION_BACKEND_URL = 'https://backend.manln.online';

export const getBackendOrigin = (): string => {
  if (typeof window === 'undefined') {
    return (process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || PRODUCTION_BACKEND_URL).replace(/\/+$/, '');
  }

  const { hostname, protocol } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://localhost:5000';

  const isPreviewHost = hostname.endsWith('.vercel.app')
    || hostname.endsWith('.builderio.xyz')
    || hostname.endsWith('.builderio.dev');
  if (isPreviewHost) {
    return (process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || PRODUCTION_BACKEND_URL).replace(/\/+$/, '');
  }
  if (process.env.NODE_ENV !== 'production') {
    return process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, '') || '';
  }

  const storefrontHostname = hostname.replace(/^www\./i, '');
  return `${protocol}//backend.${storefrontHostname}`;
};

export const BACKEND_URL = getBackendOrigin();
export const getApiBaseUrl = (): string => `${getBackendOrigin()}/api`;

/**
 * Frontend port (Development)
 * Used locally for development server
 */
export const FRONTEND_PORT = 3000;
