/**
 * Controller quản lý đánh giá sản phẩm
 * Xử lý tạo, đọc, cập nhật và xóa đánh giá; hỗ trợ phân trang, tìm kiếm và cập nhật điểm sản phẩm.
 * Mỗi người dùng chỉ có một đánh giá chưa xóa cho mỗi sản phẩm; hỗ trợ xóa mềm và xóa cứng.
 */
const asyncHandler = require('express-async-handler');
const Review = require('../models/Review');
const Product = require('../models/Product');
const UserContentTranslationCache = require('../models/UserContentTranslationCache');
const { withTimeout } = require('../utils/mongooseUtils');
const { getMessage } = require('../i18n/messages');
const { validateR2AssetReference, deleteR2Assets } = require('../services/r2AssetService');

const { getActiveLangCodes, getDefaultLanguage, isSupportedLanguage } = require('../config/languageInventory');

const parseAssetReference = value => {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const reserveReviewAvatar = async body => {
  const asset = parseAssetReference(body.avatarAsset);
  if (!asset) return null;
  return validateR2AssetReference(asset);
};

/**
 * Lấy danh sách đánh giá sản phẩm có phân trang và tìm kiếm.
 * @route GET /api/products/:productId/reviews?lang=<locale>
 * @access Public
 *
 * Ngôn ngữ động: bộ điều khiển chọn nội dung role theo tham số lang.
 * - Giao diện gửi mã ngôn ngữ được hỗ trợ qua ?lang=<locale>.
 * - Máy chủ lấy role từ trường theo ngôn ngữ, ví dụ role.vi hoặc role.en.
 * - Nếu ngôn ngữ không được hỗ trợ hoặc thiếu bản dịch, dùng ngôn ngữ mặc định.
 * - Giao diện cần thêm locale vào danh sách phụ thuộc của useEffect để tải lại khi đổi ngôn ngữ.
 */
const cleanupReviewAvatar = async asset => {
  if (asset?.storageProvider !== 'r2') return { deleted: false, skipped: true };
  return deleteR2Assets([asset]);
};

const refreshProductReviewStats = async productId => {
  const stats = await Review.aggregate([
    { $match: { product: productId, kind: 'customer_review', isActive: true, isDeleted: false } },
    {
      $group: {
        _id: null,
        avgRating: { $avg: '$rating' },
        count: { $sum: 1 },
        reviewIds: { $push: '$_id' },
      },
    },
  ]);

  await Product.updateOne(
    { _id: productId },
    {
      $set: {
        rating: Number((stats[0]?.avgRating || 0).toFixed(1)),
        numReviews: stats[0]?.count || 0,
        reviews: stats[0]?.reviewIds || [],
      },
    },
  );
};

const getProductReviews = asyncHandler(async (req, res) => {
  try {
    const defaultLang = getDefaultLanguage();
    const requestedLang = (req.query.lang || defaultLang.code).toLowerCase();
    const lang = isSupportedLanguage(requestedLang) ? requestedLang : defaultLang.code;
    const pageSize = parseInt(req.query.pageSize) || 10;
    const page = parseInt(req.query.pageNumber) || 1;
    const keyword = req.query.keyword
      ? {
          comment: { $regex: req.query.keyword, $options: 'i' },
        }
      : {};
    const publishedProduct = await withTimeout(
      Product.exists({ _id: req.params.productId, isDeleted: false, isPublished: true }),
      8000
    );
    if (!publishedProduct) {
      res.status(404);
      throw new Error(getMessage(lang, 'admin-controllers-messages.product_not_found'));
    }

    const reviewFilter = {
      ...keyword,
      product: req.params.productId,
      kind: 'customer_review',
      isActive: true,
      isDeleted: false,
    };
    const count = await withTimeout(
      Review.countDocuments(reviewFilter),
      8000
    );
    const reviews = await withTimeout(
      Review.find(reviewFilter)
        .populate('user', 'name')
        .limit(pageSize)
        .skip(pageSize * (page - 1))
        .lean(),
      8000
    );
    const localizedReviews = reviews.map(review => ({
      ...review,
      role: review.role?.[lang] || review.role?.[defaultLang.code] || '',
    }));

    res.json({ reviews: localizedReviews, page, pages: Math.ceil(count / pageSize), totalReviews: count });
  } catch (error) {
    throw error;
  }
});

/**
 * Tạo đánh giá sản phẩm mới (Người dùng đăng nhập)
 * Mỗi người dùng chỉ có thể tạo một đánh giá chưa xóa cho mỗi sản phẩm.
 * Tự động cập nhật điểm trung bình và số lượt đánh giá của sản phẩm.
 * @route POST /api/products/:productId/reviews
 * @access Private
 */
const createProductReview = asyncHandler(async (req, res) => {
  const defaultLang = getDefaultLanguage();
  const lang = (req.query.lang || req.lang || defaultLang.code).toLowerCase();
  const { rating, comment } = req.body;
  const reviewAvatar = await reserveReviewAvatar(req.body);

  const product = await Product.findOne({
    _id: req.params.productId,
    isDeleted: false,
    isPublished: true,
  });

  if (product) {
    const alreadyReviewed = await Review.findOne({
      product: req.params.productId,
      user: req.user._id,
      kind: 'customer_review',
      isDeleted: false,
    });

    if (alreadyReviewed) {
      res.status(400);
      throw new Error(getMessage(lang, 'admin-controllers-messages.product_reviewed_by_user'));
    }

    // Dùng name của người dùng; nếu thiếu thì dùng username.
    const reviewerName = req.user.name || req.user.username;

    const review = new Review({
      kind: 'customer_review',
      isActive: true,
      name: reviewerName,
      rating: Number(rating),
      comment,
      avatar: reviewAvatar?.publicUrl || null,
      avatarPublicId: null,
      avatarAsset: reviewAvatar,
      user: req.user._id,
      product: req.params.productId,
    });

    const createdReview = await review.save();

    await refreshProductReviewStats(product._id);
    res.status(201).json(createdReview);
  } else {
    res.status(404);
    throw new Error(getMessage(lang, 'admin-controllers-messages.product_not_found'));
  }
});

/**
 * Cập nhật đánh giá sản phẩm
 * Chỉ người dùng đã viết đánh giá mới được cập nhật
 * Tự động cập nhật điểm trung bình và số lượt đánh giá của sản phẩm.
 * @route PUT /api/reviews/:id
 * @access Private
 */
const updateReview = asyncHandler(async (req, res) => {
  const defaultLang = getDefaultLanguage();
  const lang = (req.query.lang || req.lang || defaultLang.code).toLowerCase();
  const { rating, comment } = req.body;
  const reviewAvatar = await reserveReviewAvatar(req.body);

  const review = await Review.findOne({
    _id: req.params.id,
    user: req.user._id,
    kind: 'customer_review',
    isActive: true,
    isDeleted: false,
  });

  if (review) {
    review.rating = rating || review.rating;
    review.comment = comment || review.comment;

    const previousAvatarAsset = review.avatarAsset?.toObject
      ? review.avatarAsset.toObject()
      : review.avatarAsset;
    if (reviewAvatar) {
      review.avatar = reviewAvatar.publicUrl;
      review.avatarPublicId = null;
      review.avatarAsset = reviewAvatar;
    }

    const updatedReview = await review.save();
    if (reviewAvatar
      && previousAvatarAsset?.storageProvider === 'r2'
      && previousAvatarAsset.storageKey !== reviewAvatar.storageKey) {
      await cleanupReviewAvatar(previousAvatarAsset).catch(error => {
        console.warn('[REVIEW_UPDATE] Failed to clean up previous avatar:', error.message);
      });
    }

    await refreshProductReviewStats(updatedReview.product);

    res.json(updatedReview);
  } else {
    res.status(404);
    throw new Error(getMessage(lang, 'admin-controllers-messages.review_not_found_unauthorized'));
  }
});

/**
 * Xóa mềm đánh giá (chỉ admin).
 * Xóa file avatar nếu có nhưng giữ lại bản ghi trong cơ sở dữ liệu.
 * Tự động cập nhật điểm trung bình và số lượt đánh giá của sản phẩm.
 * @route DELETE /api/reviews/:id
 * @access Private/Admin
 */
const deleteReview = asyncHandler(async (req, res) => {
  const defaultLang = getDefaultLanguage();
  const lang = (req.query.lang || req.lang || defaultLang.code).toLowerCase();
  const review = await Review.findById(req.params.id);

  if (review) {
    if (review.avatar) {
      await cleanupReviewAvatar(review.avatarAsset);
    }

    review.isDeleted = true;
    await review.save();

    if (review.kind === 'customer_review' && review.product) {
      await refreshProductReviewStats(review.product);
    }

    res.json({ message: getMessage(lang, 'admin-controllers-messages.review_removed') });
  } else {
    res.status(404);
    throw new Error(getMessage(lang, 'admin-controllers-messages.review_not_found'));
  }
});

/**
 * Xóa cứng đánh giá (chỉ super admin).
 * Xóa vĩnh viễn khỏi cơ sở dữ liệu và xóa file avatar nếu có.
 * Tự động cập nhật điểm trung bình và số lượt đánh giá của sản phẩm.
 * @route DELETE /api/reviews/:id/hard
 * @access Private/SuperAdmin
 */
const getAdminReviews = asyncHandler(async (req, res) => {
  const { kind, status = 'active', keyword = '' } = req.query;
  if (!['customer_review', 'testimonial'].includes(kind)) {
    res.status(400);
    throw new Error('review_kind_invalid');
  }
  if (!['active', 'inactive', 'deleted'].includes(status)) {
    res.status(400);
    throw new Error('review_status_invalid');
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 10));
  const query = { kind };

  if (status === 'deleted') {
    query.isDeleted = true;
  } else {
    query.isDeleted = false;
    query.isActive = status === 'inactive' ? false : true;
  }

  const normalizedKeyword = String(keyword).trim();
  if (normalizedKeyword) {
    const escapedKeyword = normalizedKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.$or = [
      { name: { $regex: escapedKeyword, $options: 'i' } },
      { comment: { $regex: escapedKeyword, $options: 'i' } },
    ];
  }

  const [reviews, total] = await Promise.all([
    Review.find(query)
      .populate('user', 'name email')
      .populate('product', 'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Review.countDocuments(query),
  ]);

  res.json({ reviews, total, pages: Math.ceil(total / pageSize), page });
});

const validateReviewFields = (body = {}, includeName) => {
  const { name, rating, comment, avatar } = body;
  const normalizedName = typeof name === 'string' ? name.trim() : '';
  const normalizedComment = typeof comment === 'string' ? comment.trim() : '';
  const normalizedRating = Number(rating);

  if (includeName && !normalizedName) throw new Error('review_name_required');
  if (!Number.isFinite(normalizedRating) || normalizedRating < 1 || normalizedRating > 5) {
    throw new Error('review_rating_invalid');
  }
  if (!normalizedComment) throw new Error('review_comment_required');

  let normalizedAvatar = null;
  if (avatar) {
    try {
      const parsedAvatar = new URL(avatar);
      if (parsedAvatar.protocol !== 'http:' && parsedAvatar.protocol !== 'https:') {
        throw new Error('invalid_protocol');
      }
      normalizedAvatar = parsedAvatar.toString();
    } catch {
      throw new Error('review_avatar_invalid');
    }
  }

  return { name: normalizedName, rating: normalizedRating, comment: normalizedComment, avatar: normalizedAvatar };
};

const createAdminTestimonial = asyncHandler(async (req, res) => {
  const fields = validateReviewFields(req.body, true);
  const testimonial = await Review.create({
    ...fields,
    kind: 'testimonial',
    user: null,
    product: null,
    isActive: true,
  });
  res.status(201).json({ review: testimonial });
});

const updateAdminReview = asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review || review.isDeleted) {
    res.status(404);
    throw new Error('review_not_found');
  }

  const fields = validateReviewFields(req.body, review.kind === 'testimonial');
  const testimonialCommentChanged = review.kind === 'testimonial' && review.comment !== fields.comment;
  review.rating = fields.rating;
  review.comment = fields.comment;

  if (review.kind === 'testimonial') {
    review.name = fields.name;
    review.avatar = fields.avatar;
    review.avatarAsset = null;
    review.avatarPublicId = null;
  }

  await review.save();
  if (testimonialCommentChanged) {
    await UserContentTranslationCache.deleteMany({ entityId: String(review._id), entityType: 'review' });
  }
  if (review.kind === 'customer_review' && review.product) {
    await refreshProductReviewStats(review.product);
  }
  res.json({ review });
});

