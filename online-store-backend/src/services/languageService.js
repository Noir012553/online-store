const Language = require('../models/Language');

let cachedLanguages = null;
let cacheExpiry = null;
const CACHE_TTL = 5 * 60 * 1000;
const CACHE_KEY = 'active_languages';

class LanguageService {
  /**
   * Lấy mã của tất cả ngôn ngữ đang hoạt động trong cơ sở dữ liệu.
   * @returns {Promise<string[]>} Danh sách mã ngôn ngữ, ví dụ ['vi', 'en', 'pt']
   */
  static async getActiveLanguageCodes({ maxTimeMS } = {}) {
    if (cachedLanguages && cacheExpiry && Date.now() < cacheExpiry) {
      console.log('[LanguageService] Returning cached active languages:', cachedLanguages);
      return cachedLanguages;
    }

    try {
      const query = Language.find(
        { isActive: true, isReady: true },
        { code: 1 }
      );
      if (Number.isFinite(maxTimeMS) && maxTimeMS > 0) query.maxTimeMS(maxTimeMS);
      const languages = await query.lean();

      const codes = languages.map(lang => lang.code);
      console.log('[LanguageService] Fetched active languages from DB:', codes);

      cachedLanguages = codes;
      cacheExpiry = Date.now() + CACHE_TTL;

      return codes;
    } catch (error) {
      console.error('[LanguageService] Error fetching active languages:', error);
      // Dùng danh sách ngôn ngữ từ cấu hình nếu không truy vấn được cơ sở dữ liệu.
      const { getActiveLangCodes } = require('../config/languageInventory');
      return getActiveLangCodes();
    }
  }

  /**
   * Xóa cache sau khi thêm, xóa hoặc cập nhật ngôn ngữ.
   */
  static invalidateCache() {
    cachedLanguages = null;
    cacheExpiry = null;
    console.log('[LanguageService] Cache invalidated');
  }

  /**
   * Kiểm tra mã ngôn ngữ có được hệ thống hỗ trợ và đang hoạt động hay không.
   * @param {string} langCode - Mã ngôn ngữ cần kiểm tra.
   * @returns {Promise<boolean>}
   */
  static async isSupportedLanguage(langCode) {
    if (!langCode) return false;
    const codes = await this.getActiveLanguageCodes();
    return codes.includes(langCode.toLowerCase());
  }

  /**
   * Lấy ngôn ngữ theo mã.
   * @param {string} code - Mã ngôn ngữ.
   * @returns {Promise<Object>}
   */
  static async getLanguageByCode(code) {
    try {
      return await Language.findOne({ code: code.toLowerCase() }).lean();
    } catch (error) {
      console.error('[LanguageService] Error fetching language:', error);
      return null;
    }
  }
}

module.exports = LanguageService;
