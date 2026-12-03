/**
 * Tiện ích Mongoose giới hạn thời gian chờ thao tác cơ sở dữ liệu.
 */

const configuredTimeout = Number(process.env.DB_OPERATION_TIMEOUT);
const DEFAULT_TIMEOUT = Number.isFinite(configuredTimeout) && configuredTimeout > 0
  ? configuredTimeout
  : 30000;

/**
 * Giới hạn thời gian chờ của thao tác cơ sở dữ liệu.
 * DEFAULT_TIMEOUT lấy từ DB_OPERATION_TIMEOUT, mặc định 30000 ms.
 * Khi timeoutMs không hợp lệ, hàm dùng DEFAULT_TIMEOUT.
 * @param {Promise} operation - Promise của thao tác cơ sở dữ liệu
 * @param {number} [timeoutMs=DEFAULT_TIMEOUT] - Thời gian chờ tính bằng mili giây
 * @returns {Promise} Kết quả thao tác hoặc lỗi quá thời gian
 */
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
