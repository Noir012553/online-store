const Review = require('../models/Review');
const Product = require('../models/Product');
const translationSeederHelper = require('../services/translationSeederHelper');
const { getActiveLangCodes, getDefaultLanguage } = require('../config/languageInventory');
const { getMessage } = require('../i18n/messages');
const { CLI_SYMBOLS } = require('../utils/cliSymbols');
const { ABOUT_MEDIA } = require('../config/aboutMedia');
const { seedAboutReviewers } = require('./aboutMediaSeeder');

/**
 * Tạo đánh giá mẫu cho từng sản phẩm và cập nhật điểm đánh giá.
 * @param {Array} products Danh sách sản phẩm.
 * @param {Object} [options] Tùy chọn dịch testimonial và tạo ảnh đại diện.
 * @param {boolean} [options.skipTranslate=false] Bỏ qua dịch đánh giá.
 * @param {boolean} [options.skipReviewerAvatars=false] Bỏ qua tạo ảnh đại diện.
 */
const seedReviews = async (products, { skipTranslate = false, skipReviewerAvatars = false } = {}) => {
  if (!Array.isArray(products) || products.length === 0) {
    throw new Error('Cannot seed reviews without products');
  }

  const reviews = [];
  const ratings = [3, 4, 4.5, 5, 3.5];
  const testimonialComments = [
    'Excellent product quality, fast shipping and great customer service. Will come back again!',
    'Laptop matches the description perfectly, very reasonable price. Thank you for finding the perfect laptop.',
    'Very satisfied with product quality and after-sales service. Professional consultation team.',
    'Bought laptops twice here, always very pleased. Competitive pricing with guaranteed quality.',
    '0% installment support is great, I got the laptop of my dreams without financial worries.',
    'Full official warranty, excellent technical support. This is a trustworthy place to buy laptops.',
    'As a student, LaptopStore helped me get a great laptop at an affordable price.',
    'In-depth consultation, 24/7 support, LaptopStore is truly a trusted address for tech enthusiasts.',
  ];
  let reviewerAssets = [];
  if (!skipReviewerAvatars) {
    try {
      reviewerAssets = await seedAboutReviewers();
    } catch (error) {
      console.warn(`${CLI_SYMBOLS.warning} Reviewer avatar assets unavailable; reviews will use initials: ${error.message}`);
    }
  }
  const testimonialReviewers = ABOUT_MEDIA.reviewers.map((reviewer, index) => ({
    ...reviewer,
    asset: reviewerAssets[index],
    avatar: reviewerAssets[index]?.publicUrl || null,
    comment: testimonialComments[index],
  }));

  for (let i = 0; i < products.length; i++) {
    const productIdx = i % products.length;
    const reviewerIdx = i % testimonialReviewers.length;
    const reviewer = testimonialReviewers[reviewerIdx];

    reviews.push({
      kind: 'testimonial',
      isSeeded: true,
      isActive: true,
      name: reviewer.name,
      avatar: reviewer.avatar,
      avatarPublicId: null,
      avatarAsset: reviewer.asset,
      product: products[productIdx]._id,
      user: null,
      rating: ratings[i % ratings.length],
      comment: reviewer.comment,
      role: Object.fromEntries(
        getActiveLangCodes().map(lang => [
          lang,
          getMessage(lang.toUpperCase(), 'review.verifiedCustomer')
        ])
      ),
    });
  }

  await Review.bulkWrite(reviews.map(review => ({
    updateOne: {
      filter: { kind: 'testimonial', isSeeded: true, product: review.product },
      update: { $setOnInsert: review },
      upsert: true,
    },
  })), { ordered: false });
  const createdReviews = await Review.find({
    kind: 'testimonial',
    isSeeded: true,
    product: { $in: products.map(({ _id }) => _id) },
  }).lean();

  console.log(`\n[Step 1/2] Updating product ratings using Aggregation Pipeline...`);
  console.time(`${CLI_SYMBOLS.duration} Bulk rating update`);

  let ratingStats = [];
  try {
    ratingStats = await Review.aggregate([
      { $match: { kind: 'customer_review', isActive: true, isDeleted: false } },
      { $group: {
        _id: '$product',
        avgRating: { $avg: '$rating' },
        reviewCount: { $sum: 1 },
        reviewIds: { $push: '$_id' },
      }},
    ]);

    console.log(`${CLI_SYMBOLS.chart} Calculated ratings for ${ratingStats.length} products`);

    const statsByProduct = new Map(ratingStats.map(stat => [String(stat._id), stat]));
    const bulkOps = products.map(product => {
      const stat = statsByProduct.get(String(product._id));
      return {
        updateOne: {
          filter: { _id: product._id },
          update: {
            $set: {
              rating: Number((stat?.avgRating || 0).toFixed(1)),
              numReviews: stat?.reviewCount || 0,
              reviews: stat?.reviewIds || [],
            },
          },
        },
      };
    });

    if (bulkOps.length > 0) {
      const updateResult = await Product.bulkWrite(bulkOps);
      console.log(`${CLI_SYMBOLS.success} Updated ${updateResult.modifiedCount} products with ratings`);
    }

    console.timeEnd(`${CLI_SYMBOLS.duration} Bulk rating update`);
  } catch (error) {
    console.error(`${CLI_SYMBOLS.error} Error during aggregation-based rating update:`, error.message);
    throw error;
  }

  if (skipTranslate) {
    console.log(`${CLI_SYMBOLS.skip} Review translation skipped`);
  } else {
    console.log(`\n[Step 2/2] Starting automatic translation of ${createdReviews.length} reviews to supported languages...`);
    console.time(`${CLI_SYMBOLS.duration} Batch review translation`);

    try {
      const { getActiveLangCodes, getDefaultLanguage } = require('../config/languageInventory');
      const defaultLang = getDefaultLanguage().code;
      const targetLangs = getActiveLangCodes().filter(l => l !== defaultLang);
      await translationSeederHelper.translateReviewsBatch(createdReviews, targetLangs);
    } catch (translationError) {
      console.warn(
        `${CLI_SYMBOLS.warning} Review translation failed (non-blocking): ${translationError.message}`
      );
      console.log(`${CLI_SYMBOLS.idea} Translations can be added manually later via translation API`);
    }

    console.timeEnd(`${CLI_SYMBOLS.duration} Batch review translation`);
  }
  console.log(`\n${CLI_SYMBOLS.chartUp} REVIEW SEEDING COMPLETE:\n   ${CLI_SYMBOLS.bullet} Reviews created: ${createdReviews.length}\n   ${CLI_SYMBOLS.bullet} Products rated: ${ratingStats.length}`);

  return createdReviews;
};

module.exports = seedReviews;
