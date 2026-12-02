/**
 * Thông điệp i18n của frontend.
 * 
 * 
 * 
 */

// Export rỗng để tương thích ngược nếu cần.
export const messages = {};

export const getMessage = (lang: string, path: string, fallback?: string): string => {
  return fallback || path;
};
