const chai = require('chai');
const expect = chai.expect;
const sinon = require('sinon');
const mongoose = require('mongoose');
const Review = require('../models/Review');
const Product = require('../models/Product');
const aboutMediaSeeder = require('../seeds/aboutMediaSeeder');
const reviewSeederPath = require.resolve('../seeds/reviewSeeder');
const loadReviewSeeder = () => {
  delete require.cache[reviewSeederPath];
  return require('../seeds/reviewSeeder');
};

describe('Review seeder', () => {
  let sandbox;
  let seedReviews;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(Review, 'bulkWrite').resolves({ upsertedCount: 1 });
    sandbox.stub(Review, 'find').returns({ lean: async () => [] });
    sandbox.stub(Review, 'aggregate').resolves([]);
    sandbox.stub(Product, 'bulkWrite').resolves({ modifiedCount: 0 });
  });

  afterEach(() => {
    sandbox.restore();
    delete require.cache[reviewSeederPath];
  });

  it('continues with empty avatars when remote avatar fetching fails', async () => {
    const fetchReviewerAssets = sandbox.stub(aboutMediaSeeder, 'seedAboutReviewers')
      .rejects(new TypeError('fetch failed'));
    seedReviews = loadReviewSeeder();
    const products = [{ _id: new mongoose.Types.ObjectId() }];

    await seedReviews(products, { skipTranslate: true });

    sinon.assert.callOrder(fetchReviewerAssets, Review.bulkWrite);
    const seededReview = Review.bulkWrite.firstCall.args[0][0].updateOne.update.$setOnInsert;
    expect(seededReview.kind).to.equal('testimonial');
    expect(seededReview.isSeeded).to.equal(true);
    expect(seededReview.user).to.equal(null);
    expect(seededReview.avatar).to.equal(null);
  });

  it('skips reviewer avatar requests when requested', async () => {
    const fetchReviewerAssets = sandbox.stub(aboutMediaSeeder, 'seedAboutReviewers');
    seedReviews = loadReviewSeeder();
    const products = [{ _id: new mongoose.Types.ObjectId() }];

    await seedReviews(products, { skipTranslate: true, skipReviewerAvatars: true });

    sinon.assert.notCalled(fetchReviewerAssets);
    const seededReview = Review.bulkWrite.firstCall.args[0][0].updateOne.update.$setOnInsert;
    expect(seededReview.avatar).to.equal(null);
  });
});
