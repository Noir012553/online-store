/**
 * Controller quản lý đánh giá sản phẩm
 * Xử lý tạo, đọc, cập nhật và xóa đánh giá; hỗ trợ phân trang, tìm kiếm và cập nhật điểm sản phẩm.
 * Mỗi người dùng chỉ có một đánh giá chưa xóa cho mỗi sản phẩm; hỗ trợ xóa mềm và xóa cứng.
 */
const asyncHandler = require('express-async-handler');
const Review = require('../models/Review');
const Product = require('../models/Product');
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

    const count = await withTimeout(
      Review.countDocuments({ ...keyword, product: req.params.productId, isDeleted: false }),
      8000
    );
    const reviews = await withTimeout(
      Review.find({ ...keyword, product: req.params.productId, isDeleted: false })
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
    const alreadyReviewed = await Review.findOne({ product: req.params.productId, user: req.user._id, isDeleted: false });

    if (alreadyReviewed) {
      res.status(400);
      throw new Error(getMessage(lang, 'admin-controllers-messages.product_reviewed_by_user'));
    }

    // Dùng name của người dùng; nếu thiếu thì dùng username.
    const reviewerName = req.user.name || req.user.username;

    const review = new Review({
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

    const ratingStats = await Review.aggregate([
      { $match: { product: product._id, isDeleted: false } },
      {
        $group: {
          _id: null,
          avgRating: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]);

    product.numReviews = ratingStats[0]?.count || 0;
    product.rating = ratingStats[0]?.avgRating || 0;

    await product.save();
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

  const review = await Review.findOne({ _id: req.params.id, user: req.user._id, isDeleted: false });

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

    const product = await Product.findById(updatedReview.product);

    const ratingStats = await Review.aggregate([
      { $match: { product: product._id, isDeleted: false } },
      {
        $group: {
          _id: null,
          avgRating: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]);

    product.numReviews = ratingStats[0]?.count || 0;
    product.rating = ratingStats[0]?.avgRating || 0;
    await product.save();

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

    const product = await Product.findById(review.product);

    const ratingStats = await Review.aggregate([
      { $match: { product: product._id, isDeleted: false } },
      {
        $group: {
          _id: null,
          avgRating: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]);

    product.numReviews = ratingStats[0]?.count || 0;
    product.rating = ratingStats[0]?.avgRating || 0;
    await product.save();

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

  const product = await Product.findById(review.product);

  const ratingStats = await Review.aggregate([
    { $match: { product: product._id, isDeleted: false } },
    {
      $group: {
        _id: null,
        avgRating: { $avg: '$rating' },
        count: { $sum: 1 },
      },
    },
  ]);

  product.numReviews = ratingStats[0]?.count || 0;
  product.rating = ratingStats[0]?.avgRating || 0;
  await product.save();

  res.json({ message: getMessage(lang, 'admin-controllers-messages.review_permanently_removed') });
});

module.exports = {
  getProductReviews,
  createProductReview,
  updateReview,
  deleteReview,
  hardDeleteReview,
};
