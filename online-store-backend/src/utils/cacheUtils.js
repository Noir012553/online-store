/**
 * Cache trong bộ nhớ để giảm truy vấn lặp khi đọc dữ liệu thống kê.
 */

const cache = new Map();

/** Thời gian lưu cache theo endpoint, tính bằng mili giây. */
const CACHE_CONFIG = {
  dashboardStats: { ttl: 5 * 60 * 1000 }, // 5 phút
  revenueTimeline: { ttl: 10 * 60 * 1000 }, // 10 phút
  orderStatus: { ttl: 10 * 60 * 1000 }, // 10 phút
  topProducts: { ttl: 15 * 60 * 1000 }, // 15 phút
  dashboardData: { ttl: 5 * 60 * 1000 }, // 5 phút
};

function generateCacheKey(endpoint, params = {}) {
  const paramStr = Object.entries(params)
    .sort()
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return `${endpoint}${paramStr ? ':' + paramStr : ''}`;
}

function getCache(endpoint, params = {}) {
  const key = generateCacheKey(endpoint, params);
  const cached = cache.get(key);

  if (!cached) {
    return null;
  }

  if (Date.now() > cached.expireAt) {
    cache.delete(key);
    return null;
  }

  return cached.data;
}

function setCache(endpoint, data, params = {}) {
  const key = generateCacheKey(endpoint, params);
  const config = CACHE_CONFIG[endpoint] || { ttl: 5 * 60 * 1000 };

  cache.set(key, {
    data,
    expireAt: Date.now() + config.ttl,
  });
}

function clearCache(endpoint = null) {
  if (endpoint === null) {
    cache.clear();
  } else {
    // Xóa theo tiền tố nên endpoint trùng tiền tố cũng có thể bị xóa cùng.
    const keysToDelete = Array.from(cache.keys()).filter((key) =>
      key.startsWith(endpoint)
    );
    keysToDelete.forEach((key) => cache.delete(key));
  }
}

/** Áp dụng cache cho kết quả của hàm bất đồng bộ. */
async function withCache(endpoint, params, asyncFn) {
  const cached = getCache(endpoint, params);
  if (cached !== null) {
    return cached;
  }

  const result = await asyncFn();

  setCache(endpoint, result, params);

  return result;
}

module.exports = {
  getCache,
  setCache,
  clearCache,
  withCache,
  generateCacheKey,
};
