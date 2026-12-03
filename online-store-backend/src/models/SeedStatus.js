/** Schema lưu trạng thái và tiến độ của từng giai đoạn seed. */

const mongoose = require('mongoose');

const SeedStatusSchema = new mongoose.Schema(
  {
    // Mã định danh duy nhất cho từng giai đoạn seed.
    phase: {
      type: String,
      enum: ['INITIAL_SEED', 'TIER1_PRODUCTS', 'PRODUCT_HIGHLIGHTS', 'EXCHANGE_RATE_HISTORY'],
      required: true,
      unique: true,
      index: true,
    },

    // Trạng thái seed.
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },

    // Mốc thời gian.
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    duration: {
      type: Number,
      default: 0, // mili giây
    },

    // Thống kê tiến trình.
    totalItems: {
      type: Number,
      default: 0,
    },
    processedItems: {
      type: Number,
      default: 0,
    },
    failedItems: {
      type: Number,
      default: 0,
    },

    // Theo dõi lỗi.
    lastError: {
      type: String,
      default: null,
    },
    errorCount: {
      type: Number,
      default: 0,
    },

    // Thông tin bổ sung.
    version: {
      type: String,
      default: '1.0.0',
    },
    notes: String,
  },
  {
    timestamps: true,
  }
);

SeedStatusSchema.index({ phase: 1, status: 1 });
SeedStatusSchema.index({ completedAt: -1 });

module.exports = mongoose.model('SeedStatus', SeedStatusSchema);
