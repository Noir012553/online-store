/**
 * Điều phối dịch theo lô, cache, thử lại, timeout và quản lý bộ nhớ.
 * Ngôn ngữ nguồn mặc định theo cấu hình ứng dụng và có thể thay đổi theo từng yêu cầu.
 */

const cloudflareAiService = require('./cloudflareAiService');
const LiveTranslationCache = require('../models/LiveTranslationCache');
const CategoryCatalogTranslationCache = require('../models/CategoryCatalogTranslationCache');
const Product = require('../models/Product');
const Category = require('../models/Category');
const TranslationQualityLog = require('../models/TranslationQualityLog');
const translationValidator = require('../utils/translationValidator');
const { getDefaultLanguage } = require('../config/languageInventory');
const translationSeederConfig = require('../config/translationSeeder');
const crypto = require('crypto');
const { CLI_SYMBOLS } = require('../utils/cliSymbols');

class TranslationSeederHelper {
  constructor(config = {}) {
    this.config = { ...translationSeederConfig, ...config };
  }

  /**
   * Tạo mã băm MD5 làm khóa cache.
   */
  generateHashKey(text, targetLang, sourceLang = getDefaultLanguage().code) {
    const defaultLang = getDefaultLanguage().code;
    const cacheKey = sourceLang === defaultLang
      ? `${text}:${targetLang}`
      : `${text}:${sourceLang}:${targetLang}`;
    return crypto.createHash('md5').update(cacheKey).digest('hex');
  }

