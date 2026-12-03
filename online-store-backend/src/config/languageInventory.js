// Giữ danh sách đồng bộ với online-store-frontend/src/lib/i18n/types.ts; tên hiển thị lấy từ khóa admin_lang_*.
const SUPPORTED_LANGUAGES = [
  {
    code: 'vi',
    name: 'Vietnamese',
    nativeName: 'Tiếng Việt',
    translationKey: 'admin_lang_vi',
    isActive: true,
    isSystemDefault: true,
    currencyCode: 'VND',
    priority: 1,
  },
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    translationKey: 'admin_lang_en',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'USD',
    priority: 2,
  },
  {
    code: 'pt',
    name: 'Portuguese',
    nativeName: 'Português',
    translationKey: 'admin_lang_pt',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'EUR',
    priority: 3,
  },
  {
    code: 'fr',
    name: 'French',
    nativeName: 'Français',
    translationKey: 'admin_lang_fr',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'EUR',
    priority: 4,
  },
  {
    code: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    translationKey: 'admin_lang_de',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'EUR',
    priority: 5,
  },
  {
    code: 'it',
    name: 'Italian',
    nativeName: 'Italiano',
    translationKey: 'admin_lang_it',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'EUR',
    priority: 6,
  },
  {
    code: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    translationKey: 'admin_lang_es',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'EUR',
    priority: 7,
  },
  {
    code: 'nl',
    name: 'Dutch',
    nativeName: 'Nederlands',
    translationKey: 'admin_lang_nl',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'EUR',
    priority: 8,
  },
  {
    code: 'sv',
    name: 'Swedish',
    nativeName: 'Svenska',
    translationKey: 'admin_lang_sv',
    isActive: true,
    isSystemDefault: false,
    currencyCode: 'SEK',
    priority: 9,
  },
];

const getActiveLangCodes = () => {
  return SUPPORTED_LANGUAGES.filter(l => l.isActive).map(l => l.code);
};

const isSupportedLanguage = (code) => {
  return SUPPORTED_LANGUAGES.some(l => l.code === code && l.isActive);
};

const getLanguageByCode = (code) => {
  return SUPPORTED_LANGUAGES.find(l => l.code === code);
};

const getDefaultLanguage = () => {
  return SUPPORTED_LANGUAGES.find(l => l.isSystemDefault);
};

const getIntlLocale = (langCode) => {
  const INTL_LOCALES_MAP = {
    'vi': 'vi-VN',
    'en': 'en-US',
    'pt': 'pt-PT',
    'fr': 'fr-FR',
    'de': 'de-DE',
    'it': 'it-IT',
    'es': 'es-ES',
    'nl': 'nl-NL',
    'sv': 'sv-SE',
  };
  const defaultLang = getDefaultLanguage().code;
  return INTL_LOCALES_MAP[langCode] || INTL_LOCALES_MAP[defaultLang];
};

const getLanguageNames = () => Object.fromEntries(
  SUPPORTED_LANGUAGES.map(({ code, name }) => [code, name])
);

module.exports = {
  SUPPORTED_LANGUAGES,
  getActiveLangCodes,
  isSupportedLanguage,
  getLanguageByCode,
  getDefaultLanguage,
  getIntlLocale,
  getLanguageNames,
};
