/**
 * Chuẩn hóa tên trường và giá trị thông số trước khi lưu vào MongoDB.
 */

const { sanitizePlainText } = require('./plainTextSanitizer');

/**
 * Ánh xạ các biến thể tên trường tiếng Việt sang khóa tiếng Anh, có hoặc không dấu.
 */
const vietnameseToEnglishSpecMap = require('../data/specKeyAliases.json');

/**
 * Danh sách tên trường thông số tiếng Anh được công nhận.
 */
const validSpecFields = new Set([
  'cpu', 'ram', 'storage', 'display', 'gpu', 'os', 'weight', 'battery', 'color',
  'switchType', 'layout', 'keycapMaterial', 'connection', 'headphoneType', 'compatibility',
  'maxDPI', 'pollRate', 'buttons', 'mouseType',
  'driver', 'frequency', 'impedance', 'cableLength',
  'type', 'tdp', 'fanSpeed', 'noiseLevel',
  'condition', 'led', 'warranty', 'sensor', 'durability', 'size',
  'screenResolution', 'refreshRate', 'shellMaterial', 'panel'
]);

const sanitizeUnknownSpecKey = (fieldName) => {
  if (typeof fieldName !== 'string' || /<[^>]*>|javascript\s*:/i.test(fieldName)) return '';

  const sanitized = removeDiacritics(fieldName)
    .normalize('NFKC')
    .trim()
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);

  if (!sanitized || ['__proto__', 'constructor', 'prototype'].includes(sanitized)) return '';
  return sanitized;
};

/**
 * Ánh xạ đơn vị đo và thuật ngữ kỹ thuật về dạng chuẩn.
 */
const unitMap = {
  'gigabytes': 'GB',
  'gigabyte': 'GB',
  ' giga ': 'GB',
  ' g ': 'GB',
  'ram': 'RAM',
  'mah': 'mAh',
  'mhz': 'MHz',
  'ghz': 'GHz',
  'inches': '"',
  'inch': '"',
  'pixels': 'px',
  'pixel': 'px',
  'kilograms': 'kg',
  'kilogram': 'kg',
  'grams': 'g',
  'gram': 'g',
  'bluetooth': 'Bluetooth',
  'wireless': 'Wireless',
  'vga': 'VGA',
  'ssd': 'SSD',
  'hdd': 'HDD',
  'ips': 'IPS',
  'oled': 'OLED',
  'amoled': 'AMOLED',
};

/**
 * Chuẩn hóa giá trị thông số và cách viết đơn vị.
 * @param {string|number} value - Giá trị thô.
 * @param {string} field - Tên trường, dùng để áp dụng quy tắc riêng nếu cần.
 * @returns {string} Giá trị đã làm sạch và chuẩn hóa.
 */
function sanitizeSpecValue(value, field = '') {
  if (value === null || value === undefined) return '';

  let strValue = sanitizePlainText(value);
  if (!strValue) return '';

  let lowerValue = strValue.toLowerCase();

  Object.keys(unitMap).forEach(unit => {
    // Chỉ thay thế nguyên đơn vị để không làm biến dạng từ chứa chuỗi ký tự trùng khớp.
    const regex = new RegExp(`\\b${unit}\\b`, 'gi');
    strValue = strValue.replace(regex, unitMap[unit]);
  });

  // Chuẩn hóa đơn vị theo từng loại thông số.
  if (field === 'ram' || field === 'storage') {
    strValue = strValue.replace(/(\d+)\s*(GB|TB|MB)/gi, (match, p1, p2) => p1 + p2.toUpperCase());
  }

  if (field === 'battery') {
    strValue = strValue.replace(/(\d+)\s*(mah)/gi, (match, p1, p2) => p1 + 'mAh');
  }

  if (field === 'display') {
    strValue = strValue.replace(/(\d+(?:\.\d+)?)\s*(inch|inches|")/gi, (match, p1) => p1 + '"');
  }

  return strValue.replace(/\s+/g, ' ').trim();
}

/**
 * Bỏ dấu tiếng Việt để so sánh tên trường.
 */
function removeDiacritics(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Chuẩn hóa tên trường thông số sang khóa tiếng Anh.
 * @param {string} fieldName - Tên trường thô từ backend.
 * @returns {string} Khóa đã chuẩn hóa hoặc chuỗi rỗng nếu không khớp.
 */
function normalizeSpecFieldName(fieldName) {
  if (!fieldName || typeof fieldName !== 'string') return '';

  const cleaned = fieldName
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '')
    .replace(/_/g, '');

  if (vietnameseToEnglishSpecMap[cleaned]) {
    return vietnameseToEnglishSpecMap[cleaned];
  }

  const noDiacritics = removeDiacritics(fieldName).replace(/\s+/g, '').replace(/_/g, '');
  if (vietnameseToEnglishSpecMap[noDiacritics]) {
    return vietnameseToEnglishSpecMap[noDiacritics];
  }

  for (const [key, value] of Object.entries(vietnameseToEnglishSpecMap)) {
    if (cleaned.includes(key) || key.includes(cleaned)) {
      return value;
    }
  }

  const camelCased = fieldName.charAt(0).toLowerCase() + fieldName.slice(1);
  if (vietnameseToEnglishSpecMap[camelCased.toLowerCase()]) {
    return vietnameseToEnglishSpecMap[camelCased.toLowerCase()];
  }

  return '';
}

/**
 * Chuẩn hóa object thông số trước khi lưu vào MongoDB.
 * Tên chưa có trong bảng ánh xạ được làm sạch thay vì tự ý loại bỏ.
 * @param {Object} specs - Thông số thô từ API hoặc dữ liệu seed.
 * @returns {Object} Object thông số đã chuẩn hóa.
 */
function normalizeSpecs(specs) {
  if (!specs || typeof specs !== 'object' || Array.isArray(specs)) {
    return {};
  }

  const normalized = {};

  Object.entries(specs).forEach(([fieldName, value]) => {
    if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
      return;
    }

    if (typeof value !== 'string' && typeof value !== 'number') {
      return;
    }

    const normalizedField = normalizeSpecFieldName(fieldName) || sanitizeUnknownSpecKey(fieldName);

    if (normalizedField) {
      const cleanValue = sanitizeSpecValue(value, normalizedField);

      if (!cleanValue) return;

      // Giữ giá trị dài hơn để tránh mất thông tin khi các tên trường bị trùng sau chuẩn hóa.
      if (normalized[normalizedField]) {
        const existingLen = String(normalized[normalizedField]).length;
        const newLen = String(cleanValue).length;
        if (newLen > existingLen) {
          normalized[normalizedField] = cleanValue;
        }
      } else {
        normalized[normalizedField] = cleanValue;
      }
    }
  });

  return normalized;
}

module.exports = {
  normalizeSpecs,
  normalizeSpecFieldName,
  sanitizeUnknownSpecKey,
  validSpecFields,
};
