/**
 * Model nhà vận chuyển
 * Lưu trữ thông tin các carrier
 * Bao gồm API credentials
 */

const mongoose = require('mongoose');

/**
 * Schema cho nhà vận chuyển
 *
 * @field {String} name - Tên nhà vận chuyển
 * @field {String} code - Mã code duy nhất (duy nhất, bắt buộc)
 * @field {String} logo - URL logo nhà vận chuyển
 * @field {String} description - Mô tả về nhà vận chuyển
 * @field {Number} basePrice - Giá cơ bản (VND) - deprecated, sử dụng API thực
 * @field {Array} serviceTypes - Danh sách dịch vụ hỗ trợ:
 *   - {String} code - Mã dịch vụ (e.g., "standard", "express")
 *   - {Object} name - Tên dịch vụ theo từng mã ngôn ngữ
 *   - {String} estimatedDays - Số ngày giao hàng dự kiến (ví dụ: "2-3")
 * @field {String} apiUrl - URL base API của nhà vận chuyển
 * @field {String} apiKey - API key excluded from default query projections
 * @field {String} token - Provider token excluded from default query projections
 * @field {Boolean} isActive - Kích hoạt/vô hiệu hóa nhà vận chuyển
 * @field {Date} lastSyncProvince - Thời điểm sync lần cuối từ GHN
 * @field {Boolean} isDeleted - Cờ xóa mềm
 * @field {Date} createdAt - Thời điểm tạo (auto)
 * @field {Date} updatedAt - Thời điểm cập nhật (auto)
 *
 * @index {code, isDeleted} - Tìm provider theo code
 */
const ShippingProviderSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    logo: {
      type: String,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      default: null,
    },
    basePrice: {
      type: Number,
      default: 0,
    },
    currencyCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    serviceTypes: [
      {
        code: {
          type: String,
          required: true,
        },
        name: (() => {
          const { getActiveLangCodes } = require('../config/languageInventory');
          const localeFields = {};
          getActiveLangCodes().forEach(lang => {
            localeFields[lang] = { type: String, default: '' };
          });
          return localeFields;
        })(),
        estimatedDays: {
          type: String,
          default: '2-3',
        },
      },
    ],
    apiUrl: {
      type: String,
      required: true,
      trim: true,
    },
    apiKey: {
      type: String,
      required: true,
      select: false, // Không lấy theo mặc định để bảo mật
    },
    token: {
      type: String,
      select: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    lastSyncProvince: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
ShippingProviderSchema.index({ code: 1, isDeleted: 1 });

ShippingProviderSchema.pre('save', async function() {
  if (this.isNew && (!this.apiUrl || !this.apiKey)) {
    throw new Error('shippingProvider.api.required_fields');
  }
});

ShippingProviderSchema.methods.getApiKey = function() {
  return this.apiKey;
};

ShippingProviderSchema.statics.getByCode = function(code) {
  return this.findOne({ code: code.toLowerCase(), isDeleted: false, isActive: true }).select('+apiKey');
};

const ShippingProvider = mongoose.model('ShippingProvider', ShippingProviderSchema);

module.exports = ShippingProvider;
