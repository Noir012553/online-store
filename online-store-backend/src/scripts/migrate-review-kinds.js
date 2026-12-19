require('dotenv').config();
const mongoose = require('mongoose');
const { connectMongo } = require('../config/mongoConnection');
const Review = require('../models/Review');
const Product = require('../models/Product');

const apply = process.argv.includes('--apply');
const confirmed = process.argv.includes('--confirm=review-kind-migration');
const testimonialNames = [
  'Reviewer One',
  'Reviewer Two',
  'Reviewer Three',
  'Reviewer Four',
  'Reviewer Five',
  'Reviewer Six',
  'Reviewer Seven',
  'Reviewer Eight',
];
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
const testimonialSignatures = testimonialNames.map((name, index) => ({ name, comment: testimonialComments[index] }));

const main = async () => {
  if (apply && !confirmed) {
    throw new Error('Applying changes requires --confirm=review-kind-migration');
  }
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI environment variable is not set');

  await connectMongo();
  try {
    const missingKind = await Review.countDocuments({ kind: { $exists: false } });
    const sampleFilter = {
      kind: { $exists: false },
      user: null,
      $or: testimonialSignatures,
    };
    const sampleCount = await Review.countDocuments(sampleFilter);
    const report = {
      mode: apply ? 'apply' : 'dry-run',
      missingKind,
      matchingSeededTestimonials: sampleCount,
      unmatchedLegacyReviews: missingKind - sampleCount,
    };

    console.log(JSON.stringify(report, null, 2));
    if (!apply) return;

    const testimonialResult = await Review.updateMany(sampleFilter, {
      $set: { kind: 'testimonial', isSeeded: true, isActive: true, user: null },
    });
    const customerResult = await Review.updateMany(
      { kind: { $exists: false } },
      { $set: { kind: 'customer_review', isSeeded: false, isActive: true } },
    );

    const ratingStats = await Review.aggregate([
      { $match: { kind: 'customer_review', isActive: true, isDeleted: false } },
      {
        $group: {
          _id: '$product',
          avgRating: { $avg: '$rating' },
          reviewCount: { $sum: 1 },
          reviewIds: { $push: '$_id' },
        },
      },
    ]);
    const statsByProduct = new Map(ratingStats.map(stat => [String(stat._id), stat]));
    const products = await Product.find({ isDeleted: false }).select('_id').lean();
    const productResult = await Product.bulkWrite(products.map(product => {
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
    }), { ordered: false });

    console.log(JSON.stringify({
      classifiedAsTestimonials: testimonialResult.modifiedCount,
      classifiedAsCustomerReviews: customerResult.modifiedCount,
      productsRecalculated: productResult.modifiedCount,
    }, null, 2));
  } finally {
    await mongoose.connection.close();
  }
};

main().catch(error => {
  console.error(error.message || String(error));
  process.exitCode = 1;
});
