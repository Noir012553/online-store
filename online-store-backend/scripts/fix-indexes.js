/**
 * Sửa index MongoDB bằng cách xóa rồi tạo lại tất cả index.
 * Dùng để khắc phục E11000 duplicate key errors
 * 
 * Sử dụng: node scripts/fix-indexes.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI;

async function fixIndexes() {
    try {
        await mongoose.connect(MONGO_URI);

        const User = require('../src/models/User');

        await User.collection.dropIndexes();

        await User.syncIndexes();

        process.exit(0);
    } catch (error) {
        process.exit(1);
    }
}

fixIndexes();