  /**
   * Dịch có timeout và thử lại; mặc định dùng ngôn ngữ nguồn trong cấu hình.
   * Ở chế độ DRY_RUN, trả nguyên văn bản mà không gọi AI.
   */
  async translateWithRetry(text, targetLang, retries = 0, sourceLang = null, splitDepth = 0) {
    if (this.config.DRY_RUN) {
      return text;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.config.TIMEOUT_MS);

      try {
        const src = sourceLang || getDefaultLanguage().code;
        const result = await cloudflareAiService.translate(text, src, targetLang, controller.signal);
        clearTimeout(timeoutId);
        return result;
      } catch (error) {
        clearTimeout(timeoutId);
        throw error;
      }
    } catch (error) {
      const status = error.response?.status;
      if (status === 401 || status === 403) {
        throw Object.assign(
          new Error(`Cloudflare AI authentication failed (HTTP ${status}); check account ID, API token, and AI permissions`),
          { code: 'CLOUDFLARE_AUTH_FAILED', status },
        );
      }
      if (error.code === 'CLOUDFLARE_RESPONSE_INVALID') throw error;
      if (
        error.code === 'TRANSLATION_OUTPUT_INCOMPLETE'
        && splitDepth < 5
        && text.trim().length > 256
      ) {
        const chunks = this.splitDescription(text, Math.max(256, Math.ceil(text.length / 2)));
        const translations = [];
        for (const chunk of chunks) {
          translations.push(await this.translateWithRetry(chunk, targetLang, 0, sourceLang, splitDepth + 1));
        }
        return translations.join('');
      }
      if (retries < this.config.MAX_RETRIES) {
        console.warn(
          `  ${CLI_SYMBOLS.warning} Translation retry ${retries + 1}/${this.config.MAX_RETRIES} for: "${text.substring(0, 30)}..." (${error.message})`
        );
        await new Promise(resolve => setTimeout(resolve, this.config.RETRY_DELAY));
        return this.translateWithRetry(text, targetLang, retries + 1, sourceLang, splitDepth);
      }
      throw error;
    }
  }

  /**
   * Tra cứu cache cho nhiều cặp văn bản cùng lúc.
   * @returns {Map<string, string>} Ánh xạ từ khóa cache sang bản dịch.
   */
  async batchQueryCache(textPairs) {
    if (textPairs.length === 0) return new Map();

    const hashKeys = textPairs.map(({ text, targetLang }) =>
      this.generateHashKey(text, targetLang, getDefaultLanguage().code)
    );

    const cachedRecords = await LiveTranslationCache.find(
      {
        hashKey: { $in: hashKeys },
        status: 'success',
        qualityStatus: 'approved',
        validationErrors: { $nin: ['missing_brand'] },
      },
      { hashKey: 1, translatedText: 1 }
    ).lean();

    const cacheMap = new Map();
    cachedRecords.forEach(record => {
      cacheMap.set(record.hashKey, record.translatedText);
    });

    return cacheMap;
  }

  /**
   * Lưu theo lô các bản dịch đã kiểm tra chất lượng.
   */
  async batchSaveCache(records, enableValidation = true) {
    if (records.length === 0) return;

    const recordsToSave = [];
    const logsToCreate = [];

    try {

      for (const record of records) {
        let validationResult = null;

        if (enableValidation) {
          validationResult = await translationValidator.validateTranslation(
            record.originalText,
            record.translatedText,
            record.targetLang,
            record.entityType || 'generic'
          );

          record.qualityStatus = validationResult.qualityStatus;
          record.qualityScore = validationResult.qualityScore;
          record.validationErrors = validationResult.validationErrors;
        } else {
          // Chưa thể duyệt tự động khi tắt kiểm tra chất lượng.
          record.qualityStatus = 'pending';
          record.qualityScore = null;
          record.validationErrors = [];
        }

        recordsToSave.push(record);

        logsToCreate.push({
          action: 'created',
          actor: 'system',
          reason: validationResult?.hasCriticalErrors ? 'auto_validation_error' : 'created',
          metadata: validationResult || {},
        });
      }

      const savedRecords = await LiveTranslationCache.insertMany(recordsToSave, { ordered: false });

      if (logsToCreate.length > 0) {
        logsToCreate.forEach((log, idx) => {
          if (savedRecords[idx]) {
            log.translationId = savedRecords[idx]._id;
          }
        });
        await TranslationQualityLog.insertMany(logsToCreate, { ordered: false });
      }

      return recordsToSave;
    } catch (error) {
      if (error.code !== 11000) throw error;

      const existingRecords = await LiveTranslationCache.find(
        { hashKey: { $in: recordsToSave.map((record) => record.hashKey) } },
        { hashKey: 1, status: 1, qualityStatus: 1, validationErrors: 1 }
      ).lean();
      const existingByKey = new Map(existingRecords.map((record) => [record.hashKey, record]));

      const invalidRecords = recordsToSave.filter((record) => {
        const existing = existingByKey.get(record.hashKey);
        return existing && (
          existing.status !== 'success'
          || existing.qualityStatus !== 'approved'
          || existing.validationErrors?.includes('missing_brand')
        );
      });

      if (invalidRecords.length > 0) {
        await Promise.all(invalidRecords.map((record) => (
          LiveTranslationCache.updateOne(
            { hashKey: record.hashKey },
            { $set: record }
          )
        )));
      }

      return recordsToSave.filter((record) => existingByKey.has(record.hashKey));
    }
  }

  /**
   * Tra cứu cache theo lô để tránh truy vấn riêng từng văn bản.
   * @returns {Map<string, string>} Ánh xạ từ khóa cache sang bản dịch.
   */
  async batchCheckCache(textLangPairs) {
    if (!textLangPairs || textLangPairs.length === 0) return new Map();

    const hashKeys = textLangPairs.map(({ text, targetLang }) =>
      this.generateHashKey(text, targetLang, getDefaultLanguage().code)
    );

    const cachedRecords = await LiveTranslationCache.find(
      {
        hashKey: { $in: hashKeys },
        status: 'success',
        qualityStatus: 'approved',
        validationErrors: { $nin: ['missing_brand'] },
      },
      { hashKey: 1, translatedText: 1 }
    ).lean();

    const cacheMap = new Map();
    cachedRecords.forEach(record => {
      cacheMap.set(record.hashKey, record.translatedText);
    });

    return cacheMap;
  }

  splitDescription(text, maxLength = 6000) {
    if (text.length <= maxLength) return [text];

    const chunks = [];
    let start = 0;

    while (start < text.length) {
      let end = Math.min(start + maxLength, text.length);
      if (end < text.length) {
        const boundary = Math.max(
          text.lastIndexOf('\n', end),
          text.lastIndexOf('. ', end),
          text.lastIndexOf('! ', end),
          text.lastIndexOf('? ', end),
          text.lastIndexOf(' ', end)
        );
        if (boundary > start) end = boundary + 1;
      }
      chunks.push(text.slice(start, end));
      start = end;
    }

    return chunks;
  }

  async translateDescription(text, targetLang, sourceLang) {
    const chunks = this.splitDescription(text);
    const translations = [];

    for (const chunk of chunks) {
      translations.push(await this.translateWithRetry(chunk, targetLang, 0, sourceLang));
    }

    return translations.join('');
  }

  /**
   * Dịch một trường sau khi kiểm tra cache và xếp bản ghi mới vào hàng đợi lưu theo lô.
   * @returns {{originalText: string, translatedText: string, fromCache: boolean}} Kết quả dịch.
   */
  async translateField(text, targetLang, entityId = null, entityType = 'generic', specKey = null, sourceLang = null) {
    if (!text || typeof text !== 'string') {
      return { originalText: text, translatedText: text, fromCache: false };
    }

    const resolvedSourceLang = sourceLang || getDefaultLanguage().code;
    const hashKey = this.generateHashKey(text, targetLang, resolvedSourceLang);

    // Dùng truy vấn đơn khi không gọi từ luồng tra cache theo lô.
    const cached = await LiveTranslationCache.findOne(
      {
        hashKey,
        status: 'success',
        qualityStatus: 'approved',
        validationErrors: { $nin: ['missing_brand'] },
      },
      { translatedText: 1 }
    ).lean();
    if (cached) {
      return {
        originalText: text,
        translatedText: cached.translatedText,
        fromCache: true,
      };
    }

    const translatedText = entityType === 'product_description'
      ? await this.translateDescription(text, targetLang, sourceLang)
      : await this.translateWithRetry(text, targetLang, 0, sourceLang);

    // Lưu sau theo lô để các middleware cache và kiểm tra chất lượng được áp dụng nhất quán.
    this._pendingCache = this._pendingCache || [];
    const cacheRecord = {
      hashKey,
      originalText: text,
      sourceLang: resolvedSourceLang,
      targetLang,
      translatedText,
    };

    if (entityId) cacheRecord.entityId = entityId;
    if (entityType !== 'generic') cacheRecord.entityType = entityType;
    if (specKey) cacheRecord.specKey = specKey;

    this._pendingCache.push(cacheRecord);

    return {
      originalText: text,
      translatedText,
      fromCache: false,
    };
  }

  /**
   * Dịch tên, mô tả, thương hiệu và giá trị thông số của sản phẩm.
   * Các giá trị thông số được tra cache theo lô trước khi dịch.
   */
  async translateProduct(product, targetLang) {
    const productId = product._id ? String(product._id) : null;
    const fieldsToTranslate = ['name', 'description', 'brand'];
    const results = {};

    const promises = fieldsToTranslate.map(field =>
      this.translateField(
        product[field],
        targetLang,
        productId,
        field === 'name' ? 'product_name' : field === 'description' ? 'product_description' : 'product_brand'
      ).then(result => {
        results[field] = result;
      })
    );

    await Promise.all(promises);

    // Gom giá trị thông số để tra cache trong một lượt.
    const specsToTranslate = [];
    const specMap = new Map();

    if (product.specs && typeof product.specs === 'object') {
      for (const [key, value] of Object.entries(product.specs)) {
        if (typeof value === 'string') {
          const hashKey = this.generateHashKey(value, targetLang);
          specsToTranslate.push({ text: value, targetLang });
          specMap.set(hashKey, key);
        }
      }
    }

    // Tra cache một lần cho toàn bộ thông số để tránh truy vấn lặp.
    if (specsToTranslate.length > 0) {
      const cacheMap = await this.batchCheckCache(specsToTranslate);

      const toTranslate = [];
      specsToTranslate.forEach(({ text }) => {
        const hashKey = this.generateHashKey(text, targetLang);
        if (!cacheMap.has(hashKey)) {
          toTranslate.push({ text, hashKey });
        }
      });

      const translatePromises = toTranslate.map(async ({ text, hashKey }) => {
        const translatedText = await this.translateWithRetry(text, targetLang);
        cacheMap.set(hashKey, translatedText);

        this._pendingCache = this._pendingCache || [];
        const cacheRecord = {
          hashKey,
          originalText: text,
          targetLang,
          translatedText,
        };

        // Gắn định danh sản phẩm và khóa thông số để truy xuất bản dịch về sau.
        if (specMap.has(hashKey)) {
          cacheRecord.entityId = productId;
          cacheRecord.entityType = 'product_spec';
          cacheRecord.specKey = specMap.get(hashKey);
        }

        this._pendingCache.push(cacheRecord);
      });

      await Promise.all(translatePromises);
    }

    return results;
  }

  /**
   * Ghi cache đang chờ xuống cơ sở dữ liệu rồi giải phóng bộ nhớ.
   */
  async flushPendingCache() {
    if (!this._pendingCache || this._pendingCache.length === 0) {
      return;
    }

    const records = [...this._pendingCache];

    try {
      const savedRecords = await this.batchSaveCache(records);
      const savedKeys = new Set((savedRecords || []).map((record) => record.hashKey));
      this._pendingCache = this._pendingCache.filter((record) => !savedKeys.has(record.hashKey));
    } catch (error) {
      console.warn(`  ${CLI_SYMBOLS.warning} Failed to flush cache batch: ${error.message}`);
      throw error;
    } finally {
      if (global.gc) {
        global.gc();
      }
    }
  }

  /**
   * Dịch danh mục và lưu vào cache bản dịch danh mục chuẩn.
   */
  async translateCategory(category, targetLang) {
    const sourceLang = 'en';
    const [name, description] = await Promise.all([
      this.translateWithRetry(category.name, targetLang, 0, sourceLang),
      this.translateWithRetry(category.description, targetLang, 0, sourceLang),
    ]);

    return { name, description };
  }

  /**
   * Dịch tên người đánh giá và nội dung nhận xét.
   */
  async translateReview(review, targetLang, reviewId) {
    const fieldsToTranslate = [
      { field: 'name', entityType: 'review_name' },
      { field: 'comment', entityType: 'review_comment' },
    ];
    const results = {};

    const promises = fieldsToTranslate.map(({ field, entityType }) =>
      this.translateField(review[field], targetLang, reviewId, entityType, null, 'en').then(result => {
        results[field] = result;
      })
    );

    await Promise.all(promises);
    return results;
  }


  /**
   * Dịch sản phẩm theo lô; chế độ tăng dần bỏ qua ngôn ngữ đã có bản dịch.
   * @param {string[]} targetLanguages - Danh sách ngôn ngữ đích, mặc định là các ngôn ngữ đang bật.
   */
  async translateProductsBatch(products, targetLanguages = null) {
    const { getActiveLangCodes } = require('../config/languageInventory');
    const targetLangs = targetLanguages || getActiveLangCodes();
    const stats = {
      total: 0,
      cached: 0,
      translated: 0,
      failed: 0,
      skipped: 0,
    };

    let processedCount = 0;
    const productsToTranslate = [];

    // Tải trạng thái dịch của các sản phẩm bằng một truy vấn để lọc mục cần xử lý.
    if (this.config.INCREMENTAL) {
      console.log(`  ${CLI_SYMBOLS.progress} INCREMENTAL MODE: Checking existing translations...`);

      const productIds = products.map(p => p._id);
      const translatedProducts = await Product.find(
        { _id: { $in: productIds } },
        { _id: 1, translations: 1 }
      ).lean();

      const translatedMap = new Map();
      translatedProducts.forEach(p => {
        translatedMap.set(String(p._id), p.translations || {});
      });

      for (const product of products) {
        for (const targetLang of targetLangs) {
          const productTranslations = translatedMap.get(String(product._id)) || {};
          if (!productTranslations[targetLang]) {
            productsToTranslate.push({ product, targetLang });
          } else {
            stats.skipped++;
          }
        }
      }
      console.log(`  ${CLI_SYMBOLS.skip} Skipping ${stats.skipped} already-translated items`);
    } else {
      for (const product of products) {
        for (const targetLang of targetLanguages) {
          productsToTranslate.push({ product, targetLang });
        }
      }
    }

    for (const { product, targetLang } of productsToTranslate) {
      try {
        const translations = await this.translateProduct(product, targetLang);

        Object.entries(translations).forEach(([field, result]) => {
          stats.total++;
          if (result.fromCache) {
            stats.cached++;
          } else {
            stats.translated++;
          }
        });
      } catch (error) {
        stats.failed += 3;
        console.error(
          `  ${CLI_SYMBOLS.error} Failed to translate ${product.name.substring(0, 30)}... to ${targetLang}: ${error.message}`
        );
      }

      processedCount++;
      if (processedCount % 10 === 0) {
        await this.flushPendingCache();
      }
    }

    await this.flushPendingCache();

    return stats;
  }

  /**
   * Kiểm tra bản dịch danh mục trong cache riêng, không dựa vào trường nhúng trong danh mục.
   */
  async isCategoryTranslated(categoryId, targetLang = getDefaultLanguage().code) {
    if (!this.config.INCREMENTAL) {
      return false;
    }

    try {
      const CategoryCatalogTranslationCache = require('../models/CategoryCatalogTranslationCache');
      const translation = await CategoryCatalogTranslationCache.findOne({
        entityId: String(categoryId),
        targetLang
      }).lean();

      return Boolean(translation);
    } catch (error) {
      console.warn(`  ${CLI_SYMBOLS.warning} Failed to check category translation status: ${error.message}`);
      return false;
    }
  }

  /**
   * Dịch danh mục theo lô; chế độ tăng dần bỏ qua bản dịch đã có.
   */
  async translateCategoriesBatch(categories, targetLanguages = null) {
    const { getActiveLangCodes } = require('../config/languageInventory');
    const targetLangs = targetLanguages || getActiveLangCodes();
    const stats = {
      total: 0,
      cached: 0,
      translated: 0,
      failed: 0,
      skipped: 0,
    };

    let processedCount = 0;
    const categoriesToTranslate = [];

    // Tải trạng thái dịch danh mục bằng một truy vấn để lọc mục cần xử lý.
    if (this.config.INCREMENTAL) {
      console.log(`  ${CLI_SYMBOLS.progress} INCREMENTAL MODE: Checking existing category translations...`);

      const categoryIds = categories.map(category => String(category._id));
      const existingTranslations = await CategoryCatalogTranslationCache.find({
        entityId: { $in: categoryIds },
        targetLang: { $in: targetLangs },
        status: 'success',
      }).select({ entityId: 1, targetLang: 1 }).lean();
      const translatedKeys = new Set(
        existingTranslations.map(translation => `${translation.entityId}:${translation.targetLang}`)
      );

      for (const category of categories) {
        for (const targetLang of targetLangs) {
          if (!translatedKeys.has(`${category._id}:${targetLang}`)) {
            categoriesToTranslate.push({ category, targetLang });
          } else {
            stats.skipped++;
          }
        }
      }
      console.log(`  ${CLI_SYMBOLS.skip} Skipping ${stats.skipped} already-translated categories`);
    } else {
      for (const category of categories) {
        for (const targetLang of targetLangs) {
          categoriesToTranslate.push({ category, targetLang });
        }
      }
    }

    for (const { category, targetLang } of categoriesToTranslate) {
      try {
        const translations = await this.translateCategory(category, targetLang);
        await CategoryCatalogTranslationCache.updateOne(
          { entityId: String(category._id), targetLang },
          {
            $set: {
              entityId: String(category._id),
              targetLang,
              name: translations.name,
              description: translations.description,
              status: 'success',
              retryCount: 0,
              lastErrorMessage: null,
              lastRetryAt: null,
            },
          },
          { upsert: true }
        );
        stats.total += 2;
        stats.translated += 2;
      } catch (error) {
        stats.failed += 2;
        console.error(
          `  ${CLI_SYMBOLS.error} Failed to translate category ${category.name.substring(0, 30)}... to ${targetLang}: ${error.message}`
        );
      }

      processedCount++;
      if (processedCount % 5 === 0) {
        await this.flushPendingCache();
      }
    }

    await this.flushPendingCache();

    return stats;
  }

  /**
   * Dịch nhận xét theo lô và tự nhận diện ngôn ngữ nguồn từ nội dung.
   */
  async translateReviewsBatch(reviews, targetLanguages = null) {
    const { getActiveLangCodes } = require('../config/languageInventory');
    const targetLangs = targetLanguages || getActiveLangCodes();
    const stats = {
      total: 0,
      cached: 0,
      translated: 0,
      failed: 0,
      rateLimitFailed: 0,
      nonRateLimitFailed: 0,
    };

    let processedCount = 0;
    let authenticationError = null;

    for (const review of reviews) {
      for (const targetLang of targetLangs) {
        if (authenticationError) break;
        try {
          const translations = await this.translateReview(review, targetLang, review._id);

          Object.entries(translations).forEach(([field, result]) => {
            stats.total++;
            if (result.fromCache) {
              stats.cached++;
            } else {
              stats.translated++;
            }

          });
        } catch (error) {
          const rateLimitError = [420, 429].includes(error.response?.status)
            || /rate[\s-]?limit|quota|too many requests/i.test(error.message);
          stats.failed += 2;
          if (rateLimitError) stats.rateLimitFailed += 2;
          else stats.nonRateLimitFailed += 2;
          if (error.code === 'CLOUDFLARE_AUTH_FAILED' || [401, 403].includes(error.response?.status)) {
            authenticationError = error;
          }
          console.error(
            `  ${CLI_SYMBOLS.error} Failed to translate review by ${review.name.substring(0, 30)}... to ${targetLang}: ${error.message}`
          );
        }
      }

      if (authenticationError) break;
      processedCount++;
      if (processedCount % 5 === 0) {
        await this.flushPendingCache();
      }
    }

    await this.flushPendingCache();
    if (authenticationError) throw authenticationError;

    return stats;
  }
}

module.exports = new TranslationSeederHelper();
