/**
 * Xử lý lỗi giới hạn tốc độ khi dịch sản phẩm.
 * Ghi nhận lỗi, tính thời gian chờ retry và hỗ trợ quản trị viên sửa bản dịch thủ công.
 */

const LiveTranslationCache = require('../models/LiveTranslationCache');
const translationValidator = require('../utils/translationValidator');
const { CLI_SYMBOLS } = require('../utils/cliSymbols');

const PRODUCT_ENTITY_TYPES = new Set([
  'product_name',
  'product_description',
  'product_brand',
  'product_spec',
  'product_technical_description',
  'product_description_image_alt',
  'product_promotion',
]);

const getManualOverrideValidation = async (record, translatedText) => {
  if (!PRODUCT_ENTITY_TYPES.has(record.entityType)) {
    return { qualityStatus: 'approved', qualityScore: record.qualityScore, validationErrors: [] };
  }
  return translationValidator.validateTranslation(
    record.originalText,
    translatedText,
    record.targetLang,
    record.entityType,
  );
};

class RateLimitHandler {
  /**
   * Xử lý lỗi 429 (Rate Limit) từ Cloudflare AI
   * Lưu lỗi vào cơ sở dữ liệu để không làm dừng toàn bộ tiến trình.
   * 
   * @param {string} originalText Nội dung nguồn cần dịch.
   * @param {string} targetLang Mã ngôn ngữ đích.
   * @param {string} entityId ID sản phẩm hoặc danh mục.
   * @param {string} entityType Loại thực thể được dịch.
   * @param {string} errorMessage Chi tiết lỗi từ API.
   * @param {string} [status='failed_error'] Trạng thái lỗi cần ghi nhận.
   * @param {string|null} [sourceLang=null] Mã ngôn ngữ nguồn.
   * @param {string|null} [fieldKey=null] Khóa trường được dịch.
   * @returns {Promise<Object>} Bản ghi lỗi đã lưu.
   */
  static async recordTranslationError(
    originalText,
    targetLang,
    entityId,
    entityType,
    errorMessage,
    status = 'failed_error',
    sourceLang = null,
    fieldKey = null,
  ) {
    try {
      const crypto = require('crypto');
      const hashKey = crypto
        .createHash('md5')
        .update(JSON.stringify([entityId, entityType, fieldKey || '', originalText, sourceLang, targetLang]))
        .digest('hex');

      const cacheEntry = await LiveTranslationCache.findOneAndUpdate(
        { hashKey },
        {
          $set: {
            originalText,
            sourceLang,
            targetLang,
            translatedText: originalText,
            entityId,
            entityType,
            fieldKey,
            status,
            qualityStatus: 'pending',
            qualityScore: null,
            validationErrors: ['translation_failed'],
            lastErrorMessage: errorMessage,
            lastRetryAt: new Date(),
          },
          $setOnInsert: {
            retryCount: 1,
          },
        },
        { upsert: true, returnDocument: 'after' }
      );

      console.log(
        `[RateLimitHandler] ${CLI_SYMBOLS.pin} Ghi nhận ${status}: ${entityType} (${entityId})`
      );

      return cacheEntry;
    } catch (err) {
      console.error(`[RateLimitHandler] Lỗi ghi nhận translation error: ${err.message}`);
      throw err;
    }
  }

  static async recordRateLimitError(
    originalText,
    targetLang,
    entityId,
    entityType,
    errorMessage,
    sourceLang = null,
    fieldKey = null,
  ) {
    return this.recordTranslationError(
      originalText,
      targetLang,
      entityId,
      entityType,
      errorMessage,
      'failed_rate_limit',
      sourceLang,
      fieldKey,
    );
  }

  /**
   * Tính thời gian chờ tăng dần giữa các lần retry để hạn chế gọi API liên tục.
   * 
   * @param {number} retryCount Số lần retry đã thực hiện.
   * @returns {number} Thời gian chờ (ms)
   */
  static getBackoffDelay(retryCount) {
    const baseDelay = Math.pow(2, retryCount) * 1000;
    const jitter = Math.random() * 0.1 * baseDelay;
    return Math.min(baseDelay + jitter, 60000);
  }

  /**
   * Lấy danh sách bản dịch lỗi để quản trị viên retry.
   * 
   * @param {string} targetLang Mã ngôn ngữ đích.
   * @param {string} [entityType] Lọc theo loại thực thể nếu được cung cấp.
   * @param {number} limit Số bản ghi tối đa cần trả về.
   * @returns {Promise<Array>} Danh sách bản dịch lỗi.
   */
  static async getFailedTranslations(targetLang, entityType = null, limit = 100) {
    try {
      const query = {
        status: { $in: ['failed_rate_limit', 'failed_error', 'pending_retry'] },
        targetLang,
      };

      if (entityType) {
        query.entityType = entityType;
      }

      const failed = await LiveTranslationCache.find(query)
        .limit(limit)
        .sort({ lastRetryAt: -1 })
        .lean();

      return failed;
    } catch (err) {
      console.error(`[RateLimitHandler] Lỗi fetch failed translations: ${err.message}`);
      throw err;
    }
  }

