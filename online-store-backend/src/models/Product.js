/**
 * Model sản phẩm laptop
 * Quản lý: tên, ảnh, giá, kho, thương hiệu, danh mục
 * Hỗ trợ review, rating, tìm kiếm, lọc, soft delete
 */

const mongoose = require('mongoose');

const assetMetadataSchema = new mongoose.Schema({
  sourceUrl: { type: String, default: null },
  storageProvider: { type: String, default: null },
  storageAccount: { type: String, default: null },
  bucket: { type: String, default: null },
  storageKey: { type: String, default: null },
  publicUrl: { type: String, default: null },
  publicId: { type: String, default: null },
  contentHash: { type: String, default: null },
  mimeType: { type: String, default: null },
  bytes: { type: Number, default: null },
}, { _id: false });

/**
 * Schema cho sản phẩm laptop
 *
 * @field {ObjectId} user - ID admin tạo sản phẩm (ref: User)
 * @field {String} name - Tên sản phẩm (bắt buộc)
 * @field {String} image - Đường dẫn ảnh sản phẩm chính (bắt buộc)
 * @field {Array} images - Danh sách ảnh sản phẩm (URLs)
 * @field {String} brand - Nhãn hiệu: Dell, HP, Lenovo, ASUS, Apple...
 * @field {ObjectId} category - ID danh mục sản phẩm (ref: Category, bắt buộc)
 * @field {String} description - Mô tả chi tiết sản phẩm (bắt buộc)
 * @field {Object} specs - Thông số kỹ thuật: cpu, ram, storage, display, gpu, os, weight, battery
 * @field {Array} reviews - Danh sách đánh giá (ref: Review)
 * @field {Number} rating - Điểm đánh giá trung bình (0-5)
 * @field {Number} numReviews - Tổng số đánh giá
 * @field {Number} price - Giá sản phẩm theo baseCurrencyCode
 * @field {Number} originalPrice - Giá gốc trước khuyến mãi theo baseCurrencyCode
 * @field {String} baseCurrencyCode - Currency gốc của giá sản phẩm
 * @field {Number} countInStock - Số lượng tồn kho
 * @field {Boolean} featured - Sản phẩm nổi bật (mặc định: false)
 * @field {Object} deal - Khuyến mãi: { discount (%), endTime (Date) }
 * @field {Boolean} isDeleted - Cờ xóa mềm (mặc định: false)
 * @field {Date} createdAt - Thời điểm tạo (auto)
 * @field {Date} updatedAt - Thời điểm cập nhật (auto)
 *
 * @index {name, isDeleted} - Tìm sản phẩm theo tên + filter xóa mềm
 * @index {category} - Tìm sản phẩm theo danh mục
 * @index {brand} - Tìm sản phẩm theo nhãn hiệu
 * @index {isDeleted} - Filter xóa mềm
 */
/**
 * @openapi
 * components:
 *   schemas:
 *     Product:
 *       type: object
 *       required:
 *         - name
 *         - price
 *         - image
 *         - brand
 *         - category
 *       properties:
 *         _id:
 *           type: string
 *           description: ID của sản phẩm
 *         name:
 *           type: string
 *           description: Tên sản phẩm
 *         price:
 *           type: number
 *           description: Giá sản phẩm theo baseCurrencyCode
 *         image:
 *           type: string
 *           description: Đường dẫn ảnh chính
 *         brand:
 *           type: string
 *           description: Thương hiệu
 *         category:
 *           type: object
 *           properties:
 *             _id: { type: string }
 *             name: { type: string }
 *         specs:
 *           type: object
 *           description: Thông số kỹ thuật chi tiết
 *           properties:
 *             cpu: { type: string }
 *             ram: { type: string }
 *             storage: { type: string }
 *             display: { type: string }
 *             gpu: { type: string }
 *             os: { type: string }
 *             weight: { type: string }
 *             battery: { type: string }
 *             switchType: { type: string }
 *             layout: { type: string }
 *             keycapMaterial: { type: string }
 *             connection: { type: string }
 *             maxDPI: { type: string }
 *             pollRate: { type: string }
 *             buttons: { type: string }
 *             mouseType: { type: string }
 *             driver: { type: string }
 *             frequency: { type: string }
 *             impedance: { type: string }
 *             cableLength: { type: string }
 *             type: { type: string }
 *             tdp: { type: string }
 *             fanSpeed: { type: string }
 *             noiseLevel: { type: string }
 *             condition: { type: string }
 *             led: { type: string }
 *             warranty: { type: string }
 *             sensor: { type: string }
 *             durability: { type: string }
 *             size: { type: string }
 *         countInStock:
 *           type: number
 *           description: Số lượng tồn kho
 *         rating:
 *           type: number
 *           description: Điểm đánh giá (0-5)
 */
