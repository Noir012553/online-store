/**
 * Bộ quản lý adapter nhập dữ liệu.
 * Tập trung khởi tạo và tra cứu các adapter nhập dữ liệu.
 *
 * Cách dùng:
 * const manager = new ImportAdapterManager();
 * manager.register(new JSONAdapter());
 * manager.register(new CSVAdapter());
 * 
 * const adapter = manager.getAdapter('csv');
 * const products = await adapter.parse(csvData);
 */

const JSONAdapter = require('./JSONAdapter');
const CSVAdapter = require('./CSVAdapter');

class ImportAdapterManager {
  constructor(config = {}) {
    this.adapters = new Map();
    this.initDefaultAdapters(config);
  }

  /**
   * Khởi tạo các adapter mặc định.
   */
  initDefaultAdapters(config = {}) {
    this.register(new JSONAdapter(config));
    this.register(new CSVAdapter(config));
  }

  /**
   * Đăng ký adapter mới.
   * @param {BaseImportAdapter} adapter
   */
  register(adapter) {
    if (!adapter.supports || !adapter.parse || !adapter.validate) {
      throw new Error('Adapter phải implement: supports(), parse(), validate()');
    }

    const key = adapter.name.toLowerCase();
    this.adapters.set(key, adapter);

    // Cho phép tra cứu adapter trực tiếp bằng các định dạng được hỗ trợ.
    adapter.supportedFormats.forEach(format => {
      this.adapters.set(format.toLowerCase(), adapter);
    });

    console.log(`[AdapterManager] Registered: ${adapter.name}`);
  }

  /**
   * Lấy adapter theo tên hoặc định dạng.
   * @param {String} nameOrFormat - Tên adapter hoặc định dạng (json, csv, v.v.).
   * @returns {BaseImportAdapter|null}
   */
  getAdapter(nameOrFormat) {
    const key = nameOrFormat.toLowerCase();
    return this.adapters.get(key) || null;
  }

  /**
   * Kiểm tra định dạng có được hỗ trợ không.
   * @param {String} format - Định dạng cần kiểm tra.
   * @returns {Boolean}
   */
  supports(format) {
    return this.adapters.has(format.toLowerCase());
  }

  /**
   * Lấy danh sách định dạng được hỗ trợ.
   * @returns {Array<String>} Danh sách định dạng.
   */
  getSupportedFormats() {
    const formats = new Set();
    this.adapters.forEach(adapter => {
      adapter.supportedFormats.forEach(format => {
        formats.add(format.toLowerCase());
      });
    });
    return Array.from(formats).sort();
  }

  /**
   * Lấy danh sách adapter không trùng lặp.
   * @returns {Array} Danh sách thông tin adapter.
   */
  listAdapters() {
    const listed = new Set();
    const adapters = [];
    
    this.adapters.forEach((adapter, key) => {
      const adapterKey = adapter.name.toLowerCase();
      if (!listed.has(adapterKey)) {
        adapters.push(adapter.getInfo());
        listed.add(adapterKey);
      }
    });

    return adapters;
  }

  /**
   * Phân tích dữ liệu bằng adapter tương ứng với định dạng được truyền vào.
   * @param {String|Object} data - Dữ liệu đầu vào.
   * @param {String} format - Định dạng dữ liệu (json, csv, v.v.).
   * @returns {Promise<Array>} Danh sách sản phẩm đã phân tích.
   */
  async parse(data, format) {
    const adapter = this.getAdapter(format);
    if (!adapter) {
      throw new Error(`Format không được hỗ trợ: ${format}. Supported: ${this.getSupportedFormats().join(', ')}`);
    }

    return adapter.parse(data);
  }

  /**
   * Kiểm tra dữ liệu bằng adapter tương ứng.
   * @param {Array} products - Danh sách sản phẩm cần kiểm tra.
   * @param {String} format - Định dạng dữ liệu.
   * @returns {Promise<Object>} Kết quả kiểm tra.
   */
  async validate(products, format, options = {}) {
    const adapter = this.getAdapter(format);
    if (!adapter) {
      throw new Error(`Format không được hỗ trợ: ${format}`);
    }

    return adapter.validate(products, options);
  }

  /**
   * Lấy template cho định dạng dữ liệu.
   * @param {String} format - Định dạng dữ liệu.
   * @returns {String} Template dữ liệu.
   */
  getTemplate(format) {
    const adapter = this.getAdapter(format);
    if (!adapter) {
      throw new Error(`Format không được hỗ trợ: ${format}`);
    }

    // Adapter không hỗ trợ template sẽ dùng thông báo mặc định bên dưới.
    if (adapter.getTemplate) {
      return adapter.getTemplate();
    }

    return `Template không có sẵn cho format: ${format}`;
  }
}

// Export class để mỗi nơi có thể khởi tạo manager với cấu hình riêng.
module.exports = ImportAdapterManager;