const setReviewActive = asyncHandler(async (req, res) => {
  if (typeof req.body?.isActive !== 'boolean') {
    res.status(400);
    throw new Error('review_active_invalid');
  }

  const review = await Review.findOneAndUpdate(
    { _id: req.params.id, isDeleted: false },
    { $set: { isActive: req.body.isActive } },
    { new: true, runValidators: true },
  );
  if (!review) {
    res.status(404);
    throw new Error('review_not_found');
  }

  if (review.kind === 'customer_review' && review.product) {
    await refreshProductReviewStats(review.product);
  }
  res.json({ review });
});

const restoreAdminReview = asyncHandler(async (req, res) => {
  const review = await Review.findOneAndUpdate(
    { _id: req.params.id, isDeleted: true },
    { $set: { isDeleted: false } },
    { new: true, runValidators: true },
  );
  if (!review) {
    res.status(404);
    throw new Error('review_not_found');
  }

  if (review.kind === 'customer_review' && review.product) {
    await refreshProductReviewStats(review.product);
  }
  res.json({ review });
});

const deleteAdminReview = asyncHandler(async (req, res) => {
  const review = await Review.findOneAndUpdate(
    { _id: req.params.id, isDeleted: false },
    { $set: { isDeleted: true } },
    { new: true },
  );
  if (!review) {
    res.status(404);
    throw new Error('review_not_found');
  }

  if (review.kind === 'customer_review' && review.product) {
    await refreshProductReviewStats(review.product);
  }
  res.json({ review });
});

const hardDeleteReview = asyncHandler(async (req, res) => {
  const defaultLang = getDefaultLanguage();
  const lang = (req.query.lang || req.lang || defaultLang.code).toLowerCase();
  const review = await Review.findById(req.params.id);

  if (!review) {
    res.status(404);
    throw new Error(getMessage(lang, 'admin-controllers-messages.review_not_found'));
  }

  if (review.avatarAsset) {
    await cleanupReviewAvatar(review.avatarAsset);
  }

  await review.deleteOne();

  if (review.kind === 'customer_review' && review.product) {
    await refreshProductReviewStats(review.product);
  }

  res.json({ message: getMessage(lang, 'admin-controllers-messages.review_permanently_removed') });
});

module.exports = {
  getProductReviews,
  createProductReview,
  updateReview,
  deleteReview,
  hardDeleteReview,
  getAdminReviews,
  createAdminTestimonial,
  updateAdminReview,
  setReviewActive,
  deleteAdminReview,
  restoreAdminReview,
};
