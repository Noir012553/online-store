/**
 * Tiện ích Mongoose giới hạn thời gian chờ thao tác cơ sở dữ liệu.
 */

/**
 * Giới hạn thời gian chờ của thao tác cơ sở dữ liệu.
 * Nếu hết thời gian, Promise bị từ chối.
 * @param {Promise} operation - Promise của thao tác cơ sở dữ liệu
 * @param {number} timeoutMs - Thời gian chờ tính bằng mili giây (mặc định: 30000)
 * @returns {Promise} Kết quả thao tác hoặc lỗi quá thời gian
 */
const configuredTimeout = Number(process.env.DB_OPERATION_TIMEOUT);
const DEFAULT_TIMEOUT = Number.isFinite(configuredTimeout) && configuredTimeout > 0
  ? configuredTimeout
  : 30000;

const withTimeout = (operation, timeoutMs = DEFAULT_TIMEOUT) => {
  const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs
    : DEFAULT_TIMEOUT;
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`Database operation timed out after ${effectiveTimeout}ms`));
    }, effectiveTimeout);
  });

  const operationMaxTime = Number(operation?.options?.maxTimeMS);
  const databaseOperation = typeof operation?.maxTimeMS === 'function'
    ? operation.maxTimeMS(Number.isFinite(operationMaxTime)
      ? Math.min(operationMaxTime, effectiveTimeout)
      : effectiveTimeout)
    : operation;

  return Promise.race([databaseOperation, timeout]).finally(() => {
    clearTimeout(timeoutId);
  });
};

module.exports = {
  withTimeout,
  DEFAULT_TIMEOUT,
};
