/**
 * Đồng bộ bản dịch từ thư mục locales vào collection StaticTranslation.
 */

const StaticTranslation = require('../models/StaticTranslation');
const { getDefaultLanguage, getActiveLangCodes } = require('../config/languageInventory');
const fs = require('fs');
const path = require('path');

const LOCALES_PATH = path.join(__dirname, '../locales');

/** Lấy namespace từ các file JSON của ngôn ngữ mặc định. */
function getAvailableNamespaces() {
  const defaultLang = getDefaultLanguage().code;
  const defaultLocalePath = path.join(LOCALES_PATH, defaultLang);

  if (!fs.existsSync(defaultLocalePath)) {
    return [];
  }

  try {
    const files = fs.readdirSync(defaultLocalePath);
    const namespaces = files
      .filter(file => file.endsWith('.json'))
      .map(file => file.replace('.json', ''));

    return namespaces;
  } catch (error) {
    return [];
  }
}

/** Nạp bản dịch locale vào cơ sở dữ liệu và trả về kết quả từng namespace. */
const seedTranslations = async () => {
  try {
    const SUPPORTED_LANGUAGES = getActiveLangCodes();
    const SUPPORTED_NAMESPACES = getAvailableNamespaces();

    let totalSeeded = 0;
    let totalFailed = 0;
    const results = [];

    for (const lang of SUPPORTED_LANGUAGES) {
      const operations = [];
      const entries = [];

      for (const namespace of SUPPORTED_NAMESPACES) {
        try {
          const filePath = path.join(LOCALES_PATH, lang, `${namespace}.json`);

          if (!fs.existsSync(filePath)) {
            continue;
          }

          const fileContent = fs.readFileSync(filePath, 'utf-8');
          const translations = JSON.parse(fileContent);

          operations.push({
            updateOne: {
              filter: { code: lang, namespace },
              update: {
                $set: {
                  code: lang,
                  namespace,
                  translations,
                },
              },
              upsert: true,
            },
          });
          entries.push({ language: lang, namespace, keysCount: Object.keys(translations).length });
        } catch (error) {
          results.push({
            language: lang,
            namespace,
            status: 'failed',
            error: error.message,
          });
          totalFailed++;
        }
      }

      if (operations.length === 0) {
        continue;
      }

      await StaticTranslation.bulkWrite(operations, { ordered: false });
      entries.forEach(entry => results.push({ ...entry, status: 'success' }));
      totalSeeded += entries.length;
      console.log(`[TranslationSeeder] ${lang}: ${entries.length} namespace(s) seeded`);
    }

    return results;
  } catch (error) {
    console.error('❌ Translation seeding failed:', error);
    throw error;
  }
};

module.exports = seedTranslations;