const productSchema = mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'User',
    },
    name: {
      type: String,
      required: true,
    },
    image: {
      type: String,
      required: true,
    },
    imagePublicId: {
      type: String,
      default: null, // Legacy external asset ID; R2 references use imageAsset.
    },
    imagePublicIds: {
      type: [String],
      default: [],
    },
    imageAsset: {
      type: assetMetadataSchema,
      default: null,
    },
    imageAssets: {
      type: [assetMetadataSchema],
      default: [],
    },
    sku: {
      type: String,
      trim: true,
      default: null,
    },
    sourceProductId: {
      type: String,
      trim: true,
      default: null,
    },
    sourceUrl: {
      type: String,
      trim: true,
      default: null,
    },
    images: [
      {
        type: String,
      },
    ],
    brand: {
      type: String,
      required: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'Category',
    },
    description: {
      type: String,
      default: '',
    },
    technicalDescription: {
      type: String,
      default: '',
    },
    descriptionImages: [
      {
        url: {
          type: String,
          required: true,
        },
        alt: {
          type: String,
          default: '',
        },
        sourceUrl: String,
        publicUrl: String,
        storageProvider: String,
        storageAccount: String,
        storageKey: String,
        bucket: String,
        publicId: String,
        contentHash: String,
        mimeType: String,
        bytes: Number,
      },
    ],
    promotions: [
      {
        type: {
          type: String,
          required: true,
          enum: ['Gift', 'Discount'],
        },
        title: {
          type: String,
          required: true,
        },
        giftQuantity: Number,
        giftProductName: String,
        giftProductUrl: String,
        giftValueVND: Number,
        scope: String,
        discountText: String,
      },
    ],
    specs: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    reviews: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Review',
      },
    ],
    rating: {
      type: Number,
      required: true,
      default: 0,
    },
    numReviews: {
      type: Number,
      required: true,
      default: 0,
    },
    price: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: function(value) {
          // Price must be > 0 (not 0, not null, not undefined)
          return value !== null && value !== undefined && value > 0;
        },
        message: 'Price must be a positive number (> 0), got {VALUE}'
      }
    },
    originalPrice: {
      type: Number,
    },
    baseCurrencyCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    countInStock: {
      type: Number,
      required: true,
      default: 0,
    },
    featured: {
      type: Boolean,
      default: false,
    },
    deal: {
      discount: {
        type: Number,
      },
      endTime: {
        type: Date,
      },
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    isPublished: {
      type: Boolean,
      default: true,
    },
    translationReady: {
      type: Boolean,
      default: false,
    },
    translationReadinessCheckedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

// Safety net: bất kể dữ liệu đến từ đâu (crawler import, seed, admin create),
// specs luôn được chuẩn hóa key tiếng Anh trước khi lưu — không phụ thuộc
// controller nào nhớ gọi normalizeSpecs().
productSchema.pre('validate', function () {
  if (this.specs && typeof this.specs === 'object' && !Array.isArray(this.specs)) {
    try {
      const { normalizeSpecs } = require('../utils/specNormalizer');
      const normalized = normalizeSpecs(this.specs instanceof Map
        ? Object.fromEntries(this.specs)
        : this.specs);
      if (normalized && Object.keys(normalized).length) this.specs = normalized;
    } catch (e) {
      // không chặn lưu nếu normalize lỗi — giữ specs nguyên trạng
    }
  }
});

// Indexes để tối ưu query
productSchema.index({ name: 1, isDeleted: 1 });
productSchema.index({ category: 1, isDeleted: 1 });
productSchema.index({ isDeleted: 1, category: 1 });
productSchema.index({ brand: 1, isDeleted: 1 });
productSchema.index({ isDeleted: 1, brand: 1 });
productSchema.index({ isDeleted: 1 });
productSchema.index({ isDeleted: 1, _id: 1 });
productSchema.index({ isDeleted: 1, category: 1, _id: 1 });
productSchema.index({ price: 1, isDeleted: 1 });
productSchema.index({ countInStock: 1, isDeleted: 1 });
productSchema.index({ featured: 1, isDeleted: 1 });
productSchema.index({ isDeleted: 1, 'deal.discount': 1, 'deal.endTime': 1 });
productSchema.index({ rating: -1, isDeleted: 1 });

// Text index để tối ưu query full-text search.
productSchema.index(
  { 'name': 'text', description: 'text', brand: 'text' },
  { weights: { name: 3, description: 2, brand: 1 }, default_language: 'none' }
);

const Product = mongoose.model('Product', productSchema);

module.exports = Product;
