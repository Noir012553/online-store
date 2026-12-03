require('dotenv').config();
const mongoose = require('mongoose');
const StaticTranslation = require('../models/StaticTranslation');
const seedTranslations = require('./translationSeeder');

const main = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    // Thay toàn bộ dữ liệu trong collection bằng bản dịch hiện có trong locale.
    const deleteResult = await StaticTranslation.deleteMany({});

    const results = await seedTranslations();

    process.exit(0);
  } catch (error) {
    process.exit(1);
  }
};

main();
