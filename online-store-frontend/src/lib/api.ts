/**
 * Client API kết nối frontend trực tiếp tới backend runtime, đồng thời tập trung xử lý xác thực và interceptors.
 * Origin production được suy ra từ hostname cửa hàng; preview có thể ghi đè bằng cấu hình.
 * Gộp request đang chờ để tránh gọi trùng và hỗ trợ hủy request khi component bị tháo.
 */

import { getBackendOrigin, getApiBaseUrl } from '../config';
import type { ProductDescriptionImage, ProductPromotion } from './data';
import { handleApiError } from './errorHandler';
import { productAdapter } from './adapters';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from './i18n/types';

export { getBackendOrigin };

// Lấy ngôn ngữ hiện tại từ localStorage và an toàn khi render phía máy chủ.
// Phải dùng cùng khóa với LanguageContext (laptopstore_lang).
function getCurrentLang(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const stored = localStorage.getItem('laptopstore_lang');
    const normalized = stored?.toLowerCase().split('-')[0];
    return normalized && SUPPORTED_LOCALES.includes(normalized as Locale)
      ? normalized as Locale
      : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/**
 * Thêm `lang` vào request dữ liệu động để API trả nội dung theo ngôn ngữ hiện tại.
 * Chỉ áp dụng cho endpoint hỗ trợ bản địa hóa và không ghi đè tham số `lang` có sẵn.
 */
function buildLocalizedUrl(endpoint: string): string {
  const localizableEndpoints = [
    '/products',
    '/categories',
    '/brands',
    '/orders',
    '/shipping',
    '/coupons',
    '/banners',
    '/reviews',
  ];

  const needsLocalization = localizableEndpoints.some(ep => endpoint.includes(ep));

  if (!needsLocalization) return endpoint;

  const separator = endpoint.includes('?') ? '&' : '?';
  const currentLang = getCurrentLang();

  if (endpoint.includes('lang=')) return endpoint;

  return `${endpoint}${separator}lang=${currentLang}`;
}

export interface R2AssetReference {
  [key: string]: unknown;
  sourceUrl?: string | null;
  storageProvider: 'r2';
  storageAccount: string;
  bucket: string;
  storageKey: string;
  publicUrl: string;
  publicId: string;
  contentHash: string;
  mimeType: string;
  bytes: number;
}

export interface BackendProduct {
  _id: string;
  id?: string;
  name: string;
  brand: string;
  category?: { _id?: string; id?: string; name?: string; translationKey?: string } | string;
  categoryName?: string;
  price: number;
  formattedPrice?: string;
  baseCurrencyCode: string;
  originalPrice?: number;
  formattedOriginalPrice?: string;
  discountPercentage?: number;
  image?: string;
  imageAsset?: R2AssetReference | null;
  images?: string[];
  imageAssets?: R2AssetReference[];
  rating?: number;
  numReviews?: number;
  reviews?: number | unknown[];
  countInStock?: number;
  specs?: Record<string, string | number>;
  specLabels?: Record<string, string>;
  description?: string;
  technicalDescription?: string;
  descriptionImages?: ProductDescriptionImage[];
  promotions?: ProductPromotion[];
  specDisplay?: Array<{ field: string; label: string; value: string }>;
  featured?: boolean;
  deal?: { discount: number; endTime?: string | Date };
  localizedSlugs?: Partial<Record<Locale, string>>;
}

const API_URL = getApiBaseUrl;
const debugApi = (..._args: unknown[]): void => {};

const describeResponse = (data: unknown) => ({
  type: Array.isArray(data) ? 'array' : data === null ? 'null' : typeof data,
  arrayLength: Array.isArray(data) ? data.length : undefined,
  keys: data && typeof data === 'object' && !Array.isArray(data)
    ? Object.keys(data).slice(0, 20)
    : undefined,
});

const isFeaturedProductsEndpoint = (endpoint: string) => endpoint.includes('/products/featured/list');

// Kiểu tùy chọn fetch mở rộng, có thêm timeout.
interface FetchOptions extends RequestInit {
  timeout?: number;
  skipCache?: boolean; // Bỏ gộp request cho những request được chỉ định.
  skipAuthRecovery?: boolean; // Endpoint xác thực tự xử lý phản hồi 401.
  skipErrorToast?: boolean; // Request tùy chọn tự hiển thị trạng thái lỗi.
  retry?: boolean; // Cờ nội bộ ngăn vòng lặp thử lại vô hạn.
  skipRetry?: boolean; // Bỏ thử lại tự động với endpoint tốn tài nguyên.
  adapter?: (data: any) => any; // Adapter tùy chọn để chuyển đổi dữ liệu phản hồi.
}

interface ExportJobResponse {
  jobId: string;
  status: 'queued' | 'processing' | 'ready' | 'failed' | 'cancelled';
  attempts: number;
  downloadUrl?: string | null;
  errorMessage?: string | null;
}

// Lưu request đang chờ để tránh gọi API trùng lặp.
// Khóa là chữ ký request (method + endpoint + body).
// Giá trị là Promise trả về dữ liệu phản hồi.
const pendingRequests = new Map<string, Promise<any>>();

// Ghi thời điểm bắt đầu request để vô hiệu hóa cache cũ sau timeout.
const requestTimestamps = new Map<string, number>();
const REQUEST_CACHE_TTL = 5000; // Cửa sổ gộp request kéo dài 5 giây.


let inMemoryAccessToken: string | null = null;


let isHandlingUnauthorized = false;
let isRefreshing = false;
let refreshPromise: Promise<boolean | 'rate_limited'> | null = null;
let refreshBlockedUntil = 0;
let authRefreshPromise: Promise<any> | null = null;
const REFRESH_BLOCKED_UNTIL_KEY = 'laptopstore_refresh_blocked_until';

const getPersistedRefreshBlockedUntil = () => {
  if (typeof window === 'undefined') return 0;
  try {
    const blockedUntil = Number(localStorage.getItem(REFRESH_BLOCKED_UNTIL_KEY));
    return Number.isFinite(blockedUntil) ? blockedUntil : 0;
  } catch {
    return 0;
  }
};

const persistRefreshBlockedUntil = (retryAfterSeconds: number) => {
  if (typeof window === 'undefined' || !Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) return;
  try {
    localStorage.setItem(
      REFRESH_BLOCKED_UNTIL_KEY,
      String(Date.now() + retryAfterSeconds * 1000),
    );
  } catch {
    return;
  }
};

const clearPersistedRefreshBlock = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(REFRESH_BLOCKED_UNTIL_KEY);
  } catch {
    return;
  }
};

const requestAuthRefresh = async () => {
  if (typeof window === 'undefined' || Date.now() < getPersistedRefreshBlockedUntil()) {
    return undefined;
  }

  if (authRefreshPromise) return authRefreshPromise;

  if (isRefreshing && refreshPromise) {
    const refreshed = await refreshPromise;
    return refreshed === true ? { accessToken: getAuthToken() } : undefined;
  }

  authRefreshPromise = apiCall('/users/refresh', {
    method: 'POST',
    skipCache: true,
    skipAuthRecovery: true,
    skipErrorToast: true,
  })
    .then((data) => {
      clearPersistedRefreshBlock();
      return data;
    })
    .catch((error: any) => {
      if (error?.status === 429) {
        persistRefreshBlockedUntil(Number(error.retryAfter));
      }
      throw error;
    })
    .finally(() => {
      authRefreshPromise = null;
    });

  return authRefreshPromise;
};

const createRequestSignature = (endpoint: string, options: FetchOptions): string => {
  const method = options.method || 'GET';
  const body = options.body ? String(options.body) : '';
  const session = getAuthToken() || 'anonymous';
  return `${method}:${endpoint}:${body}:${session}`;
};

/**
 * Lấy JWT lưu trong bộ nhớ để hạn chế nguy cơ lộ token khi xảy ra XSS.
 * Khi tải lại trang, access token trong bộ nhớ mất đi; AuthContext lấy token mới từ refresh token trong cookie httpOnly.
 */
export const getAuthToken = () => {
  if (typeof window === 'undefined') return null;
  return inMemoryAccessToken || null;
};

/** AuthContext gọi hàm này để cập nhật access token trong bộ nhớ. */
export const setInMemoryAccessToken = (token: string | null) => {
  inMemoryAccessToken = token;
  if (token) isHandlingUnauthorized = false;
};

export const clearInMemoryAccessToken = () => {
  inMemoryAccessToken = null;
};


export const clearPersistedRefreshBlockState = () => {
  refreshBlockedUntil = 0;
  clearPersistedRefreshBlock();
};

/**
 * Làm mới access token từ refresh token trong cookie httpOnly sau phản hồi 401.
 * Dùng chung Promise nếu thao tác refresh đang chạy; thành công cho phép thử lại request, thất bại sẽ đăng xuất.
 */