  /**
   * Lấy thống kê lỗi theo từng trạng thái để hiển thị trên dashboard quản trị.
   * 
   * @param {string} targetLang Mã ngôn ngữ đích.
   * @returns {Promise<Object>} Thống kê lỗi theo trạng thái.
   */
  static async getErrorStatistics(targetLang) {
    try {
      const stats = await LiveTranslationCache.aggregate([
        {
          $match: {
            targetLang,
            provider: 'cloudflare',
            status: { $ne: 'success' }
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            entityTypes: { $addToSet: '$entityType' }
          }
        },
        {
          $sort: { count: -1 }
        }
      ]);

      const formatted = {
        failed_rate_limit: 0,
        failed_error: 0,
        pending_retry: 0,
        total_failed: 0,
        by_entity_type: {}
      };

      for (const stat of stats) {
        formatted[stat._id] = stat.count;
        formatted.total_failed += stat.count;
      }

      return formatted;
    } catch (err) {
      console.error(`[RateLimitHandler] Lỗi fetch error stats: ${err.message}`);
      throw err;
    }
  }

  /**
   * Đặt lại trạng thái các bản dịch lỗi để tiến trình nền tiếp tục xử lý.
   * 
   * @param {string} targetLang Mã ngôn ngữ đích.
   * @param {string} [entityType] Lọc theo loại thực thể nếu được cung cấp.
   * @returns {Promise<Object>} Kết quả cập nhật.
   */
  static async resetFailedForRetry(targetLang, entityType = null) {
    try {
      const query = {
        status: { $in: ['failed_rate_limit', 'failed_error'] },
        targetLang,
      };

      if (entityType) {
        query.entityType = entityType;
      }

      const result = await LiveTranslationCache.updateMany(
        query,
        {
          $set: {
            status: 'pending_retry',
            retryCount: 0,
            lastRetryAt: new Date(),
          }
        }
      );

      console.log(
        `[RateLimitHandler] ${CLI_SYMBOLS.progress} Reset ${result.modifiedCount} translations để retry`
      );

      return result;
    } catch (err) {
      console.error(`[RateLimitHandler] Lỗi reset for retry: ${err.message}`);
      throw err;
    }
  }

  /**
   * Cập nhật bản dịch do quản trị viên chỉnh sửa thủ công.
   * 
   * @param {string} hashKey Khóa của bản ghi bản dịch.
   * @param {string} translatedText Nội dung bản dịch mới.
   * @returns {Promise<Object>} Bản ghi đã cập nhật.
   */
  static async manualOverride(hashKey, translatedText) {
    try {
      const record = await LiveTranslationCache.findOne({ hashKey }).lean();
      if (!record) throw new Error(`Translation with hashKey ${hashKey} not found`);
      const validation = await getManualOverrideValidation(record, translatedText);
      const updated = await LiveTranslationCache.findOneAndUpdate(
        { hashKey },
        {
          $set: {
            translatedText,
            status: 'success',
            qualityStatus: validation.qualityStatus,
            qualityScore: validation.qualityScore,
            validationErrors: validation.validationErrors,
            lastRetryAt: new Date(),
            retryCount: 0,
          }
        },
        { returnDocument: 'after' }
      );

      if (!updated) {
        throw new Error(`Translation with hashKey ${hashKey} not found`);
      }

      console.log(
        `[RateLimitHandler] ${CLI_SYMBOLS.pencil} Admin sửa tay: ${hashKey}`
      );

      return updated;
    } catch (err) {
      console.error(`[RateLimitHandler] Lỗi manual override: ${err.message}`);
      throw err;
    }
  }

  /**
   * Cập nhật hàng loạt các bản dịch được quản trị viên chỉnh sửa.
   * 
   * @param {Array<{hashKey: string, translatedText: string}>} updates Các bản dịch cần cập nhật.
   * @returns {Promise<Object>} Kết quả cập nhật hàng loạt.
   */
  static async batchManualOverride(updates) {
    try {
      const records = await LiveTranslationCache.find({
        hashKey: { $in: updates.map(({ hashKey }) => hashKey) },
      }).lean();
      const recordsByHashKey = new Map(records.map((record) => [record.hashKey, record]));
      const operations = await Promise.all(updates.map(async ({ hashKey, translatedText }) => {
        const record = recordsByHashKey.get(hashKey);
        const validation = record
          ? await getManualOverrideValidation(record, translatedText)
          : { qualityStatus: 'approved', qualityScore: null, validationErrors: [] };
        return {
          updateOne: {
            filter: { hashKey },
            update: {
              $set: {
                translatedText,
                status: 'success',
                qualityStatus: validation.qualityStatus,
                qualityScore: validation.qualityScore,
                validationErrors: validation.validationErrors,
                lastRetryAt: new Date(),
                retryCount: 0,
              }
            }
          }
        };
      }));

      const result = await LiveTranslationCache.bulkWrite(operations);

      console.log(
        `[RateLimitHandler] ${CLI_SYMBOLS.edit} Batch sửa tay: ${result.modifiedCount} entries`
      );

      return result;
    } catch (err) {
      console.error(`[RateLimitHandler] Lỗi batch manual override: ${err.message}`);
      throw err;
    }
  }

  /**
   * Kiểm tra có nên dừng retry hay không (max 3 lần)
   * 
   * @param {number} retryCount - Số lần retry hiện tại
   * @returns {boolean} True nếu cần dừng retry, ngược lại là false.
   */
  static shouldGiveUp(retryCount) {
    const MAX_RETRIES = 3;
    return retryCount >= MAX_RETRIES;
  }
}

module.exports = RateLimitHandler;
