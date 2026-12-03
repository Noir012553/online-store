const mongoose = require('mongoose');

const UserContentTranslationCacheSchema = new mongoose.Schema(
  {
    entityId: {
      type: String,
      required: true,
      index: true,
      description: 'Review or Comment ID',
    },
    entityType: {
      type: String,
      enum: ['review', 'comment'],
      required: true,
      index: true,
      description: 'Type of content being translated',
    },
    targetLang: {
      type: String,
      required: true,
      index: true,
      description: 'Target language code',
    },
    originalText: {
      type: String,
      required: true,
      description: 'Original text before translation',
    },
    translatedText: {
      type: String,
      required: true,
      description: 'Translated text',
    },
    status: {
      type: String,
      enum: ['success', 'failed_rate_limit', 'failed_error', 'pending_retry'],
      default: 'success',
      index: true,
    },
    retryCount: {
      type: Number,
      default: 0,
      description: 'Number of times translation was retried',
    },
    lastErrorMessage: {
      type: String,
      default: null,
      description: 'Last error message if translation failed',
    },
    lastRetryAt: {
      type: Date,
      default: null,
      description: 'Timestamp of last retry attempt',
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    collection: 'user_content_translation_cache',
  }
);

// Mỗi nội dung chỉ có một bản dịch cho từng ngôn ngữ đích.
UserContentTranslationCacheSchema.index(
  { entityId: 1, entityType: 1, targetLang: 1 },
  { unique: true }
);

// Phục vụ lọc theo trạng thái và ngôn ngữ đích.
UserContentTranslationCacheSchema.index({ status: 1, targetLang: 1 });

// Phục vụ lọc theo loại nội dung và ngôn ngữ đích.
UserContentTranslationCacheSchema.index({ entityType: 1, targetLang: 1 });

// TTL tính từ createdAt; bản ghi tự hết hạn sau 30 ngày.
UserContentTranslationCacheSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 2592000 } // 30 ngày.
);

// Lấy bản dịch lỗi hoặc đang chờ thử lại theo ngôn ngữ và loại nội dung; mặc định tối đa 100 bản ghi.
UserContentTranslationCacheSchema.statics.getFailedTranslations = async function(targetLang, entityType = null, limit = 100) {
  const query = {
    status: { $in: ['failed_rate_limit', 'failed_error', 'pending_retry'] },
    targetLang,
  };

  if (entityType) {
    query.entityType = entityType;
  }

  return this.find(query)
    .limit(limit)
    .lean();
};

// Thống kê số bản dịch theo trạng thái và liệt kê loại nội dung tương ứng.
UserContentTranslationCacheSchema.statics.getErrorStats = async function(targetLang) {
  return this.aggregate([
    {
      $match: { targetLang, status: { $ne: 'success' } }
    },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        entityTypes: { $push: '$entityType' }
      }
    }
  ]);
};

// Thống kê cache theo trạng thái và loại nội dung của một ngôn ngữ đích.
UserContentTranslationCacheSchema.statics.getCacheStats = async function(targetLang) {
  return this.aggregate([
    {
      $match: { targetLang }
    },
    {
      $group: {
        _id: { status: '$status', entityType: '$entityType' },
        count: { $sum: 1 }
      }
    }
  ]);
};

module.exports = mongoose.model(
  'UserContentTranslationCache',
  UserContentTranslationCacheSchema
);