const refreshAccessToken = async (): Promise<boolean | 'rate_limited'> => {
  if (typeof window === 'undefined' || isHandlingUnauthorized) return false;
  if (Date.now() < refreshBlockedUntil || Date.now() < getPersistedRefreshBlockedUntil()) {
    return 'rate_limited';
  }

  if (authRefreshPromise) {
    try {
      const data = await authRefreshPromise;
      const newAccessToken = data?.accessToken || data?.token;
      if (newAccessToken) {
        inMemoryAccessToken = newAccessToken;
        return true;
      }
    } catch (error: any) {
      if (error?.status === 429) return 'rate_limited';
      handleUnauthorized();
      return false;
    }
    handleUnauthorized();
    return false;
  }

  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;

  refreshPromise = (async () => {
    try {
      // Gọi refresh endpoint (refresh token tự động gửi từ cookie nhờ credentials: 'include')
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(new Error('refresh_token_timeout')), 5000);

      try {
        const response = await fetch(`${API_URL()}/users/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include', // Gửi refresh token từ httpOnly cookie
          signal: controller.signal,
        });

        if (response.status === 429) {
          const retryAfterSeconds = Number(response.headers.get('Retry-After'));
          if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
            refreshBlockedUntil = Date.now() + retryAfterSeconds * 1000;
            persistRefreshBlockedUntil(retryAfterSeconds);
          }
          return 'rate_limited';
        }

        if (!response.ok) {

          handleUnauthorized();
          return false;
        }

        // Refresh thành công → cập nhật access token
        const data = await response.json();
        const newAccessToken = data.accessToken || data.token;

        if (!newAccessToken) {
          handleUnauthorized();
          return false;
        }

        inMemoryAccessToken = newAccessToken;
        clearPersistedRefreshBlock();
        return true;
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (error) {
      handleUnauthorized();
      return false;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
};


const handleUnauthorized = () => {
  if (typeof window === 'undefined' || isHandlingUnauthorized) return;

  isHandlingUnauthorized = true;
  clearInMemoryAccessToken();
  window.dispatchEvent(new CustomEvent('auth:logout'));

  const pathname = window.location.pathname;
  const isLoginPage = pathname.endsWith('/login') || pathname.endsWith('/login/');
  if (isLoginPage) return;

  const from = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.location.assign(`/login?from=${encodeURIComponent(from)}`);
};



/** Gửi request API, gộp GET đang chờ và hủy request theo signal do caller cung cấp. */
export async function apiCall<T = any>(
  endpoint: string,
  options: FetchOptions = {}
): Promise<T> {
  const url = `${API_URL()}${endpoint}`;
  const token = getAuthToken();
  const method = options.method || 'GET';
  const requestId = 0;

  debugApi('request:queued', {
    requestId,
    method,
    endpoint,
    url,
    hasAuthToken: Boolean(token),
    hasExternalSignal: Boolean(options.signal),
    timeout: options.timeout || 30000,
    retry: Boolean(options.retry),
    skipCache: Boolean(options.skipCache),
  });


  const headers = new Headers();
  headers.set('Content-Type', 'application/json');

  if (options.headers) {
    if (options.headers instanceof Headers) {
      for (const [k, v] of options.headers.entries()) {
        headers.set(k, v);
      }
    } else if (Array.isArray(options.headers)) {
      for (const [k, v] of options.headers) {
        headers.set(k, v);
      }
    } else {
      Object.entries(options.headers).forEach(([k, v]) => headers.set(k, String(v)));
    }
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }


  const {
    timeout: customTimeout,
    skipCache = false,
    skipAuthRecovery = false,
    skipErrorToast = false,
    skipRetry = false,
    adapter,
    signal: externalSignal,
    ...fetchOptions
  } = options;
  const timeout = customTimeout || 30000; // Tăng timeout lên 30 giây để các thao tác chậm hơn có đủ thời gian hoàn tất.

  // Request dùng signal do caller quản lý phải giữ nguyên vòng đời hủy của caller.
  const isMutation = method !== 'GET';

  if (!isMutation && !skipCache && !externalSignal) {
    const signature = createRequestSignature(endpoint, options);
    const now = Date.now();
    const lastRequestTime = requestTimestamps.get(signature) || 0;


    if (pendingRequests.has(signature) && (now - lastRequestTime) < REQUEST_CACHE_TTL) {
      return pendingRequests.get(signature) as Promise<T>;
    }


    const requestPromise = executeRequest<T>(
      url,
      headers,
      { ...fetchOptions, skipAuthRecovery, skipErrorToast, skipRetry, adapter, signal: externalSignal },
      timeout,
      endpoint,
      method,
      requestId,
    )
      .finally(() => {

        pendingRequests.delete(signature);
        requestTimestamps.delete(signature);
      });


    pendingRequests.set(signature, requestPromise);
    requestTimestamps.set(signature, now);
    return requestPromise;
  }


  return executeRequest<T>(
    url,
    headers,
    { ...fetchOptions, skipAuthRecovery, skipErrorToast, skipRetry, adapter, signal: externalSignal },
    timeout,
    endpoint,
    method,
    requestId,
  );
}

export interface StoreSettingsRecord {
  branding: {
    storeName: string;
    siteUrl: string;
    supportEmail: string;
    logoUrl: string;
    darkLogoUrl: string;
    faviconUrl: string;
  };
  maintenance: {
    enabled: boolean;
    message: string;
    scheduledStart: string | null;
    scheduledEnd: string | null;
  };
  version: number;
  updatedAt: string | null;
  updatedBy?: string | null;
}

export const settingsAPI = {
  getPublic: () => apiCall<Pick<StoreSettingsRecord, 'branding' | 'maintenance'>>('/settings/public', { skipCache: true, skipErrorToast: true }),
  getAdmin: () => apiCall<{ success: boolean; data: StoreSettingsRecord }>('/settings/admin', { skipCache: true, skipErrorToast: true }),
  update: (data: { branding?: Partial<StoreSettingsRecord['branding']>; maintenance?: Partial<StoreSettingsRecord['maintenance']> }) => apiCall<{ success: boolean; data: StoreSettingsRecord }>('/settings/admin', {
    method: 'PUT',
    body: JSON.stringify(data),
    skipErrorToast: true,
  }),
  reset: () => apiCall<{ success: boolean; data: StoreSettingsRecord }>('/settings/admin', {
    method: 'DELETE',
    skipErrorToast: true,
  }),
  getAudit: (page: number) => apiCall<{
    success: boolean;
    data: Array<{ _id: string; action: string; changedFields: string[]; version: number; userName: string; createdAt: string }>;
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/settings/admin/audit?page=${page}&pageSize=10`, { skipCache: true }),
  uploadBrandAsset: async (file: File, field: 'logo' | 'darkLogo' | 'favicon') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('field', field);
    const token = getAuthToken();
    const response = await fetch(`${API_URL()}/settings/admin/branding/assets`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'include',
      body: formData,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || result.code || 'BRANDING_UPLOAD_FAILED');
    return result as { success: boolean; data: StoreSettingsRecord };
  },
};

export type ProviderCatalogCategory = 'email' | 'payment' | 'shipping' | 'deploy' | 'storage' | 'ai';

export interface DeploymentRouterConfig {
  routerUrl: string;
  routerUrlSource: 'database' | 'environment' | 'unset';
  controlTokenConfigured: boolean;
  controlTokenValid: boolean;
  controlTokenSource: 'database' | 'environment' | 'unset';
  version: number;
  storeAvailable: boolean;
  workerOrigins: Record<'TUNNEL_FRONTEND_ORIGIN' | 'TUNNEL_BACKEND_ORIGIN' | 'VERCEL_FRONTEND_ORIGIN' | 'RENDER_BACKEND_ORIGIN', string>;
  runnerId: string;
  runnerTokenConfigured: boolean;
  runnerTokenFilePath: string;
  readinessChecklist: Record<'WORKER_DEPLOYED' | 'RUNNER_CONFIGURED' | 'STAGING_VERIFIED', boolean>;
}

export interface DeploymentStatus {
  mode: 'tunnel' | 'vercel-render';
  runnerOnline: boolean;
  lastRunnerHeartbeatAt: number | null;
  activeJob: DeploymentJob | null;
  switchEnabled: boolean;
}

export interface DeploymentJob {
  id: string;
  status: 'queued' | 'processing' | 'succeeded' | 'failed';
  action: 'stopTunnelApps' | 'startTunnelApps';
  target: 'tunnel' | 'vercel-render';
  recovery?: boolean;
  createdAt?: number | null;
  finishedAt?: number | null;
}

export interface DeploymentAuditEvent {
  _id: string;
  action: string;
  actorName: string;
  mode: 'tunnel' | 'vercel-render' | null;
  jobId: string | null;
  revision?: { provider: 'github' | 'gitlab' | null; repositoryId: string | null; fullName: string | null; branch: string | null; sha: string | null } | null;
  outcome: string;
  createdAt: string;
}

export interface DeploymentControlPlaneEvent {
  id: string;
  type: string;
  timestamp: number;
  actorId?: string | null;
  jobId?: string;
  mode?: 'tunnel' | 'vercel-render';
  passed?: boolean;
}

export interface DeploymentSourceRepository {
  id: string;
  fullName: string;
  name: string;
  owner: string;
  defaultBranch: string;
  private: boolean;
  updatedAt: string | null;
  url: string;
  cloneUrl: string;
}

export interface DeploymentSourceBranch {
  name: string;
  sha: string;
}

export interface DeploymentSourceCommit {
  sha: string;
  message: string;
  author: string;
  date: string | null;
  url: string;
}

export interface DeploymentRevisionRequest {
  provider: 'github' | 'gitlab';
  repositoryId: string;
  fullName: string;
  branch: string;
  sha: string;
  target: 'vercel' | 'render' | 'vercel-render';
  password: string;
}

export interface DeploymentRevisionResult {
  success: boolean;
  repository: string;
  branch: string;
  sha: string;
  target: string;
  deployments: Array<{ provider: string; deploymentId?: string; state?: string; url?: string | null; error?: string }>;
}

// Job deploy-preview chạy nền: frontend poll cho tới khi status khác 'processing'.
export interface DeploymentRevisionJob {
  jobId: string;
  status: 'processing' | 'succeeded' | 'failed';
  result: DeploymentRevisionResult | null;
  error: { code: string; statusCode?: number; details?: Array<{ provider: string; error: string | null }> } | null;
  createdAt: number;
  updatedAt: number;
}

export interface DeploymentStagingRevision {
  provider: 'github' | 'gitlab';
  repositoryId: string;
  fullName: string;
  branch: string;
  sha: string;
}

export interface DeploymentStagingApproval {
  id: string;
  expiresAt: string;
  sha: string;
}

export interface DeploymentProviderStatus {
  provider: 'vercel' | 'render';
  deploymentId?: string;
  status: 'ready' | 'deploying' | 'failed' | 'unverified' | 'sha_mismatch' | 'error';
  state: string;
  sha?: string | null;
  url?: string | null;
}

export interface DeploymentStagingStatus {
  ready: boolean;
  deployments: DeploymentProviderStatus[];
}

export interface DeploymentSourceControlStatus {
  github: { connected: boolean; connectedAt: string | null; expiresAt: string | null };
  gitlab: { connected: boolean; connectedAt: string | null; expiresAt: string | null };
}

export const deploymentAPI = {
  getSourceControlConfig: () => apiCall<{ success: boolean; data: DeploymentSourceControlStatus }>('/admin/deployment/source-control/config', { skipCache: true, skipErrorToast: true }),
  startSourceControlOAuth: (provider: 'github' | 'gitlab') => apiCall<{ success: boolean; data: { authorizationUrl: string } }>(`/admin/deployment/source-control/${provider}/connect`, {
    method: 'POST', body: JSON.stringify({}), skipCache: true, skipErrorToast: true, skipRetry: true, skipAuthRecovery: true,
  }),
  getSourceRepositories: (provider: 'github' | 'gitlab') => apiCall<{ success: boolean; data: DeploymentSourceRepository[] }>(`/admin/deployment/source-control/${provider}/repositories`, { skipCache: true, skipErrorToast: true }),
  getSourceBranches: (provider: 'github' | 'gitlab', repositoryId: string) => apiCall<{ success: boolean; data: DeploymentSourceBranch[] }>(`/admin/deployment/source-control/${provider}/repositories/${encodeURIComponent(repositoryId)}/branches`, { skipCache: true, skipErrorToast: true }),
  getSourceCommits: (provider: 'github' | 'gitlab', repositoryId: string, branch: string) => {
    const query = new URLSearchParams({ branch });
    return apiCall<{ success: boolean; data: DeploymentSourceCommit[] }>(`/admin/deployment/source-control/${provider}/repositories/${encodeURIComponent(repositoryId)}/commits?${query}`, { skipCache: true, skipErrorToast: true });
  },
  deploySourceRevision: (data: DeploymentRevisionRequest) => apiCall<{ success: boolean; data: { jobId: string; status: string } }>('/admin/deployment/source-control/deploy-preview', {
    method: 'POST', body: JSON.stringify(data), skipCache: true, skipErrorToast: true, skipRetry: true, skipAuthRecovery: true,
  }),
  getDeploySourceRevisionJob: (jobId: string) => apiCall<{ success: boolean; data: DeploymentRevisionJob }>(`/admin/deployment/source-control/deploy-preview/${encodeURIComponent(jobId)}`, { skipCache: true, skipErrorToast: true }),
  getStagingDeploymentStatus: (data: DeploymentStagingRevision) => {
    const query = new URLSearchParams({
      provider: data.provider,
      repositoryId: data.repositoryId,
      fullName: data.fullName,
      branch: data.branch,
      sha: data.sha,
    });
    return apiCall<{ success: boolean; data: DeploymentStagingStatus }>(`/admin/deployment/source-control/staging-status?${query}`, { skipCache: true, skipErrorToast: true });
  },
  verifyStagingRevision: (data: DeploymentStagingRevision & { confirmed: true; password: string }) => apiCall<{ success: boolean; data: DeploymentStagingApproval }>('/admin/deployment/source-control/staging-verification', {
    method: 'POST', body: JSON.stringify(data), skipCache: true, skipErrorToast: true, skipRetry: true, skipAuthRecovery: true,
  }),
  getConfig: () => apiCall<{ success: boolean; data: DeploymentRouterConfig }>('/admin/deployment/config', { skipCache: true, skipErrorToast: true }),
  saveConfig: (data: {
    routerUrl: string;
    controlToken: string;
    workerOrigins: DeploymentRouterConfig['workerOrigins'];
    runnerId: string;
    runnerToken: string;
    runnerTokenFilePath: string;
    readinessChecklist: DeploymentRouterConfig['readinessChecklist'];
    password: string;
  }) => apiCall<{ success: boolean; data: { version: number; routerUrl: string; controlTokenUpdated: boolean; runnerTokenUpdated: boolean } }>('/admin/deployment/config', {
    method: 'PUT', body: JSON.stringify(data), skipCache: true, skipErrorToast: true,
  }),
  revealRunnerToken: (password: string, signal?: AbortSignal) => apiCall<{ runnerToken: string } | { success: boolean; data: { runnerToken: string } | { key: string; value: string } }>('/admin/deployment/config/runner-token/reveal', {
    method: 'POST', body: JSON.stringify({ password }), signal, cache: 'no-store', skipCache: true, skipErrorToast: true, skipRetry: true,
  }),
  getStatus: () => apiCall<DeploymentStatus>('/admin/deployment/status', { skipCache: true, skipErrorToast: true }),
  preflight: (mode: DeploymentStatus['mode']) => apiCall<{ mode: DeploymentStatus['mode']; passed: boolean }>('/admin/deployment/preflight', {
    method: 'POST', body: JSON.stringify({ mode }), skipErrorToast: true,
  }),
  cutover: (data: DeploymentStagingRevision & { confirmed: true; writerHandoffConfirmed: true; approvalId: string }) => apiCall<DeploymentJob>('/admin/deployment/cutover', {
    method: 'POST', body: JSON.stringify(data), skipErrorToast: true,
  }),
  rollback: () => apiCall<DeploymentJob>('/admin/deployment/rollback', {
    method: 'POST', body: JSON.stringify({ confirmed: true, renderStopped: true, writerHandoffConfirmed: true }), skipErrorToast: true,
  }),
  getJob: (id: string) => apiCall<DeploymentJob>(`/admin/deployment/jobs/${encodeURIComponent(id)}`, { skipCache: true, skipErrorToast: true }),
  getAudit: () => apiCall<{
    success: boolean;
    data: DeploymentAuditEvent[];
    controlPlaneEvents: DeploymentControlPlaneEvent[];
  }>('/admin/deployment/audit?limit=50', { skipCache: true, skipErrorToast: true }),
};

export interface ProviderRegistryItem {
  code: string;
  category: ProviderCatalogCategory;
  name: string;
  capability: string;
  note: string;
  hasConfigurationSchema: boolean;
}

export interface ProviderCatalogKeyValue {
  key: string;
  value: string;
}

export interface ProviderCatalogEntry {
  _id: string;
  category: ProviderCatalogCategory;
  providerCode: string;
  name: string;
  keyValues?: ProviderCatalogKeyValue[];
  capability: string;
  capabilityNote: string;
  hasConfigurationSchema: boolean;
  configurationVersion?: number;
  version: number;
  isDeleted: boolean;
  updatedAt: string;
  deletedAt: string | null;
}

export const providerCatalogAPI = {
  getRegistry: () => apiCall<{ success: boolean; data: ProviderRegistryItem[] }>('/settings/providers/registry', { skipCache: true }),
  list: (params: { page: number; pageSize: number; status: 'active' | 'deleted' | 'all'; category?: string; search?: string }) => {
    const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize), status: params.status });
    if (params.category) query.set('category', params.category);
    if (params.search) query.set('search', params.search);
    return apiCall<{ success: boolean; data: ProviderCatalogEntry[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>(`/settings/providers?${query}`, { skipCache: true });
  },
  getById: (id: string) => apiCall<{ success: boolean; data: ProviderCatalogEntry; registry: ProviderRegistryItem[] }>(`/settings/providers/${id}`, { skipCache: true }),
  create: (data: { category: ProviderCatalogCategory; providerCode: string; name: string; keyValues: ProviderCatalogKeyValue[] }) => apiCall<{ success: boolean; data: ProviderCatalogEntry }>('/settings/providers', {
    method: 'POST', body: JSON.stringify(data), skipErrorToast: true,
  }),
  update: (id: string, data: { name: string; keyValues: ProviderCatalogKeyValue[] }) => apiCall<{ success: boolean; data: ProviderCatalogEntry }>(`/settings/providers/${id}`, {
    method: 'PUT', body: JSON.stringify(data), skipErrorToast: true,
  }),
  remove: (id: string) => apiCall<{ success: boolean; data: ProviderCatalogEntry }>(`/settings/providers/${id}`, {
    method: 'DELETE', skipErrorToast: true,
  }),
  restore: (id: string) => apiCall<{ success: boolean; data: ProviderCatalogEntry }>(`/settings/providers/${id}/restore`, {
    method: 'POST', skipErrorToast: true,
  }),
  hardDelete: (id: string) => apiCall<{ success: boolean; data: { _id: string } }>(`/settings/providers/${id}/hard`, {
    method: 'DELETE', skipErrorToast: true,
  }),
  getAudit: (id: string, page: number, pageSize = 10) => apiCall<{
    success: boolean;
    data: Array<{ _id: string; action: string; providerCode: string; changedFields: string[]; version: number; userName: string; createdAt: string }>;
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/settings/providers/${id}/audit?page=${page}&pageSize=${pageSize}`, { skipCache: true }),
};

/**
 * Thực thi fetch với timeout và xử lý lỗi.
 * Tự làm mới token khi nhận phản hồi 401.
 */
/** Thực thi fetch với timeout, xử lý lỗi và tự làm mới token khi nhận phản hồi 401. */
async function executeRequest<T = any>(
  url: string,
  headers: Headers,
  fetchOptions: FetchOptions,
  timeout: number,
  endpoint?: string,
  method?: string,
  requestId?: number,
): Promise<T> {
  const controller = new AbortController();
  const externalSignal = fetchOptions.signal;
  if (externalSignal?.aborted) {
    throw externalSignal.reason || new DOMException('The request was aborted', 'AbortError');
  }

  let didTimeout = false;
  const abortRequest = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener('abort', abortRequest, { once: true });
  const timeoutId = setTimeout(() => {
    didTimeout = true;
    controller.abort(new Error('request_timeout'));
  }, timeout);
  const startTime = Date.now();
  const methodName = method || 'GET';
  const endpointName = endpoint || url;

  debugApi('attempt:start', {
    requestId,
    method: methodName,
    endpoint: endpointName,
    timeout,
    retry: Boolean(fetchOptions.retry),
    signalAborted: Boolean(externalSignal?.aborted),
  });

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      headers,
      credentials: 'include',  // Gửi kèm cookie chứa refresh token httpOnly.
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', abortRequest);

    const duration = Date.now() - startTime;
    const responseSize = response.headers.get('content-length');

    debugApi('attempt:response', {
      requestId,
      method: methodName,
      endpoint: endpointName,
      status: response.status,
      ok: response.ok,
      durationMs: duration,
      responseSize,
      retry: Boolean(fetchOptions.retry),
    });

    if (isFeaturedProductsEndpoint(endpointName)) {
      const responseBody = await response.clone().text().catch((bodyError) => `[unreadable: ${bodyError instanceof Error ? bodyError.message : String(bodyError)}]`);
      debugApi('featured:response-body', {
        requestId,
        endpoint: endpointName,
        status: response.status,
        body: responseBody,
      });
    }

    // Xử lý phản hồi 401 khi token hết hạn hoặc không hợp lệ.
    if (response.status === 401 && !fetchOptions.skipAuthRecovery) {
      const errorCode = await response.clone().json()
        .then((data) => data?.code)
        .catch(() => undefined);

      if (errorCode === 'USER_NOT_FOUND') {
        handleUnauthorized();
        throw new Error('error_session_expired');
      }

      // Ngăn vòng lặp thử lại bằng cách kiểm tra request đã được thử lại chưa.
      const isRetry = (fetchOptions as FetchOptions).retry;

      if (isRetry) {
        // Nếu request thử lại vẫn thất bại sau khi làm mới token, đăng xuất người dùng.
        handleUnauthorized();

        if (!fetchOptions.skipErrorToast) {
          handleApiError({
            status: 401,
            message: 'error_session_expired',
            endpoint: endpointName,
            method: methodName,
          });
        }

        throw new Error('error_session_expired');
      }


      const refreshResult = await refreshAccessToken();

      if (refreshResult === 'rate_limited') {
        if (!fetchOptions.skipErrorToast) {
          handleApiError({
            status: 429,
            message: 'error_rate_limited',
            endpoint: endpointName,
            method: methodName,
          });
        }
        throw new Error('error_rate_limited');
      }

      if (!refreshResult) {

        if (!fetchOptions.skipErrorToast) {
          handleApiError({
            status: 401,
            message: 'error_session_expired',
            endpoint: endpointName,
            method: methodName,
          });
        }

        throw new Error('error_session_expired');
      }



      const newToken = getAuthToken();
      if (newToken) {
        headers.set('Authorization', `Bearer ${newToken}`);
      }

      debugApi('retry:auth-refresh', {
        requestId,
        endpoint: endpointName,
        status: response.status,
      });
      return await executeRequest<T>(url, headers, { ...fetchOptions, retry: true }, timeout, endpoint, method, requestId);
    }

    const isRetry = Boolean((fetchOptions as FetchOptions).retry);
    // 530 là mã Cloudflare khi tunnel/origin không kết nối được; coi như lỗi upstream để GET thử lại.
    const isRetryableUpstreamStatus = [500, 502, 503, 504, 530].includes(response.status);
    if (methodName === 'GET' && isRetryableUpstreamStatus && !isRetry && !fetchOptions.skipRetry && !isFeaturedProductsEndpoint(endpointName)) {
      debugApi('retry:upstream-status', {
        requestId,
        endpoint: endpointName,
        status: response.status,
      });
      return await executeRequest<T>(url, headers, { ...fetchOptions, retry: true }, timeout, endpoint, method, requestId);
    }

    if (!response.ok) {
      let errorMessage = `api_error`;
      let errorCode: string | undefined;
      let errorParams: Record<string, unknown> | undefined;
      let errorFields: string[] | undefined;
      try {
        const errorData = await response.json();
        if (typeof errorData?.message === 'string') {
          errorMessage = errorData.message;
        } else if (typeof errorData?.error === 'string') {
          errorMessage = errorData.error;
        }
        errorCode = errorData?.code;
        errorParams = errorData?.params;
        errorFields = Array.isArray(errorData?.errors)
          ? errorData.errors.map((item: any) => item?.field).filter((field: unknown): field is string => typeof field === 'string')
          : undefined;
      } catch (parseError) {
        // Body không phải JSON. Với lỗi gateway/hạ tầng (502/503/504/530) nghĩa là
        // tunnel/origin tạm thời không kết nối được — xử như lỗi mạng để báo rõ cho người dùng.
        if ([502, 503, 504, 530].includes(response.status)) {
          errorMessage = 'network_error_title';
        } else {
          // Trường hợp còn lại: dùng mã trạng thái HTTP.
          errorMessage = `http_error`;
        }
      }

      if (!fetchOptions.skipErrorToast) {
        handleApiError({
          status: response.status,
          message: errorMessage,
          code: errorCode,
          params: errorParams,
          endpoint: endpointName,
          method: methodName,
        });
      }

      const apiError = new Error(errorMessage) as Error & {
        code?: string;
        params?: Record<string, unknown>;
        status?: number;
        retryAfter?: number;
        fields?: string[];
        endpoint?: string;
        method?: string;
      };
      apiError.code = errorCode;
      apiError.params = errorParams;
      apiError.fields = errorFields;
      apiError.status = response.status;
      apiError.endpoint = endpointName;
      apiError.method = methodName;
      const retryAfter = Number(response.headers.get('Retry-After'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) {
        apiError.retryAfter = retryAfter;
      }
      throw apiError;
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const data = await response.json();

    debugApi('response:parsed', {
      requestId,
      endpoint: endpointName,
      ...describeResponse(data),
    });

    if (isFeaturedProductsEndpoint(endpointName)) {
      debugApi('featured:parsed-payload', {
        requestId,
        endpoint: endpointName,
        payload: data,
      });
    }


    if (fetchOptions.adapter) {
      try {
        const adaptedData = fetchOptions.adapter(data);
        debugApi('response:adapted', {
          requestId,
          endpoint: endpointName,
          ...describeResponse(adaptedData),
        });
        return adaptedData;
      } catch (adapterError) {
        debugApi('response:adapter-error', {
          requestId,
          endpoint: endpointName,
          errorName: adapterError instanceof Error ? adapterError.name : typeof adapterError,
          message: adapterError instanceof Error ? adapterError.message : String(adapterError),
          stack: adapterError instanceof Error ? adapterError.stack : undefined,
          payload: data,
        });
        // Dùng dữ liệu gốc nếu adapter gặp lỗi.
        return data as T;
      }
    }

    return data as T;
  } catch (error) {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', abortRequest);

    debugApi('attempt:error', {
      requestId,
      method: methodName,
      endpoint: endpointName,
      durationMs: Date.now() - startTime,
      retry: Boolean(fetchOptions.retry),
      externalAborted: Boolean(externalSignal?.aborted),
      name: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : String(error),
      code: typeof error === 'object' && error !== null ? String((error as any).code || '') : undefined,
      causeCode: typeof error === 'object' && error !== null ? String((error as any).cause?.code || '') : undefined,
    });

    const duration = Date.now() - startTime;

    if (externalSignal?.aborted) {
      throw error;
    }

    const isTimeoutError = didTimeout
      || (error instanceof Error && (error.name === 'TimeoutError' || error.message === 'request_timeout'));

    if (isTimeoutError) {
      debugApi('timeout:detected', {
        requestId,
        endpoint: endpointName,
        timeout,
        externalAborted: Boolean(externalSignal?.aborted),
      });
      const timeoutError = 'request_timeout';

      if (!fetchOptions.skipErrorToast) {
        handleApiError({
          status: 408,
          message: timeoutError,
          endpoint: endpointName,
          method: methodName,
        });
      }

      throw new Error(timeoutError);
    }

    const errorMessage = error instanceof Error ? error.message : String(error);
    const transportErrorCode = typeof error === 'object' && error !== null
      ? String((error as any).code || (error as any).cause?.code || '')
      : '';
    const isNetworkTransportError = errorMessage.includes('Failed to fetch')
      || errorMessage.includes('fetch failed')
      || ['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'UND_ERR_SOCKET'].includes(transportErrorCode);

    if (isNetworkTransportError) {
      const networkError = 'network_error_title';

      if (methodName === 'GET' && !(fetchOptions as FetchOptions).retry && !fetchOptions.skipRetry && !isFeaturedProductsEndpoint(endpointName)) {
        debugApi('retry:transport-error', {
          requestId,
          endpoint: endpointName,
          message: errorMessage,
          code: transportErrorCode,
        });
        try {
          return await executeRequest<T>(url, headers, { ...fetchOptions, retry: true }, timeout, endpoint, method, requestId);
        } catch (retryError) {
          if (!fetchOptions.skipErrorToast) {
            handleApiError({
              status: 0,
              message: networkError,
              endpoint: endpointName,
              method: methodName,
            });
          }
          throw new Error(networkError);
        }
      }

      if (!fetchOptions.skipErrorToast) {
        handleApiError({
          status: 0,
          message: networkError,
          endpoint: endpointName,
          method: methodName,
        });
      }

      throw new Error(networkError);
    }

    // Hiển thị toast cho các lỗi mạng khác.
    if (!fetchOptions.skipErrorToast && error instanceof Error && !error.message.includes('API Error')) {
      if (error.message.includes('Network')) {
        handleApiError({
          status: 0,
          message: error.message,
          endpoint: endpointName,
          method: methodName,
        });
      }
    }

    throw error;
  }
}


export const productAPI = {
  /**
   * Lấy danh sách sản phẩm
   * @param page - Trang hiện tại
   * @param keyword - Từ khóa tìm kiếm
   * @param category - Lọc theo danh mục
   * @param brand - Lọc theo hãng
   * @param pageSize - Số sản phẩm trên một trang (mặc định: 9)
   * @param minPrice - Giá tối thiểu
   * @param maxPrice - Giá tối đa
   * @param inStock - Lọc theo trạng thái kho (true: còn hàng, false: hết hàng)
   * @param minDiscount - Giảm giá tối thiểu (%)
   * @param maxDiscount - Giảm giá tối đa (%)
   * @param lang - Locale hiện tại
   * @param featured - Lọc sản phẩm nổi bật
   * @param hotDeal - Lọc sản phẩm có deal
   * @param minRating - Đánh giá tối thiểu
   * @param maxRating - Đánh giá tối đa
   * @param requestOptions - Tùy chọn hủy request
   * @param sortBy - Cách sắp xếp kết quả
   * @param shockDeal - Lọc sản phẩm giảm từ 30% trở lên
   */
  getAdminProducts: async (
    page = 1,
    keyword?: string,
    category?: string,
    brand?: string,
    pageSize = 10,
    locale: string = getCurrentLang(),
    currencyCode?: string,
  ) => {
    const params = new URLSearchParams({
      pageNumber: page.toString(),
      pageSize: pageSize.toString(),
      lang: locale,
      locale,
    });
    if (keyword) params.append('keyword', keyword);
    if (category) params.append('category', category);
    if (brand) params.append('brand', brand);
    if (currencyCode) params.append('currencyCode', currencyCode);

    return apiCall(`/products/admin/list?${params.toString()}`, {
      adapter: (data) => ({
        ...data,
        products: productAdapter.transformArray(data.products),
      }),
    });
  },

  getProducts: async (
    page = 1,
    keyword?: string,
    category?: string,
    brand?: string,
    pageSize = 9,
    minPrice?: number,
    maxPrice?: number,
    inStock?: boolean,
    minDiscount?: number,
    maxDiscount?: number,
    featured?: boolean,
    hotDeal?: boolean,
    minRating?: number,
    maxRating?: number,
    lang?: string,
    locale: string = lang || getCurrentLang(),
    currencyCode?: string,
    requestOptions?: Pick<FetchOptions, 'signal' | 'skipErrorToast' | 'timeout'>,
    sortBy = 'featured',
    shockDeal?: boolean
  ) => {
    const params = new URLSearchParams();
    params.append('pageNumber', page.toString());
    params.append('pageSize', pageSize.toString());
    params.append('lang', lang || getCurrentLang());
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    if (keyword) params.append('keyword', keyword);
    if (category) params.append('category', category);
    if (brand) params.append('brand', brand);
    if (minPrice !== undefined) params.append('minPrice', minPrice.toString());
    if (maxPrice !== undefined) params.append('maxPrice', maxPrice.toString());
    if (inStock !== undefined) params.append('inStock', inStock.toString());
    if (minDiscount !== undefined) params.append('minDiscount', minDiscount.toString());
    if (maxDiscount !== undefined) params.append('maxDiscount', maxDiscount.toString());
    if (featured !== undefined) params.append('featured', featured.toString());
    if (hotDeal !== undefined) params.append('hasDeal', hotDeal.toString());
    if (minRating !== undefined) params.append('minRating', minRating.toString());
    if (maxRating !== undefined) params.append('maxRating', maxRating.toString());
    if (sortBy) params.append('sortBy', sortBy);
    if (shockDeal !== undefined) params.append('shockDeal', shockDeal.toString());

    return apiCall(`/products?${params.toString()}`, {
      adapter: (data) => ({
        ...data,
        products: productAdapter.transformArray(data.products)
      }),
      ...requestOptions
    });
  },


  /**
   * Lấy danh sách sản phẩm tối ưu (không populate reviews) - dùng cho home page
   * Nhẹ hơn getProducts, không bị timeout
   */
  getFeaturedProducts: async (
    page = 1,
    keyword?: string,
    category?: string,
    brand?: string,
    pageSize = 9,
    minPrice?: number,
    maxPrice?: number,
    inStock?: boolean,
    lang?: string,
    locale: string = lang || getCurrentLang(),
    currencyCode?: string,
    hasSpecs?: boolean,
    prioritizeSpecs?: boolean,
    hasDeal?: boolean,
    highlighted?: boolean,
    featuredOnly?: boolean,
    shockDeal?: boolean,
    requestOptions?: Pick<FetchOptions, 'signal' | 'skipErrorToast' | 'timeout'>,
    hasPriceReduction?: boolean,
    minDiscount?: number,
  ) => {
    const params = new URLSearchParams();
    params.append('pageNumber', page.toString());
    params.append('pageSize', pageSize.toString());
    params.append('lang', lang || getCurrentLang());
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    if (keyword) params.append('keyword', keyword);
    if (category) params.append('category', category);
    if (brand) params.append('brand', brand);
    if (minPrice !== undefined) params.append('minPrice', minPrice.toString());
    if (maxPrice !== undefined) params.append('maxPrice', maxPrice.toString());
    if (inStock !== undefined) params.append('inStock', inStock.toString());
    if (hasSpecs !== undefined) params.append('hasSpecs', hasSpecs.toString());
    if (prioritizeSpecs !== undefined) params.append('prioritizeSpecs', prioritizeSpecs.toString());
    if (hasDeal !== undefined) params.append('hasDeal', hasDeal.toString());
    if (highlighted !== undefined) params.append('highlighted', highlighted.toString());
    if (featuredOnly !== undefined) params.append('featuredOnly', featuredOnly.toString());
    if (shockDeal !== undefined) params.append('shockDeal', shockDeal.toString());
    if (hasPriceReduction !== undefined) params.append('hasPriceReduction', hasPriceReduction.toString());
    if (minDiscount !== undefined) params.append('minDiscount', minDiscount.toString());

    return apiCall(`/products/featured/list?${params.toString()}`, {
      ...requestOptions,
      adapter: (data) => ({
        ...data,
        products: productAdapter.transformArray(data.products)
      })
    });
  },

  /**
   * Lấy chi tiết sản phẩm
   */
  getAdminProductById: async (
    id: string,
    lang: Locale = getCurrentLang(),
    requestOptions?: Pick<FetchOptions, 'skipErrorToast'>,
  ) => {
    const params = new URLSearchParams({ lang, locale: lang });
    return apiCall(`/products/admin/${id}?${params.toString()}`, {
      adapter: (data) => productAdapter.transform(data),
      skipCache: true,
      ...requestOptions,
    });
  },

  getProductById: async (
    id: string,
    lang?: Locale,
    requestOptions?: Pick<FetchOptions, 'signal'>,
    locale: string = lang || getCurrentLang(),
    currencyCode?: string,
  ) => {
    const params = new URLSearchParams({
      lang: lang || getCurrentLang(),
      locale,
    });
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/products/${id}?${params.toString()}`, {
      adapter: (data) => productAdapter.transform(data),
      ...requestOptions
    });
  },

  getProductBySlug: async (
    slug: string,
    requestOptions?: Pick<FetchOptions, 'signal'>,
  ) => apiCall(`/products/slug/${encodeURIComponent(slug)}`, {
    adapter: (data) => ({
      ...data,
      product: productAdapter.transform(data.product),
    }),
    ...requestOptions,
  }),


  /**
   * Lấy sản phẩm được đánh giá cao nhất
   * @param lang - Ngôn ngữ (mặc định: hiện tại)
   */
  getTopRated: async (lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/products/top/rated?${params.toString()}`, {
      adapter: (data) => productAdapter.transformArray(data)
    });
  },

  /**
   * Lấy thống kê chung của cửa hàng
   */
  getStatsOverview: async (locale?: string, currencyCode?: string) => {
    const params = new URLSearchParams({ lang: locale || getCurrentLang() });
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/products/stats/overview?${params.toString()}`);
  },

  getAboutMedia: async () => {
    return apiCall('/products/about/media');
  },

  /**
   * Lấy testimonials từ reviews
   */
  getTestimonials: async (limit?: number, locale?: string) => {
    const params = new URLSearchParams();
    if (limit) params.append('limit', limit.toString());
    params.append('lang', locale || getCurrentLang());
    return await apiCall(`/products/testimonials/featured?${params.toString()}`);
  },

  /**
   * Tạo sản phẩm mới (chỉ dành cho quản trị viên)
   */
  createProduct: async (formData: FormData) => {
    const token = getAuthToken();
    const url = `${API_URL()}/products?lang=${encodeURIComponent(getCurrentLang())}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData, // FormData tự thiết lập Content-Type.
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || errorData.message || 'product_creation_failed');
    }

    const data = await response.json();
    return productAdapter.transform(data);
  },

  /**
   * Cập nhật sản phẩm (chỉ dành cho quản trị viên)
   */
  updateProduct: async (id: string, formData: FormData) => {
    const token = getAuthToken();
    const url = `${API_URL()}/products/${id}?lang=${encodeURIComponent(getCurrentLang())}`;

    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData,
    });

    if (!response.ok) {
      throw new Error('product_update_failed');
    }

    const data = await response.json();
    return productAdapter.transform(data);
  },

  /**
   * Xóa sản phẩm (chỉ dành cho quản trị viên)
   */
  deleteProduct: async (id: string) => {
    return apiCall(`/products/${id}`, { method: 'DELETE', skipErrorToast: true });
  },

  hardDeleteProduct: async (id: string) => {
    return apiCall(`/products/${id}/hard`, { method: 'DELETE', skipErrorToast: true });
  },

  /**
   * Lấy danh sách sản phẩm đã xóa (chỉ dành cho quản trị viên)
   */
  getDeletedProducts: async (page = 1, pageSize = 9, lang?: Locale, keyword?: string) => {
    const params = new URLSearchParams();
    params.append('pageNumber', page.toString());
    params.append('pageSize', pageSize.toString());
    if (keyword?.trim()) params.append('keyword', keyword.trim());
    const endpoint = `/products/deleted/list?${params.toString()}`;
    const finalEndpoint = lang ? `${endpoint}&lang=${lang}` : buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint, {
      adapter: (data) => ({
        ...data,
        products: productAdapter.transformArray(data.products)
      })
    });
  },

  /**
   * Khôi phục sản phẩm đã xóa (chỉ dành cho quản trị viên)
   */
  restoreProduct: async (id: string) => {
    return apiCall(`/products/${id}/restore`, {
      method: 'PUT',
      adapter: (data) => productAdapter.transform(data),
      skipErrorToast: true,
    });
  },

  /**
   * @param format - 'json' hoặc 'csv'
   * @param category - Lọc theo danh mục (không bắt buộc)
   * @param brand - Lọc theo hãng (không bắt buộc)
   * @param limit - Giới hạn số sản phẩm (mặc định: 10000)
   */
  exportProducts: async (format: 'json' | 'csv' = 'json', category?: string, brand?: string, limit?: number, locale?: string) => {
    const params = new URLSearchParams();
    params.append('format', format);
    if (locale) params.append('lang', locale);
    if (category && category !== 'all') params.append('category', category);
    if (brand && brand !== 'all') params.append('brand', brand);
    if (limit) params.append('limit', limit.toString());

    const token = getAuthToken();
    const url = `${API_URL()}/products/admin/export?${params.toString()}`;

    const response = await fetch(url, {
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      credentials: 'include',
    });

    if (!response.ok) {

      let errorMessage = 'product_export_failed';
      try {
        const errorData = await response.json();
        errorMessage = errorData.message || errorData.error || errorMessage;
      } catch (e) {

        errorMessage = response.statusText || errorMessage;
      }
      throw new Error(errorMessage);
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/zip')) {
      throw new Error('product_export_invalid_file');
    }

    const blob = await response.blob();
    if (blob.size === 0) {
      throw new Error('product_export_empty_file');
    }
    return blob;
  },

  /**
   * Lấy thống kê export (categories, brands, total count)
   */
  getExportStats: async (
    locale?: string,
    requestOptions?: Pick<FetchOptions, 'signal' | 'skipErrorToast' | 'timeout'>,
  ) => {
    const endpoint = '/products/admin/export-stats';
    const finalEndpoint = locale ? `${endpoint}?lang=${locale}` : buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint, requestOptions);
  },

  exportProductBundle: async (
    category?: string,
    brand?: string,
    limit?: number,
    locale?: string,
    format: 'json' | 'csv' = 'json',
    requestOptions?: Pick<FetchOptions, 'signal' | 'timeout'>,
  ) => {
    const params = new URLSearchParams();
    params.append('format', format);
    if (locale) params.append('locales', locale);
    if (category && category !== 'all') params.append('category', category);
    if (brand && brand !== 'all') params.append('brand', brand);
    if (limit) params.append('limit', limit.toString());

    const token = getAuthToken();
    const controller = new AbortController();
    const externalSignal = requestOptions?.signal;
    const abortRequest = () => controller.abort(externalSignal?.reason);
    const timeoutId = window.setTimeout(
      () => controller.abort(new Error('request_timeout')),
      requestOptions?.timeout ?? 120000,
    );
    externalSignal?.addEventListener('abort', abortRequest, { once: true });
    if (externalSignal?.aborted) abortRequest();

    try {
      const response = await fetch(`${API_URL()}/products/admin/export-bundle?${params.toString()}`, {
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        credentials: 'include',
        signal: controller.signal,
      });

      if (!response.ok) {
        let errorMessage = 'product_export_failed';
        try {
          const errorData = await response.json();
          errorMessage = errorData.message || errorData.error || errorMessage;
        } catch {
          errorMessage = response.statusText || errorMessage;
        }
        throw new Error(errorMessage);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/zip')) {
        throw new Error('product_export_invalid_file');
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        throw new Error('product_export_empty_file');
      }

      return blob;
    } finally {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', abortRequest);
    }
  },

  exportProductBundleAsync: async (
    category?: string,
    brand?: string,
    limit?: number,
    locale?: string,
    format: 'json' | 'csv' = 'json',
    requestOptions?: Pick<FetchOptions, 'signal' | 'timeout'>,
    idempotencyKey?: string,
  ): Promise<Blob> => {
    const params = new URLSearchParams({ format, async: 'true' });
    if (locale) params.append('locales', locale);
    if (category && category !== 'all') params.append('category', category);
    if (brand && brand !== 'all') params.append('brand', brand);
    if (limit) params.append('limit', limit.toString());

    const externalSignal = requestOptions?.signal;
    const timeout = requestOptions?.timeout ?? 30 * 60 * 1000;
    const deadline = Date.now() + timeout;
    const fetchJob = async (endpoint: string, init: RequestInit = {}) => {
      const normalizedEndpoint = endpoint.startsWith('/api/')
        ? endpoint.slice('/api'.length)
        : endpoint;
      let hasRetried = false;

      while (true) {
        if (externalSignal?.aborted) {
          throw externalSignal.reason || new DOMException('The request was aborted', 'AbortError');
        }

        try {
          const currentToken = getAuthToken();
          const response = await fetch(`${API_URL()}${normalizedEndpoint}`, {
            ...init,
            headers: {
              ...(currentToken && { Authorization: `Bearer ${currentToken}` }),
              ...init.headers,
            },
            credentials: 'include',
            signal: externalSignal,
          });

          if (response.status === 401 && !hasRetried) {
            const refreshResult = await refreshAccessToken();
            if (refreshResult === true) {
              hasRetried = true;
              continue;
            }
          }

          if (!response.ok) {
            let errorMessage = 'product_export_failed';
            try {
              const errorData = await response.json();
              errorMessage = errorData.message || errorData.error || errorMessage;
            } catch {
              errorMessage = response.statusText || errorMessage;
            }
            const requestError = new Error(errorMessage) as Error & {
              status?: number;
              retryAfterMs?: number;
            };
            requestError.status = response.status;
            const retryAfter = Number(response.headers.get('Retry-After'));
            if (Number.isFinite(retryAfter) && retryAfter > 0) {
              requestError.retryAfterMs = retryAfter * 1000;
            }
            throw requestError;
          }
          return response;
        } catch (error) {
          if (!hasRetried && !externalSignal?.aborted && error instanceof TypeError) {
            hasRetried = true;
            await new Promise(resolve => window.setTimeout(resolve, 250));
            continue;
          }
          throw error;
        }
      }
    };

    const enqueueResponse = await fetchJob(`/products/admin/export-bundle?${params.toString()}`, {
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    });
    if (enqueueResponse.status !== 202) {
      throw new Error('product_export_async_enqueue_failed');
    }

    const enqueueData = await enqueueResponse.json() as ExportJobResponse;
    if (!enqueueData.jobId) throw new Error('product_export_job_missing');

    const waitForPoll = (delayMs: number) => new Promise<void>((resolve, reject) => {
      let timerId: number;
      const abortWait = () => {
        window.clearTimeout(timerId);
        externalSignal?.removeEventListener('abort', abortWait);
        reject(externalSignal?.reason || new DOMException('The request was aborted', 'AbortError'));
      };
      timerId = window.setTimeout(() => {
        externalSignal?.removeEventListener('abort', abortWait);
        resolve();
      }, delayMs);
      if (externalSignal?.aborted) abortWait();
      else externalSignal?.addEventListener('abort', abortWait, { once: true });
    });

    let job = enqueueData;
    let pollDelayMs = 5000;
    try {
      while (job.status !== 'ready') {
        if (job.status === 'failed' || job.status === 'cancelled') {
          throw new Error(job.errorMessage || 'product_export_job_failed');
        }
        if (Date.now() >= deadline) throw new Error('product_export_job_timeout');
        try {
          await waitForPoll(pollDelayMs);
          const statusResponse = await fetchJob(`/products/admin/export-jobs/${job.jobId}`);
          const statusData = await statusResponse.json() as { job: ExportJobResponse };
          job = statusData.job;
          pollDelayMs = 5000;
        } catch (error) {
          const requestError = error as Error & { status?: number; retryAfterMs?: number };
          if (requestError.status !== 429) throw error;
          const retryDelay = requestError.retryAfterMs || pollDelayMs;
          await waitForPoll(Math.min(Math.max(retryDelay, 5000), 30000));
          pollDelayMs = Math.min(pollDelayMs * 2, 30000);
        }
      }

      const downloadResponse = await fetchJob(
        job.downloadUrl || `/products/admin/export-jobs/${job.jobId}/download`,
      );
      const contentType = downloadResponse.headers.get('content-type') || '';
      if (!contentType.includes('application/zip')) {
        throw new Error('product_export_invalid_file');
      }

      const blob = await downloadResponse.blob();
      if (blob.size === 0) throw new Error('product_export_empty_file');
      return blob;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '';
      const shouldCancel = errorMessage === 'product_export_job_timeout'
        || externalSignal?.aborted
        || errorMessage === 'AbortError';
      if (shouldCancel && job.jobId) {
        await apiCall(`/products/admin/export-jobs/${job.jobId}/cancel`, {
          method: 'POST',
          skipCache: true,
          skipAuthRecovery: true,
        }).catch(() => undefined);
      }
      throw error;
    }
  },
};

export const productTranslationAPI = {
  importProductTranslations: async (payload: {
    records: Array<Record<string, unknown>>;
    idempotencyKey: string;
    replaceManualTranslations?: boolean;
    dryRun?: boolean;
  }) => apiCall('/translations/admin/products/import', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipCache: true,
  }),

  exportProductTranslations: async (productIds: string[], languages: string[], fields?: string[]) => {
    const params = new URLSearchParams({
      productIds: productIds.join(','),
      languages: languages.join(','),
    });
    if (fields?.length) params.set('fields', fields.join(','));
    return apiCall(`/translations/admin/products/export?${params.toString()}`);
  },
};


export const authAPI = {
  /**
   * Đăng nhập
   */
  login: async (email: string, password: string) => {
    return apiCall('/users/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      skipAuthRecovery: true,
    });
  },

  /**
   * Đăng ký
   * Note: Không gửi username - backend tự tạo từ email
   * Gửi name để lưu vào user profile
   */
  register: async (name: string, email: string, password: string) => {
    return apiCall('/users', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
      skipAuthRecovery: true,
      skipErrorToast: true,
    });
  },

  /**
   * Lấy thông tin user hiện tại
   */
  getMe: async () => {
    return apiCall('/users/profile');
  },

  /**
   * Đăng xuất - Xóa refresh token từ server
   * QUAN TRỌNG: Backend sẽ xóa refresh token từ httpOnly cookie
   * Điều này ngăn chặn việc sử dụng lại refresh token cũ
   */
  logout: async () => {
    try {
      return await apiCall('/users/logout', {
        method: 'POST',
        skipCache: true, // Luôn gửi request đăng xuất và không dùng cache.
        skipAuthRecovery: true,
      });
    } catch (error) {
      // Vẫn xóa trạng thái xác thực phía client nếu request đăng xuất thất bại.
      // Việc này ngăn client tiếp tục giữ trạng thái đã xác thực.
      throw error;
    }
  },

  /**
   * Refresh access token bằng refresh token
   * Refresh token được gửi tự động từ httpOnly cookie nhờ credentials: 'include'
   * Note: Hàm này được gọi tự động bởi executeRequest khi 401 xảy ra
   * Không cần gọi trực tiếp từ components (nó xử lý auto)
   */
  refreshToken: async () => requestAuthRefresh(),

  /**
   * Cập nhật thông tin user (name, email, phone, address, password)
   * @param userData - Object chứa các field cần update
   */
  updateProfile: async (userData: {
    name?: string;
    email?: string;
    phone?: string;
    address?: string;
    password?: string;
  }) => {
    return apiCall('/users/profile', {
      method: 'PUT',
      body: JSON.stringify(userData),
    });
  },

  /**
   * Đổi mật khẩu
   * @param newPassword - Mật khẩu mới
   */
  changePassword: async (newPassword: string) => {
    const response = await apiCall<{ accessToken?: string; token?: string }>('/users/profile', {
      method: 'PUT',
      body: JSON.stringify({ password: newPassword }),
      skipErrorToast: true,
    });
    const accessToken = response.accessToken || response.token;
    if (accessToken) setInMemoryAccessToken(accessToken);
    return response;
  },
};



export const categoryAPI = {
  /**
   * Lấy danh sách danh mục
   */
  getCategories: async (
    lang?: Locale,
    requestOptions?: Pick<FetchOptions, 'signal' | 'skipErrorToast' | 'timeout'>,
    withProducts = false,
  ) => {
    const endpoint = `/categories`;
    const localizedEndpoint = lang ? `${endpoint}?lang=${lang}` : buildLocalizedUrl(endpoint);
    const separator = localizedEndpoint.includes('?') ? '&' : '?';
    const finalEndpoint = withProducts
      ? `${localizedEndpoint}${separator}withProducts=true&pageSize=500`
      : localizedEndpoint;
    return await apiCall(finalEndpoint, requestOptions);
  },

  /**
   * Lấy chi tiết danh mục
   */
  getCategoryById: async (id: string, lang?: Locale) => {
    const endpoint = `/categories/${id}`;
    const finalEndpoint = lang ? `${endpoint}?lang=${lang}` : buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },

  createCategory: async (data: { name: string }) => {
    return apiCall('/categories', {
      method: 'POST',
      body: JSON.stringify(data),
      skipErrorToast: true,
    });
  },

};


export const brandAPI = {
  /**
   * Lấy danh sách thương hiệu
   */
  getBrands: async (
    lang?: Locale,
    requestOptions?: Pick<FetchOptions, 'signal' | 'skipErrorToast' | 'timeout'>,
  ) => {
    const endpoint = `/brands`;
    const finalEndpoint = lang ? `${endpoint}?lang=${lang}` : buildLocalizedUrl(endpoint);
    return await apiCall(finalEndpoint, requestOptions);
  },

  /**
   * Lấy chi tiết thương hiệu
   */
  getBrandById: async (id: string, lang?: Locale) => {
    const endpoint = `/brands/${id}`;
    const finalEndpoint = lang ? `${endpoint}?lang=${lang}` : buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },
};


export interface CouponData {
  code: string;
  description?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  currencyCode: string;
  maxUses?: number;
  minOrderAmount?: number;
  applicableProducts?: string[];
  applicableCategories?: string[];
  startDate: string;
  endDate: string;
  isActive?: boolean;
}

export interface BrandRecord {
  _id: string;
  name: string;
  logo?: string | null;
  logoAsset?: R2AssetReference | null;
  description?: string | null;
  key?: string | null;
}

export interface BannerRecord {
  _id: string;
  title: string;
  subtitle?: string;
  description?: string;
  ctaText?: string;
  targetUrl?: string;
  image: string;
  imagePublicId?: string | null;
  imageAsset?: R2AssetReference | null;
  slot: string;
  sortOrder?: number;
  isActive?: boolean;
  openInNewTab?: boolean;
  startDate?: string;
  endDate?: string;
  isDeleted?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CheckoutSummaryRequest {
  cartItems: Array<{ productId: string; quantity: number }>;
  couponCode?: string | null;
  shippingAddress?: {
    districtId?: number;
    wardCode?: string;
  };
  shippingProvider?: string;
  shippingService?: string;
  currencyCode: string;
}

export const couponAPI = {
  /**
   * Lấy danh sách coupon
   */
  getCoupons: async (pageNumber = 1, keyword = '', pageSize = 10, discountType?: 'percentage' | 'fixed', lang?: string, locale = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber.toString());
    params.append('pageSize', pageSize.toString());
    if (keyword) params.append('keyword', keyword);
    if (discountType) params.append('discountType', discountType);
    if (lang) params.append('lang', lang);
    if (locale) params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/coupons?${params.toString()}`);
  },

  /**
   * Lấy danh sách coupon đã xóa
   */
  getDeletedCoupons: async (pageNumber = 1, keyword = '', pageSize = 10, discountType?: 'percentage' | 'fixed', locale?: string) => {
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber.toString());
    params.append('pageSize', pageSize.toString());
    if (keyword) params.append('keyword', keyword);
    if (discountType) params.append('discountType', discountType);
    if (locale) params.append('lang', locale);
    return apiCall(`/coupons/deleted/list?${params.toString()}`);
  },

  /**
   * Lấy chi tiết coupon
   */
  getCouponById: async (id: string) => {
    return apiCall(buildLocalizedUrl(`/coupons/${id}`));
  },

  /**
   * Lấy coupon theo code
   */
  getCouponByCode: async (code: string) => {
    return apiCall(buildLocalizedUrl(`/coupons/code/${encodeURIComponent(code)}`));
  },

  /**
   * Tạo coupon mới
   */
  createCoupon: async (data: CouponData) => {
    return apiCall('/coupons', {
      method: 'POST',
      body: JSON.stringify(data),
      skipErrorToast: true,
    });
  },

  /**
   * Cập nhật coupon
   */
  updateCoupon: async (id: string, data: Partial<CouponData>) => {
    return apiCall(`/coupons/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      skipErrorToast: true,
    });
  },

  /**
   * Xóa coupon
   */
  deleteCoupon: async (id: string) => {
    return apiCall(`/coupons/${id}`, {
      method: 'DELETE',
      skipErrorToast: true,
    });
  },

  /**
   * Khôi phục coupon
   */
  restoreCoupon: async (id: string) => {
    return apiCall(`/coupons/${id}/restore`, {
      method: 'PUT',
      skipErrorToast: true,
    });
  },

  /**
   * Xóa vĩnh viễn coupon
   */
  hardDeleteCoupon: async (id: string) => {
    return apiCall(`/coupons/${id}/hard`, {
      method: 'DELETE',
      skipErrorToast: true,
    });
  },

  /**
   * Tính giảm giá
   */
  calculateDiscount: async (
    couponCode: string,
    orderAmount: number,
    orderCurrencyCode: string,
    products?: string[],
    locale?: string,
  ) => {
    const endpoint = '/coupons/calculate';
    const params = new URLSearchParams();
    if (locale) params.set('locale', locale);
    const localizedEndpoint = buildLocalizedUrl(endpoint);
    const separator = localizedEndpoint.includes('?') ? '&' : '?';
    const finalEndpoint = params.toString()
      ? `${localizedEndpoint}${separator}${params.toString()}`
      : localizedEndpoint;
    return apiCall(finalEndpoint, {
      method: 'POST',
      body: JSON.stringify({ couponCode, orderAmount, orderCurrencyCode, products }),
    });
  },
};


export const bannerAPI = {
  getBanners: async (slot?: string, activeOnly = true, pageNumber = 1, pageSize = 10, lang?: Locale, requestOptions?: Pick<FetchOptions, 'skipErrorToast'>) => {
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber.toString());
    params.append('pageSize', pageSize.toString());
    params.append('activeOnly', String(activeOnly));
    if (slot) params.append('slot', slot);
    const endpoint = `/banners?${params.toString()}`;
    const finalEndpoint = lang ? `${endpoint}&lang=${lang}` : buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint, requestOptions);
  },

  getBannerById: async (id: string, lang?: Locale) => {
    const endpoint = `/banners/${id}`;
    const finalEndpoint = lang ? `${endpoint}?lang=${lang}` : buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },

  getDeletedBanners: async (pageNumber = 1, pageSize = 10, slot?: string, lang?: Locale) => {
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber.toString());
    params.append('pageSize', pageSize.toString());
    if (slot) params.append('slot', slot);
    const endpoint = `/banners/deleted/list?${params.toString()}`;
    const finalEndpoint = lang ? `${endpoint}&lang=${lang}` : buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },

  createBanner: async (formData: FormData) => {
    const token = getAuthToken();
    const response = await fetch(`${API_URL()}/banners`, {
      method: 'POST',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || errorData.message || 'banner_creation_failed');
    }

    return response.json();
  },

  updateBanner: async (id: string, formData: FormData) => {
    const token = getAuthToken();
    const response = await fetch(`${API_URL()}/banners/${id}`, {
      method: 'PUT',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || errorData.message || 'banner_update_failed');
    }

    return response.json();
  },

  deleteBanner: async (id: string) => {
    return apiCall(`/banners/${id}`, { method: 'DELETE', skipErrorToast: true });
  },

  restoreBanner: async (id: string) => {
    return apiCall(`/banners/${id}/restore`, { method: 'PUT', skipErrorToast: true });
  },

  hardDeleteBanner: async (id: string) => {
    return apiCall(`/banners/${id}/hard`, { method: 'DELETE', skipErrorToast: true });
  },

  getBannerSlots: async (locale?: string) => {
    const params = new URLSearchParams();
    if (locale) params.append('lang', locale);
    return apiCall(`/banners/slots${params.toString() ? '?' + params.toString() : ''}`);
  },
};


export const reviewAPI = {
  getProductReviews: async (
    productId: string,
    lang?: Locale,
    requestOptions?: Pick<FetchOptions, 'signal' | 'skipErrorToast' | 'timeout'>,
  ) => {
    const endpoint = `/reviews/products/${productId}/reviews`;
    const currentLang = lang || getCurrentLang();
    return apiCall(`${endpoint}?lang=${currentLang}`, requestOptions);
  },
  createReview: async (
    productId: string,
    rating: number,
    comment: string,
    avatar?: { asset: Record<string, unknown> },
    requestOptions?: Pick<FetchOptions, 'signal'>,
  ) => {
    const endpoint = buildLocalizedUrl(`/reviews/products/${productId}/reviews`);
    return apiCall(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        rating,
        comment,
        ...(avatar && { avatarAsset: avatar.asset }),
      }),
      ...requestOptions,
    });
  },
};

export type AdminReviewKind = 'customer_review' | 'testimonial';
export type AdminReviewStatus = 'active' | 'inactive' | 'deleted';

export interface AdminReviewRecord {
  _id: string;
  kind: AdminReviewKind;
  name: string;
  rating: number;
  comment: string;
  avatar?: string | null;
  isActive: boolean;
  isDeleted: boolean;
  isSeeded?: boolean;
  user?: { _id: string; name?: string; email?: string } | null;
  product?: { _id: string; name?: string } | string | null;
  createdAt: string;
}

export const reviewAdminAPI = {
  getReviews: async (kind: AdminReviewKind, status: AdminReviewStatus, page = 1, pageSize = 10, keyword = '') => {
    const params = new URLSearchParams({ kind, status, page: String(page), pageSize: String(pageSize) });
    if (keyword.trim()) params.set('keyword', keyword.trim());
    return apiCall<{ reviews: AdminReviewRecord[]; total: number; pages: number; page: number }>(
      `/reviews/admin?${params.toString()}`,
      { skipCache: true },
    );
  },
  createTestimonial: async (data: { name: string; rating: number; comment: string; avatar?: string | null }) =>
    apiCall<{ review: AdminReviewRecord }>('/reviews/admin/testimonials', {
      method: 'POST',
      body: JSON.stringify(data),
      skipCache: true,
      skipErrorToast: true,
    }),
  updateReview: async (id: string, data: { name?: string; rating: number; comment: string; avatar?: string | null }) =>
    apiCall<{ review: AdminReviewRecord }>(`/reviews/admin/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      skipCache: true,
      skipErrorToast: true,
    }),
  setActive: async (id: string, isActive: boolean) =>
    apiCall<{ review: AdminReviewRecord }>(`/reviews/admin/${id}/active`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
      skipCache: true,
      skipErrorToast: true,
    }),
  deleteReview: async (id: string) =>
    apiCall<{ review: AdminReviewRecord }>(`/reviews/admin/${id}`, {
      method: 'DELETE',
      skipCache: true,
      skipErrorToast: true,
    }),
  restoreReview: async (id: string) =>
    apiCall<{ review: AdminReviewRecord }>(`/reviews/admin/${id}/restore`, {
      method: 'PUT',
      skipCache: true,
      skipErrorToast: true,
    }),
};


