const path = require('path');

const validationData = require('../data/translationValidation.json');

module.exports = {
  // ========== BRAND PRESERVATION ==========
  PRESERVED_BRANDS: validationData.preservedBrands,
  ENABLE_BRAND_CHECK: true,

  // ========== LENGTH VALIDATION ==========
  MIN_LENGTH_RATIO: 0.2,
  MAX_LENGTH_RATIO: 3.0,
  ENABLE_LENGTH_CHECK: true,

  // ========== EMPTY CHECK ==========
  ENABLE_EMPTY_CHECK: true,

  // ========== LANGUAGE DETECTION ==========
  ENABLE_LANGUAGE_CHECK: true,

  // ========== INCONSISTENCY CHECK ==========
  ENABLE_INCONSISTENCY_CHECK: true,

  // ========== QUALITY SCORING ==========
  QUALITY_SCORE_FORMULA: {
    missing_brand: -20,
    too_short: -15,
    too_long: -15,
    empty: -100,
    wrong_language: -50,
    mixed_language: -50,
    inconsistent: -20,
    missing_technical_token: -50,
    unexpected_technical_token: -50,
    markup_mismatch: -50,
    truncated: -50,
    extra_commentary: -50,
  },

  // ========== THRESHOLDS ==========
  QUALITY_THRESHOLD_FOR_APPROVAL: 70,
  QUALITY_THRESHOLD_FOR_REVIEW: 50,
  QUALITY_THRESHOLD_FOR_RETRANSLATE: 50,

  // ========== AUTO-APPROVAL RULES ==========
  AUTO_APPROVE_IF_NO_ERRORS: true,
  AUTO_RETRANSLATE_IF_CRITICAL: true,
  CRITICAL_ERRORS: [
    'empty',
    'wrong_language',
    'mixed_language',
    'missing_technical_token',
    'unexpected_technical_token',
    'markup_mismatch',
    'truncated',
    'extra_commentary',
  ],
  NON_BLOCKING_ERRORS: [],

  // ========== LOGGING ==========
  VERBOSE: process.env.NODE_ENV === 'development',
  SAVE_REPORTS: true,
  REPORT_DIR: process.env.TRANSLATION_REPORT_DIR || path.resolve(__dirname, '../../reports/translation/quality'),
  MAX_REPORT_SIZE: 10000,
  VIETNAMESE_DOMAIN_PHRASES: validationData.vietnameseDomainPhrases,
  LANGUAGE_ALIASES: validationData.languageAliases,

  // Khi bộ nhận diện không xác định được ngôn ngữ, bản dịch cần ít nhất hai từ khớp gợi ý tiền tố; locale thiếu gợi ý sẽ bỏ qua kiểm tra.
  TARGET_LANGUAGE_HINTS: validationData.targetLanguageHints || {},
};
