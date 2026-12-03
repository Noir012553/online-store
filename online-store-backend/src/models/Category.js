/** Schema danh mục sản phẩm với hỗ trợ xóa mềm. */

const mongoose = require('mongoose');

/**
 * Schema cho danh mục sản phẩm.
 * @field {String} name - Tên danh mục, bắt buộc và duy nhất.
 * @field {String[]} sourceNames - Các tên nguồn của danh mục.
 * @field {String} description - Mô tả danh mục.
 * @field {String} key - Khóa duy nhất của danh mục.
 * @field {String} slug - Đường dẫn thân thiện, duy nhất.
 * @field {String} translationKey - Khóa dùng để tra bản dịch.
 * @field {String} icon - Tên biểu tượng.
 * @field {String} image - URL hình ảnh.
 * @field {Boolean} isDeleted - Trạng thái xóa mềm, mặc định là false.
 * @field {Date} createdAt - Thời điểm tạo tự động.
 * @field {Date} updatedAt - Thời điểm cập nhật tự động.
 */
const categorySchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
    },
    sourceNames: {
      type: [String],
      default: [],
    },
    description: {
      type: String,
    },
    key: {
      type: String,
      unique: true,
    },
    slug: {
      type: String,
      unique: true,
      sparse: true,
    },
    translationKey: {
      type: String,
      default: null,
    },
    icon: {
      type: String,
      default: 'Laptop',
    },
    image: {
      type: String,
      default: null,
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

categorySchema.index({ name: 1, isDeleted: 1 });
categorySchema.index({ isDeleted: 1, _id: 1 });

const Category = mongoose.model('Category', categorySchema);

module.exports = Category;
