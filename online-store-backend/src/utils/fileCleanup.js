const fs = require('fs');
const path = require('path');
const { CLI_SYMBOLS } = require('./cliSymbols');

/**
 * Xóa file trong thư mục uploads nếu file tồn tại.
 * @param {string} filePath Đường dẫn tương đối từ thư mục dự án, ví dụ `uploads/users/filename.jpg`.
 * @returns {Promise<boolean>} `true` nếu đã xóa hoặc file không tồn tại; `false` nếu không thể xóa.
 */
const deleteOldFile = async (filePath) => {
  if (!filePath) return true;

  try {
    const absolutePath = path.resolve(process.cwd(), filePath);
    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    const relativePath = path.relative(uploadsDir, absolutePath);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      console.warn(`${CLI_SYMBOLS.warning} File deletion blocked: ${filePath} is outside uploads directory`);
      return false;
    }

    await fs.promises.unlink(absolutePath);
    console.log(`${CLI_SYMBOLS.check} Deleted old file: ${filePath}`);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    console.error(`${CLI_SYMBOLS.error} Error deleting file ${filePath}:`, error.message);
    return false;
  }
};

module.exports = {
  deleteOldFile,
};
