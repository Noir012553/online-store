/**
 * Cấu hình ứng dụng.
 * Tập trung cấu hình runtime cho URL backend.
 */

const getConfiguredBackendOrigin = (): string => (process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || '').replace(/\/+$/, '');

export const getBackendOrigin = (): string => {
  if (typeof window === 'undefined') {
    return getConfiguredBackendOrigin();
  }

  const { hostname, protocol } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://localhost:5000';

  const isPreviewHost = hostname.endsWith('.vercel.app')
    || hostname.endsWith('.builderio.xyz')
    || hostname.endsWith('.builderio.dev');
  if (isPreviewHost) {
    return getConfiguredBackendOrigin();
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
 * Cổng frontend trong môi trường phát triển.
 */
export const FRONTEND_PORT = 3000;
