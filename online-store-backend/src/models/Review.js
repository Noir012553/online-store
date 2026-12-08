/**
 * Model đánh giá sản phẩm
 * Mỗi người dùng chỉ được tạo một đánh giá chưa xóa cho mỗi sản phẩm; controller kiểm tra ràng buộc này.
 * Quản lý điểm đánh giá (1-5), bình luận và điểm trung bình của sản phẩm.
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
 * Schema cho đánh giá/bình luận sản phẩm
 *
 * @field {String} name - Tên người đánh giá (bắt buộc)
 * @field {Number} rating - Điểm đánh giá (1-5, bắt buộc)
 * @field {String} comment - Nội dung bình luận (bắt buộc)
 * @field {String} avatar - URL ảnh đại diện người đánh giá, null nếu không có ảnh.
 * @field {String} kind - Loại nội dung: review khách hoặc testimonial mẫu.
 * @field {ObjectId} user - Tài khoản tác giả review khách; null với testimonial.
 * @field {ObjectId} product - Sản phẩm được đánh giá; không bắt buộc với testimonial.
 * @field {Object} role - Nội dung theo mã ngôn ngữ; controller trả về nội dung theo ngôn ngữ yêu cầu.
 * @field {String} avatarPublicId - ID công khai của avatar (controller hiện đặt null).
 * @field {Object} avatarAsset - Metadata của tài sản ảnh.
 * @field {Boolean} isActive - Cho phép hiển thị nội dung.
 * @field {Boolean} isDeleted - Cờ xóa mềm (mặc định: false).
 * @field {Date} createdAt - Thời điểm tạo (tự động).
 * @field {Date} updatedAt - Thời điểm cập nhật (tự động).
 *
 * @index {product, isDeleted} - Tra cứu đánh giá theo sản phẩm và trạng thái xóa mềm.
 * @index {user} - Tra cứu đánh giá theo người dùng.
 *
 * @logic
 *   - Index {product, user, isDeleted} không unique; việc chặn đánh giá trùng được thực hiện trong controller.
 *   - Khi tạo, xóa hoặc cập nhật đánh giá, controller cập nhật điểm trung bình và số lượt đánh giá của sản phẩm.
 *   - Avatar lấy từ tài sản ảnh nếu có; nếu không có thì giá trị là null.
 */
const reviewSchema = mongoose.Schema(
  {
    name: { type: String, required: true },
    rating: { type: Number, required: true },
    comment: { type: String, required: true },
    avatar: {
      type: String,
      default: null,
    },
    avatarPublicId: {
      type: String,
      default: null,
    },
    avatarAsset: {
      type: assetMetadataSchema,
      default: null,
    },
    role: (() => {
      const { getActiveLangCodes } = require('../config/languageInventory');
      const localeFields = {};
      getActiveLangCodes().forEach(lang => {
        localeFields[lang] = { type: String, default: '' };
      });
      return localeFields;
    })(),
    kind: {
      type: String,
      enum: ['customer_review', 'testimonial'],
      default: 'customer_review',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isSeeded: {
      type: Boolean,
      default: false,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      required: function() {
        return this.kind === 'customer_review';
      },
      default: null,
      ref: 'User',
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      required: function() {
        return this.kind === 'customer_review';
      },
      ref: 'Product',
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Các index phục vụ những truy vấn thường dùng.
reviewSchema.index({ kind: 1, product: 1, isActive: 1, isDeleted: 1 });
reviewSchema.index({ user: 1 });
reviewSchema.index({ product: 1, user: 1, isDeleted: 1 }); // Phục vụ kiểm tra đánh giá chưa xóa theo người dùng và sản phẩm.

const Review = mongoose.model('Review', reviewSchema);

module.exports = Review;