export const orderAPI = {
  getSummary: async (
    data: CheckoutSummaryRequest,
    lang: string,
    locale: string,
    requestOptions?: Pick<FetchOptions, 'skipErrorToast'>,
  ) => {
    const params = new URLSearchParams({ lang, locale, currencyCode: data.currencyCode });
    return apiCall<{ success: boolean; data: unknown }>(`/orders/summary?${params.toString()}`, {
      method: 'POST',
      body: JSON.stringify(data),
      ...requestOptions,
    });
  },


  /**
   * Lấy tất cả đơn hàng (chỉ dành cho quản trị viên)
   */
  getAllOrders: async (
    pageNumber?: number,
    lang?: Locale,
    locale?: string,
    currencyCode?: string,
    filters: { keyword?: string; status?: string; paymentMethod?: string } = {},
    requestOptions?: Pick<FetchOptions, 'skipErrorToast'>,
  ) => {
    const params = new URLSearchParams();
    if (pageNumber) params.append('pageNumber', pageNumber.toString());
    if (lang) params.append('lang', lang);
    if (locale) params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    if (filters.keyword?.trim()) params.append('keyword', filters.keyword.trim());
    if (filters.status && filters.status !== 'all') params.append('status', filters.status);
    if (filters.paymentMethod && filters.paymentMethod !== 'all') params.append('paymentMethod', filters.paymentMethod);
    const query = params.toString();
    return apiCall(`/orders${query ? `?${query}` : ''}`, requestOptions);
  },

  /**
   * Lấy danh sách đơn hàng đã xóa (chỉ dành cho quản trị viên)
   */
  getDeletedOrders: async (
    pageNumber?: number,
    lang?: Locale,
    locale?: string,
    currencyCode?: string,
    keyword?: string,
  ) => {
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber?.toString() || '1');
    if (lang) params.append('lang', lang);
    if (locale) params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    if (keyword?.trim()) params.append('keyword', keyword.trim());
    return apiCall(`/orders/deleted/list?${params.toString()}`);
  },

  /**
   * Lấy đơn hàng của user
   * @param lang - Ngôn ngữ để lấy thông tin sản phẩm
   */
  getMyOrders: async (lang?: Locale, locale?: string, currencyCode?: string) => {
    const params = new URLSearchParams();
    if (lang) params.append('lang', lang);
    if (locale) params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    const query = params.toString();
    return apiCall(`/orders/myorders${query ? `?${query}` : ''}`);
  },

  /**
   * Lấy chi tiết đơn hàng
   * @param id - ID đơn hàng
   * @param lang - Ngôn ngữ để lấy thông tin sản phẩm
   */
  getOrderById: async (id: string, lang: Locale, locale?: string, currencyCode?: string) => {
    const params = new URLSearchParams({ lang });
    if (locale) params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/orders/${id}?${params.toString()}`);
  },

  /**
   * Lấy chi tiết đơn hàng (alias for getOrderById)
   */
  getOrder: async (id: string, lang: Locale, locale?: string, currencyCode?: string) => {
    const params = new URLSearchParams({ lang });
    if (locale) params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/orders/${id}?${params.toString()}`);
  },

  updateOrder: async (id: string, data: {
    shippingAddress: { name: string; phone: string; address: string };
    cartItems?: Array<{ productId: string; quantity: number }>;
  }, locale?: string) => {
    const params = new URLSearchParams();
    if (locale) params.set('lang', locale);
    const query = params.toString();
    return apiCall(`/orders/${id}${query ? `?${query}` : ''}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      skipErrorToast: true,
    });
  },

  /**
   * Khôi phục đơn hàng đã xóa (chỉ dành cho quản trị viên)
   */
  deleteOrder: async (id: string) => {
    return apiCall(`/orders/${id}`, { method: 'DELETE', skipErrorToast: true });
  },

  restoreOrder: async (id: string) => {
    return apiCall(`/orders/${id}/restore`, { method: 'PUT', skipErrorToast: true });
  },

  hardDeleteOrder: async (id: string) => {
    return apiCall(`/orders/${id}/hard`, { method: 'DELETE', skipErrorToast: true });
  },

  /**
   * Cập nhật trạng thái đơn hàng (admin)
   * @param orderId - ID của đơn hàng
   * @param status - Object chứa trạng thái cần cập nhật (e.g., { isDelivered: true })
   */
  updateOrderStatus: async (orderId: string, status: { isDelivered?: boolean; isPaid?: boolean }) => {
    return apiCall(`/orders/${orderId}/status`, {
      method: 'PUT',
      body: JSON.stringify(status),
      skipErrorToast: true,
    });
  },

  /**
   * Xác nhận thanh toán với backend (bảo mật)
   * Gọi endpoint này thay vì tin URL params từ payment gateway
   * Backend sẽ verify: payment record tồn tại, amount khớp, status là success
   * @param orderId - ID của đơn hàng
   */
  confirmPayment: async (orderId: string) => {
    const endpoint = `/payments/confirm/${orderId}`;
    const finalEndpoint = buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },

  verifyVnpayReturn: async (params: Record<string, string | string[] | undefined>) => {
    const searchParams = new URLSearchParams();

    Object.entries(params).forEach(([key, value]) => {
      if (!key.startsWith('vnp_') || value === undefined) return;
      searchParams.set(key, Array.isArray(value) ? value[0] : value);
    });

    return apiCall(`/payments/webhook/vnpay?${searchParams.toString()}`, { skipCache: true });
  },
};



export interface CustomerData {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
}

export const customerAPI = {
  /**
   * Lấy danh sách khách hàng (chỉ dành cho quản trị viên)
   */
  getCustomers: async (pageNumber?: number, pageSize = 10, keyword?: string, locale?: string) => {
    const params = new URLSearchParams();
    params.append('pageSize', pageSize.toString());
    if (pageNumber) params.append('pageNumber', pageNumber.toString());
    if (keyword) params.append('keyword', keyword);
    if (locale) params.append('lang', locale);
    return apiCall(`/customers?${params.toString()}`);
  },

  /**
   * Lấy danh sách khách hàng đã xóa (chỉ dành cho quản trị viên)
   */
  getDeletedCustomers: async (pageNumber?: number, locale?: string, pageSize = 10, keyword?: string) => {
    const params = new URLSearchParams();
    params.append('pageSize', pageSize.toString());
    params.append('pageNumber', pageNumber?.toString() || '1');
    if (locale) params.append('lang', locale);
    if (keyword?.trim()) params.append('keyword', keyword.trim());
    return apiCall(`/customers/deleted/list?${params.toString()}`);
  },

  /**
   * Lấy chi tiết khách hàng
   */
  getCustomerById: async (id: string, currencyCode?: string) => {
    const params = new URLSearchParams();
    if (currencyCode) params.set('currencyCode', currencyCode);
    const query = params.toString();
    return apiCall(`/customers/${id}${query ? `?${query}` : ''}`);
  },

  /**
   * Tạo khách hàng mới (chỉ dành cho quản trị viên)
   */
  createCustomer: async (data: CustomerData) => {
    return apiCall('/customers', {
      method: 'POST',
      body: JSON.stringify(data),
      skipErrorToast: true,
    });
  },

  /**
   * Cập nhật khách hàng (chỉ dành cho quản trị viên)
   */
  updateCustomer: async (id: string, data: CustomerData) => {
    return apiCall(`/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
      skipErrorToast: true,
    });
  },

  /**
   * Xóa khách hàng (chỉ dành cho quản trị viên)
   */
  deleteCustomer: async (id: string) => {
    return apiCall(`/customers/${id}`, {
      method: 'DELETE',
      skipErrorToast: true,
    });
  },

  /**
   * Khôi phục khách hàng đã xóa (chỉ dành cho quản trị viên)
   */
  restoreCustomer: async (id: string) => {
    return apiCall(`/customers/${id}/restore`, { method: 'PUT', skipErrorToast: true });
  },

  /**
   * Xóa cứng khách hàng (chỉ dành cho quản trị viên)
   */
  hardDeleteCustomer: async (id: string) => {
    return apiCall(`/customers/${id}/hard`, { method: 'DELETE', skipErrorToast: true });
  },
};

