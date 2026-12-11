/**
 * Cấu hình ứng dụng.
 * Tập trung cấu hình runtime cho URL backend.
 */

export const getBackendOrigin = (): string => process.env.APP_BACKEND_ORIGIN || '';

export const BACKEND_URL = getBackendOrigin();
export const getApiBaseUrl = (): string =>
  typeof window === 'undefined' ? `${getBackendOrigin()}/api` : '/api';

/**
 * Cổng frontend trong môi trường phát triển.
 */
export const FRONTEND_PORT = 3000;
