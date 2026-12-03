const fs = require('fs');
const path = require('path');
const StaticTranslation = require('../models/StaticTranslation');
const { getDefaultLanguage } = require('../config/languageInventory');
const { CLI_SYMBOLS } = require('../utils/cliSymbols');
const TranslationCacheService = require('./translationCacheService');

class TranslationSeederService {
  /**
   * Sao chép bản dịch tĩnh từ ngôn ngữ nguồn sang ngôn ngữ mới.
   * @param {string} sourceCode - Mã ngôn ngữ nguồn.
   * @param {string} targetCode - Mã ngôn ngữ đích.
   * @returns {Promise<number>} Số bản ghi đã sao chép.
   */
  static async cloneStaticTranslations(sourceCode, targetCode) {
    if (!sourceCode || !targetCode) {
      throw new Error('Source and target language codes are required');
    }

    if (sourceCode === targetCode) {
      throw new Error('Source and target languages must be different');
    }

    try {
      console.log(`[TranslationSeeder] Starting clone from ${sourceCode} to ${targetCode}`);

      // Không sao chép lại nếu ngôn ngữ đích đã có dữ liệu.
      const existingCount = await StaticTranslation.countDocuments({
        code: targetCode,
      });

      if (existingCount > 0) {
        console.log(
          `[TranslationSeeder] Language ${targetCode} already has ${existingCount} records`
        );
        return existingCount;
      }

      let sourceTranslations = await StaticTranslation.find({
        code: sourceCode,
        isDeleted: false,
      }).lean();

      console.log(`[TranslationSeeder] Found ${sourceTranslations.length} source records in DB`);

      // Dùng tệp JSON khi chưa có bản dịch nguồn trong cơ sở dữ liệu.
      if (sourceTranslations.length === 0) {
        console.log(`[TranslationSeeder] Source language not in DB, loading from JSON files...`);
        sourceTranslations = await this._loadTranslationsFromJSON(sourceCode);
        console.log(`[TranslationSeeder] Loaded ${sourceTranslations.length} records from JSON files`);
      }

      if (sourceTranslations.length === 0) {
        console.warn(
          `[TranslationSeeder] No source translations found for language ${sourceCode}`
        );
        return 0;
      }

      const clonedTranslations = sourceTranslations.map(trans => ({
        code: targetCode,
        namespace: trans.namespace,
        translations: trans.translations,
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await StaticTranslation.insertMany(clonedTranslations, {
        ordered: false,
      });

      TranslationCacheService.invalidateLanguage(targetCode);
      console.log(
        `[TranslationSeeder] Successfully cloned ${result.length} translation records for ${targetCode}`
      );

      return result.length;
    } catch (error) {
      // Lệnh có thể được chạy lại sau khi lần trước đã ghi một phần dữ liệu.
      if (error.code === 11000) {
        console.warn(
          `[TranslationSeeder] Duplicate key error - translations may already exist for ${targetCode}`
        );
        return 0;
      }
      console.error(`[TranslationSeeder] Error cloning translations:`, error.message);
      throw error;
    }
  }

  /**
   * Đọc bản dịch từ tệp JSON khi cơ sở dữ liệu chưa có dữ liệu.
   * @param {string} langCode - Mã ngôn ngữ.
   * @returns {Promise<Object[]>} Danh sách bản ghi bản dịch.
   */
  static async _loadTranslationsFromJSON(langCode) {
    try {
      const LOCALES_PATH = path.join(__dirname, '../locales');
      const langPath = path.join(LOCALES_PATH, langCode);

      if (!fs.existsSync(langPath)) {
        console.warn(`[TranslationSeeder] No locale directory found for ${langCode}`);
        return [];
      }

      const files = fs.readdirSync(langPath).filter(f => f.endsWith('.json'));
      const translations = [];

      for (const file of files) {
        const filePath = path.join(langPath, file);
        const namespace = file.replace('.json', '');

        try {
          const content = fs.readFileSync(filePath, 'utf-8');
          const data = JSON.parse(content);

          translations.push({
            code: langCode,
            namespace,
            translations: data,
            isDeleted: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        } catch (err) {
          console.error(`[TranslationSeeder] Error reading ${file}:`, err.message);
        }
      }

      return translations;
    } catch (error) {
      console.error(`[TranslationSeeder] Error loading translations from JSON:`, error.message);
      return [];
    }
  }

  /**
   * Kiểm tra ngôn ngữ đã có bản dịch tĩnh hay chưa.
   * @param {string} code - Mã ngôn ngữ.
   * @returns {Promise<boolean>}
   */
  static async hasStaticTranslations(code) {
    const count = await StaticTranslation.countDocuments({
      code,
      isDeleted: false,
    });
    return count > 0;
  }

  /**
   * Lấy danh sách namespace bản dịch của một ngôn ngữ.
   * @param {string} code - Mã ngôn ngữ.
   * @returns {Promise<string[]>}
   */
  static async getNamespacesForLanguage(code) {
    const translations = await StaticTranslation.find(
      { code, isDeleted: false },
      { namespace: 1 }
    ).lean();

    return translations.map(t => t.namespace);
  }

  /**
   * Dịch các chuỗi giao diện tĩnh đã sao chép sang ngôn ngữ đích.
   * Giới hạn đồng thời và nghỉ giữa các lô để tránh vượt hạn mức Cloudflare.
   * Khi dịch lỗi, giữ nguyên nội dung nguồn.
   * @param {string} targetLang - Mã ngôn ngữ đích.
   * @param {string} sourceLang - Mã ngôn ngữ nguồn.
   * @returns {Promise<{translatedCount: number, errorCount: number}>} Số lượng đã dịch và số lỗi.
   */
  static async translateStaticTranslations(targetLang, sourceLang = getDefaultLanguage().code) {
    if (!targetLang || targetLang === sourceLang) {
      throw new Error('Target language must be different from source language');
    }

    try {
      const cloudflareAiService = require('./cloudflareAiService');

      console.log(`[TranslationSeeder] PHASE 1 (Giai đoạn 1): Dịch UI strings từ ${sourceLang} sang ${targetLang}`);

      const targetRecords = await StaticTranslation.find({
        code: targetLang,
        isDeleted: false,
      });

      if (targetRecords.length === 0) {
        console.warn(`[TranslationSeeder] No records found for language ${targetLang} to translate`);
        return { translatedCount: 0, errorCount: 0 };
      }

      let totalTranslated = 0;
      let totalErrors = 0;

      const CONCURRENCY_LIMIT = 5;
      const THROTTLE_MS = 1000;

      for (const record of targetRecords) {
        try {
          const translatedKeys = {};
          const keyCount = Object.keys(record.translations || {}).length;

          console.log(`[TranslationSeeder] Namespace '${record.namespace}' (${keyCount} keys) ${CLI_SYMBOLS.arrowRight} ${targetLang}`);

          const keysToTranslate = Object.entries(record.translations || {});

          for (let i = 0; i < keysToTranslate.length; i += CONCURRENCY_LIMIT) {
            const batch = keysToTranslate.slice(i, i + CONCURRENCY_LIMIT);

            const promises = batch.map(async ([key, englishValue]) => {
              try {
                if (!englishValue || typeof englishValue !== 'string') {
                  return { key, value: englishValue, error: null };
                }

                const translated = await cloudflareAiService.translate(
                  englishValue,
                  sourceLang,
                  targetLang
                );

                return { key, value: translated, error: null };
              } catch (err) {
                console.warn(
                  `[TranslationSeeder] Lỗi dịch '${key}' (${record.namespace}): ${err.message}`
                );
                // Giữ nội dung nguồn để không ghi đè bằng giá trị rỗng khi dịch lỗi.
                return { key, value: englishValue, error: err.message };
              }
            });

            const results = await Promise.all(promises);

            for (const { key, value, error } of results) {
              translatedKeys[key] = value;
              if (!error) {
                totalTranslated++;
              } else {
                totalErrors++;
              }
            }

            // Giãn cách giữa các lô để tránh vượt hạn mức Cloudflare.
            if (i + CONCURRENCY_LIMIT < keysToTranslate.length) {
              await this._sleep(THROTTLE_MS);
            }
          }

          await StaticTranslation.updateOne(
            { _id: record._id },
            { translations: translatedKeys, updatedAt: new Date() }
          );

          console.log(
            `[TranslationSeeder] ${CLI_SYMBOLS.check} Namespace '${record.namespace}' hoàn tất`
          );
        } catch (err) {
          console.error(
            `[TranslationSeeder] Lỗi xử lý namespace '${record.namespace}': ${err.message}`
          );
          totalErrors += Object.keys(record.translations || {}).length;
        }
      }

      TranslationCacheService.invalidateLanguage(targetLang);
      console.log(
        `[TranslationSeeder] PHASE 1 hoàn tất: ${totalTranslated} keys dịch, ${totalErrors} lỗi`
      );

      return { translatedCount: totalTranslated, errorCount: totalErrors };
    } catch (error) {
      console.error(`[TranslationSeeder] Lỗi dịch UI strings: ${error.message}`);
      throw error;
    }
  }

  /**
   * Tạm dừng trong khoảng thời gian chỉ định.
   * @param {number} ms - Thời gian chờ tính bằng mili giây.
   * @returns {Promise<void>}
   */
  static _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = TranslationSeederService;