/**
 * Sử dụng MongoDB aggregation pipeline để lấy dữ liệu nhanh
 */
export const analyticsAPI = {
  /**
   * Lấy KPI stats dashboard
   */
  getDashboardStats: async (currencyCode: string) => {
    const params = new URLSearchParams({ currencyCode });
    return apiCall(`/analytics/dashboard-stats?${params.toString()}`);
  },

  /**
   * Lấy doanh thu theo timeline
   * @param days - Số ngày quay lại (mặc định 90)
   * @param startDate - Ngày bắt đầu (Date object hoặc ISO string)
   * @param endDate - Ngày kết thúc (Date object hoặc ISO string)
   */
  getRevenueTimeline: async (
    period: string,
    days: number,
    currencyCode: string,
    startDate?: Date | string,
    endDate?: Date | string,
    lang = getCurrentLang(),
    locale: string = lang
  ) => {
    const params = new URLSearchParams();
    params.append('period', period);
    params.append('lang', lang);
    params.append('locale', locale);
    params.append('currencyCode', currencyCode);

    if (startDate && endDate) {
      // Sử dụng local date format (YYYY-MM-DD) để khớp với frontend
      // Điều này đảm bảo timezone consistency giữa UI selection và API call
      const formatLocalDate = (date: Date): string => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const start = startDate instanceof Date ? formatLocalDate(startDate) : startDate;
      const end = endDate instanceof Date ? formatLocalDate(endDate) : endDate;
      params.append('startDate', start);
      params.append('endDate', end);
    } else {
      params.append('days', days.toString());
    }
    return apiCall(`/analytics/revenue-timeline?${params.toString()}`);
  },

  /**
   * Lấy phân bố trạng thái đơn hàng
   * @param days - Số ngày quay lại (mặc định 30)
   * @param startDate - Ngày bắt đầu (Date object hoặc ISO string)
   * @param endDate - Ngày kết thúc (Date object hoặc ISO string)
   */
  getOrderStatus: async (days = 30, startDate?: Date | string, endDate?: Date | string, lang = getCurrentLang()) => {
    const params = new URLSearchParams();
    params.append('lang', lang);

    if (startDate && endDate) {
      // Sử dụng local date format (YYYY-MM-DD) để khớp với frontend
      // Điều này đảm bảo timezone consistency giữa UI selection và API call
      const formatLocalDate = (date: Date): string => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const start = startDate instanceof Date ? formatLocalDate(startDate) : startDate;
      const end = endDate instanceof Date ? formatLocalDate(endDate) : endDate;
      params.append('startDate', start);
      params.append('endDate', end);
    } else {
      params.append('days', days.toString());
    }
    return apiCall(`/analytics/order-status?${params.toString()}`);
  },

  /**
   * Lấy sản phẩm bán chạy nhất
   * @param limit - Số sản phẩm (mặc định 5)
   * @param days - Số ngày quay lại (mặc định 30)
   * @param startDate - Ngày bắt đầu (Date object hoặc ISO string)
   * @param endDate - Ngày kết thúc (Date object hoặc ISO string)
   * @param lang - Ngôn ngữ (mặc định: hiện tại)
   */
  getTopProducts: async (limit = 5, days = 30, startDate?: Date | string, endDate?: Date | string, lang = getCurrentLang(), locale: string = lang) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('lang', lang);
    params.append('locale', locale);

    if (startDate && endDate) {
      // Sử dụng local date format (YYYY-MM-DD) để khớp với frontend
      // Điều này đảm bảo timezone consistency giữa UI selection và API call
      const formatLocalDate = (date: Date): string => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const start = startDate instanceof Date ? formatLocalDate(startDate) : startDate;
      const end = endDate instanceof Date ? formatLocalDate(endDate) : endDate;
      params.append('startDate', start);
      params.append('endDate', end);
    } else {
      params.append('days', days.toString());
    }
    return apiCall(`/analytics/top-products?${params.toString()}`);
  },

  /**
   * Lấy tất cả dữ liệu dashboard một lần
   * Kết hợp: stats + recent orders + top products + order status
   * @param days - Số ngày quay lại (mặc định 30)
   * @param lang - Ngôn ngữ (mặc định: hiện tại)
   */
  getDashboardData: async (days = 30, lang = getCurrentLang(), currencyCode: string, locale: string = lang) => {
    const params = new URLSearchParams({
      days: days.toString(),
      lang,
      locale,
      currencyCode,
    });
    return apiCall(`/analytics/dashboard-data?${params.toString()}`);
  },

  /**
   * Lấy sản phẩm bán chậm (low-performing products)
   * Dựa trên: số lượng order ít & tồn kho cao
   * @param limit - Số sản phẩm (mặc định 10)
   * @param days - Số ngày quay lại (mặc định 30)
   * @param lang - Ngôn ngữ (mặc định: hiện tại)
   */
  getSlowSellingProducts: async (limit = 10, days = 30, lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('days', days.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/slow-selling-products?${params.toString()}`);
  },

  /**
   * Lấy đơn hàng chưa thanh toán (unpaid orders)
   * @param limit - Số đơn (mặc định 20)
   * @param days - Số ngày quay lại (mặc định 30)
   * @param lang - Ngôn ngữ (mặc định: hiện tại) để dịch product names
   */
  getUnpaidOrders: async (limit = 20, days = 30, lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('days', days.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/unpaid-orders?${params.toString()}`);
  },

  /**
   * Lấy khách hàng không hoạt động (inactive customers)
   * Dựa trên: không có order hoặc order cũ
   * @param limit - Số khách (mặc định 10)
   * @param days - Số ngày để xem xét inactive (mặc định 90)
   * @param lang - Ngôn ngữ (mặc định: hiện tại)
   */
  getInactiveCustomers: async (limit = 10, days = 90, lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('days', days.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/inactive-customers?${params.toString()}`);
  },

  /**
   * Lấy sản phẩm tồn kho thấp (low inventory products) với phân trang
   * @param limit - Số sản phẩm mỗi trang (mặc định: 10)
   * @param page - Trang hiện tại (mặc định: 1)
   * @param sort - Sắp xếp: countInStock, price, -countInStock, -price
   * @param threshold - Tồn kho <= threshold là thấp (mặc định: 10)
   */
  getLowInventoryProducts: async (limit = 10, page = 1, sort = 'countInStock', threshold = 10, lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('page', page.toString());
    params.append('sort', sort);
    params.append('threshold', threshold.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/low-inventory?${params.toString()}`);
  },

  /**
   * Lấy sản phẩm có rating kém (low rating products) với phân trang
   * @param limit - Số sản phẩm mỗi trang (mặc định: 10)
   * @param page - Trang hiện tại (mặc định: 1)
   * @param sort - Sắp xếp: rating, numReviews, -rating, -numReviews
   * @param ratingThreshold - Rating <= threshold (mặc định: 3.0)
   * @param minReviews - Sản phẩm phải có ít nhất bao nhiêu reviews (mặc định: 1)
   */
  getLowRatingProducts: async (limit = 10, page = 1, sort = 'rating', ratingThreshold = 3.0, minReviews = 1, lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('page', page.toString());
    params.append('sort', sort);
    params.append('ratingThreshold', ratingThreshold.toString());
    params.append('minReviews', minReviews.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/low-rating?${params.toString()}`);
  },

  /**
   * Lấy top customers theo tổng chi tiêu (top customers by total spent) với phân trang
   * @param limit - Số khách mỗi trang (mặc định: 10)
   * @param page - Trang hiện tại (mặc định: 1)
   * @param sort - Sắp xếp: totalSpent, totalOrders, -totalSpent, -totalOrders
   * @param days - Chỉ tính đơn hàng trong N ngày gần đây (mặc định: 0 = tất cả)
   */
  getTopCustomers: async (
    limit = 10,
    page = 1,
    sort = '-totalSpent',
    days = 0,
    lang = getCurrentLang(),
    currencyCode?: string,
    locale: string = lang
  ) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('page', page.toString());
    params.append('sort', sort);
    params.append('days', days.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/top-customers?${params.toString()}`, { skipRetry: true });
  },

  /**
   * Lấy đơn hàng đã thanh toán (paid orders) với phân trang
   * @param limit - Số đơn mỗi trang (mặc định: 20)
   * @param page - Trang hiện tại (mặc định: 1)
   * @param sort - Sắp xếp: createdAt, totalPrice, -createdAt, -totalPrice
   * @param days - Chỉ lấy đơn hàng từ N ngày gần đây (mặc định: 30)
   */
  getPaidOrders: async (limit = 20, page = 1, sort = '-createdAt', days = 30, lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('page', page.toString());
    params.append('sort', sort);
    params.append('days', days.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/paid-orders?${params.toString()}`);
  },

  /**
   * Lấy mã giảm giá chưa được sử dụng hoặc ít sử dụng (unused/underutilized coupons) với phân trang
   * @param limit - Số mã mỗi trang (mặc định: 10)
   * @param page - Trang hiện tại (mặc định: 1)
   * @param sort - Sắp xếp: currentUses, maxUses, discountValue, -currentUses
   * @param maxUsageRatio - Tỷ lệ sử dụng tối đa (mặc định: 0.5 = 50%)
   * @param lang - Ngôn ngữ (mặc định: hiện tại)
   */
  getUnusedCoupons: async (limit = 10, page = 1, sort = 'currentUses', maxUsageRatio = 0.5, lang = getCurrentLang(), locale: string = lang, currencyCode?: string) => {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('page', page.toString());
    params.append('sort', sort);
    params.append('maxUsageRatio', maxUsageRatio.toString());
    params.append('lang', lang);
    params.append('locale', locale);
    if (currencyCode) params.append('currencyCode', currencyCode);
    return apiCall(`/analytics/unused-coupons?${params.toString()}`);
  },
};



/**
 * Quản lý vận chuyển, provider, location data từ GHN
 */
export const shippingAPI = {
  /**
   * Lấy danh sách nhà vận chuyển đang hoạt động
   */
  getProviders: async () => {
    const endpoint = '/shipping/providers';
    const finalEndpoint = buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },

  /**
   * Tính phí vận chuyển từ tất cả carriers
   * @param to - Thông tin địa chỉ nhận {districtId, wardCode} - wardCode bắt buộc!
   * @param cartItems - Sản phẩm và số lượng để backend tính trọng lượng
   * @param value - Giá trị hàng (VND, optional)
   */
  calculateShipping: async (
    to: { districtId: number; wardCode: string },
    cartItems: Array<{ productId: string; quantity: number }>,
    value?: number,
    locale?: string,
    currencyCode?: string,
  ) => {
    const endpoint = '/shipping/calculate';
    const localizedEndpoint = buildLocalizedUrl(endpoint);
    const params = new URLSearchParams();
    if (locale) params.set('locale', locale);
    if (currencyCode) params.set('currencyCode', currencyCode);
    const separator = localizedEndpoint.includes('?') ? '&' : '?';
    const finalEndpoint = params.toString()
      ? `${localizedEndpoint}${separator}${params.toString()}`
      : localizedEndpoint;
    return apiCall(finalEndpoint, {
      method: 'POST',
      body: JSON.stringify({ to, cartItems, value }),
    });
  },

  /**
   * Lấy danh sách tỉnh/thành từ Location model (GHN)
   */
  getProvinces: async () => {
    const endpoint = '/shipping/locations/provinces';
    const finalEndpoint = buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },

  /**
   * Lấy danh sách quận/huyện của một tỉnh từ Location model (GHN)
   * @param provinceId - ID tỉnh từ GHN
   */
  getDistricts: async (provinceId: number) => {
    const endpoint = `/shipping/locations/districts?provinceId=${provinceId}`;
    const finalEndpoint = buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },

  /**
   * Lấy danh sách phường/xã của một quận từ Location model (GHN)
   * @param districtId - ID quận từ GHN
   */
  getWards: async (districtId: number) => {
    const endpoint = `/shipping/locations/wards?districtId=${districtId}`;
    const finalEndpoint = buildLocalizedUrl(endpoint);
    return apiCall(finalEndpoint);
  },
};

/**
 * Quản lý tạo vận đơn, in nhãn, tracking
 */
export const shipmentAPI = {
  /**
   * Tạo vận đơn mới cho đơn hàng
   * @param orderId - ID đơn hàng
   * @param shippingProvider - Nhà vận chuyển (ghn, ghtk, viettel)
   * @param shippingService - Dịch vụ vận chuyển (standard, express, fast, etc)
   * @param to_name - Tên người nhận
   * @param to_phone - Số điện thoại người nhận
   * @param to_ward_code - Mã phường/xã (optional, lấy từ order nếu không cung cấp)
   */
  createShipment: async (
    orderId: string,
    shippingProvider: string,
    shippingService: string,
    to_name?: string,
    to_phone?: string,
    to_ward_code?: string
  ) => {
    return apiCall('/shipments', {
      method: 'POST',
      body: JSON.stringify({
        orderId,
        shippingProvider,
        shippingService,
        to_name,
        to_phone,
        to_ward_code,
      }),
    });
  },

  /**
   * Lấy thông tin vận đơn
   * @param orderId - ID đơn hàng
   */
  getShipmentInfo: async (orderId: string) => {
    return apiCall(`/shipments/${orderId}`);
  },

  /**
   * Lấy link in nhãn vận đơn
   * @param orderId - ID đơn hàng
   */
  getPrintLabel: async (orderId: string) => {
    return apiCall(`/shipments/${orderId}/print-label`);
  },

  /**
   * Hủy vận đơn
   * @param orderId - ID đơn hàng
   */
  cancelShipment: async (orderId: string) => {
    return apiCall(`/shipments/${orderId}`, {
      method: 'DELETE',
    });
  },
};


export const locationAPI = {
  /**
   * Lấy danh sách tất cả tỉnh/thành phố Việt Nam
   */
  getProvinces: async () => {
    return await apiCall('/locations/provinces');
  },

  /**
   * Lấy danh sách quận/huyện theo mã tỉnh
   */
  getDistrictsByProvince: async (provinceCode: string) => {
    return await apiCall(`/locations/districts/${provinceCode}`);
  },

  /**
   * Lấy danh sách phường/xã theo mã quận
   */
  getWardsByDistrict: async (districtCode: string) => {
    return await apiCall(`/locations/wards/${districtCode}`);
  },

  /**
   * Tìm kiếm tỉnh theo từ khóa
   */
  searchProvinces: async (query: string) => {
    return await apiCall(`/locations/search/provinces?q=${encodeURIComponent(query)}`);
  },
};

export interface ProviderConfigField {
  key: string;
  label: string;
  type: 'text' | 'secret' | 'url' | 'select';
  required?: boolean;
  options?: string[];
  defaultValue?: string;
  placeholder?: string;
  helpText?: string;
}

export interface ProviderSetupGuide {
  label: string;
  url: string;
  note: string;
}

export interface ProviderRuntimeField {
  key: string;
  label: string;
  type: 'text' | 'secret' | 'url' | 'boolean' | 'select';
  options?: string[];
  defaultValue?: string;
  configured: boolean;
  value: string | null;
  source: 'environment' | 'database' | 'runtime-default' | 'unset';
}

export interface ProviderRuntimeEntry {
  providerCode: string;
  managed: boolean;
  status: 'configured' | 'incomplete' | 'not-configured' | 'not-managed';
  fields: ProviderRuntimeField[];
  configurationVersion?: number;
  storeAvailable?: boolean;
}

export const providerConfigurationAPI = {
  getRuntimeProviders: () => apiCall<{ success: boolean; data: ProviderRuntimeEntry[] }>('/settings/provider-configs/runtime', { skipCache: true, skipErrorToast: true }),
  getRuntimeProvider: (providerCode: string) => apiCall<{ success: boolean; data: ProviderRuntimeEntry }>(`/settings/provider-configs/runtime/${encodeURIComponent(providerCode)}`, { skipCache: true, skipErrorToast: true }),
  revealRuntimeSecret: (providerCode: string, key: string, password: string) => apiCall<{ success: boolean; data: { key: string; value: string } }>(`/settings/provider-configs/runtime/${encodeURIComponent(providerCode)}/reveal/${encodeURIComponent(key)}`, {
    method: 'POST',
    body: JSON.stringify({ password }),
    skipCache: true,
    skipErrorToast: true,
  }),
  saveVnpayRuntime: (values: Record<string, string | boolean> & { password: string }) => apiCall<{ success: boolean; data: { configurationVersion: number } }>('/settings/provider-configs/runtime/vnpay', {
    method: 'PUT',
    body: JSON.stringify(values),
    skipCache: true,
    skipErrorToast: true,
  }),
  saveCloudflareAiRuntime: (values: Record<string, string> & { password: string }) => apiCall<{ success: boolean; data: { configurationVersion: number } }>('/settings/provider-configs/runtime/cloudflare_ai', {
    method: 'PUT',
    body: JSON.stringify(values),
    skipCache: true,
    skipErrorToast: true,
  }),
  saveRuntimeProvider: (providerCode: string, values: Record<string, string | boolean> & { password: string }) => apiCall<{ success: boolean; data: { configurationVersion: number } }>(`/settings/provider-configs/runtime/${encodeURIComponent(providerCode)}`, {
    method: 'PUT',
    body: JSON.stringify(values),
    skipCache: true,
    skipErrorToast: true,
  }),
  getSchema: (providerCode: string) => apiCall<{ success: boolean; data: { fields: ProviderConfigField[]; setupGuide: ProviderSetupGuide | null; storeAvailable: boolean } }>(`/settings/provider-configs/schema/${encodeURIComponent(providerCode)}`, { skipCache: true, skipErrorToast: true }),
  get: (providerId: string) => apiCall<{ success: boolean; data: { fields: ProviderConfigField[]; setupGuide: ProviderSetupGuide | null; values: Record<string, string>; configuredSecrets: string[]; version: number; storeAvailable: boolean } }>(`/settings/provider-configs/${providerId}`, { skipCache: true }),
  save: (providerId: string, values: Record<string, string>) => apiCall<{ success: boolean; data: { version: number } }>(`/settings/provider-configs/${providerId}`, {
    method: 'PUT',
    body: JSON.stringify(values),
    skipErrorToast: true,
  }),
  remove: (providerId: string, password: string) => apiCall<{ success: boolean; data: { version: number } }>(`/settings/provider-configs/${providerId}`, {
    method: 'DELETE',
    body: JSON.stringify({ password }),
    skipErrorToast: true,
  }),
  reveal: (providerId: string, key: string, password: string) => apiCall<{ success: boolean; data: { key: string; value: string } }>(`/settings/provider-configs/${providerId}/reveal/${encodeURIComponent(key)}`, {
    method: 'POST',
    body: JSON.stringify({ password }),
    skipCache: true,
    skipErrorToast: true,
  }),
};
