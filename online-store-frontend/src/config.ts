/**
 * Cấu hình ứng dụng.
 * Tập trung cấu hình runtime cho URL backend.
 */

const getConfiguredBackendOrigin = (): string => (process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || '').replace(/\/+$/, '');

export const getBackendOrigin = (): string => {
  const configuredOrigin = getConfiguredBackendOrigin();
  if (configuredOrigin) return configuredOrigin;

  if (typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return 'http://localhost:5000';
  }

  return '';
};

export const BACKEND_URL = getBackendOrigin();
export const getApiBaseUrl = (): string => `${getBackendOrigin()}/api`;

/**
 * Cổng frontend trong môi trường phát triển.
 */
export const FRONTEND_PORT = 3000;
