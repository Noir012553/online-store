/**
 * Utility Functions - Hàm helper cho các chức năng chung
 */

const path = require('path');
const fs = require('fs');

const MAX_IMPORT_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ZIP_FILE_SIZE_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_ASSET_BYTES = 5 * 1024 * 1024;

/**
 * Kiểm tra loại file được phép upload
 * Chỉ hỗ trợ các định dạng ảnh: jpeg, jpg, png, gif, webp
 * @param {Object} file - File object từ multer
 * @param {Function} cb - Callback function
 */
const checkFileType = (file, cb) => {
  const allowedTypes = {
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
  };
  const extension = path.extname(file.originalname).toLowerCase();

  if (allowedTypes[extension] === file.mimetype) {
    return cb(null, true);
  }

  return cb(new Error('Images Only! Allowed: jpeg, jpg, png, gif, webp'));
};

/**
 * Xác thực loại và nội dung file JSON hoặc CSV trước khi nhập.
 * @param {Object} file - File upload từ multer.
 * @returns {{ format: string }} Định dạng file đã xác thực.
 * @throws {Error} Lỗi có mã `IMPORT_FILE_TYPE_MISMATCH` hoặc `IMPORT_FILE_CONTENT_INVALID`.
 */
const validateImportFile = (file) => {
  const allowedTypes = {
    '.json': ['application/json'],
    '.csv': ['text/csv', 'application/vnd.ms-excel'],
  };
  const extension = path.extname(file?.originalname || '').toLowerCase();

  if (!allowedTypes[extension]?.includes(file?.mimetype)) {
    const error = new Error('IMPORT_FILE_TYPE_MISMATCH');
    error.code = 'IMPORT_FILE_TYPE_MISMATCH';
    throw error;
  }

  if (!Buffer.isBuffer(file.buffer)
    || file.buffer.length === 0
    || file.buffer.length > MAX_IMPORT_FILE_SIZE_BYTES
    || file.buffer.includes(0)) {
    const error = new Error('IMPORT_FILE_CONTENT_INVALID');
    error.code = 'IMPORT_FILE_CONTENT_INVALID';
    throw error;
  }

  const content = file.buffer.toString('utf8').trim();
  if (!content || content.includes(String.fromCharCode(0xfffd))) {
    const error = new Error('IMPORT_FILE_CONTENT_INVALID');
    error.code = 'IMPORT_FILE_CONTENT_INVALID';
    throw error;
  }

  if (extension === '.json') {
    try {
      JSON.parse(content);
    } catch {
      const error = new Error('IMPORT_FILE_CONTENT_INVALID');
      error.code = 'IMPORT_FILE_CONTENT_INVALID';
      throw error;
    }
  } else if (content.startsWith('{') || content.startsWith('[') || !content.includes('\n')) {
    const error = new Error('IMPORT_FILE_CONTENT_INVALID');
    error.code = 'IMPORT_FILE_CONTENT_INVALID';
    throw error;
  }

  return { format: extension.slice(1) };
};

/**
 * Tạo tên file theo định dạng [vai trò]_[userId]_[timestamp].[extension].
 * @param {Object} file - File upload từ multer.
 * @param {Object} req - Request Express dùng để lấy thông tin người dùng.
 * @returns {string} Tên file mới.
 */
const generateFileName = (file, req) => {
  const ext = path.extname(file.originalname);
  const timestamp = Date.now();
  const userId = req.user?._id || 'unknown';

  let prefix = 'user';
  if (req.user) {
    if (req.user.role === 'admin' || req.user.role === 'super-admin') {
      prefix = 'admin';
    } else if (req.user.role === 'reviewer') {
      prefix = 'reviewer';
    }
  }

  return `${prefix}_${userId}_${timestamp}${ext}`;
};

/**
 * Xóa file ảnh theo đường dẫn tương đối với thư mục gốc của dự án.
 * @param {string} filePath - Đường dẫn file, thường được lưu trong cơ sở dữ liệu.
 * @returns {boolean} `true` nếu xóa thành công, ngược lại là `false`.
 */
const deleteImageFile = (filePath) => {
  if (!filePath) return false;

  try {
    const relativePath = filePath.startsWith('/') ? filePath.slice(1) : filePath;
    const fullPath = path.join(process.cwd(), relativePath);

    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
      return true;
    } else {
      return false;
    }
  } catch (error) {
    return false;
  }
};

module.exports = {
  checkFileType,
  validateImportFile,
  generateFileName,
  deleteImageFile,
  MAX_IMPORT_FILE_SIZE_BYTES,
  MAX_IMPORT_ZIP_FILE_SIZE_BYTES,
  MAX_IMAGE_ASSET_BYTES,
};
