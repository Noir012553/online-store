/**
 * Cấu hình ứng dụng.
 * Tập trung cấu hình runtime cho URL backend.
 */

export const getBackendOrigin = (): string => {
  const configuredOrigin = process.env.NEXT_PUBLIC_BACKEND_ORIGIN?.trim().replace(/\/+$/, '');
  if (configuredOrigin) return configuredOrigin;
  return process.env.NODE_ENV === 'development' ? 'http://localhost:5000' : '';
};

export const BACKEND_URL = getBackendOrigin();
export const getApiBaseUrl = (): string =>
  typeof window === 'undefined' ? `${getBackendOrigin()}/api` : '/api';

/**
 * Cổng frontend trong môi trường phát triển.
 */
export const FRONTEND_PORT = 3000;
