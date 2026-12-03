/**
 * Adapter nhập dữ liệu JSON.
 * Phân tích sản phẩm từ định dạng JSON.
 */

const BaseImportAdapter = require('./BaseImportAdapter');
const { validateProductArray } = require('../productImportValidator');

class JSONAdapter extends BaseImportAdapter {
  constructor(config = {}) {
    super(config);
    this.name = 'JSONAdapter';
    this.supportedFormats = ['json'];
    this.description = 'Import products from JSON format';
  }

  /**
   * Phân tích chuỗi JSON hoặc đối tượng JSON.
   * @param {String|Object|Array} data - Dữ liệu JSON thô.
   * @returns {Promise<Array>} Danh sách sản phẩm đã phân tích.
   */
  async parse(data) {
    try {
      let parsed;

      if (typeof data === 'string') {
        parsed = JSON.parse(data);
      } else if (typeof data === 'object') {
        parsed = data;
      } else {
        const error = new Error('IMPORT_JSON_CONTENT_INVALID');
        error.code = 'IMPORT_JSON_CONTENT_INVALID';
        throw error;
      }

      const products = Array.isArray(parsed) ? parsed : parsed.products;

      if (!Array.isArray(products)) {
        const error = new Error('IMPORT_JSON_CONTENT_INVALID');
        error.code = 'IMPORT_JSON_CONTENT_INVALID';
        throw error;
      }

      return products.map((product) => this.normalizeFieldNames(product));
    } catch (error) {
      if (error.code) throw error;

      const parseError = new Error('IMPORT_JSON_PARSE_FAILED');
      parseError.code = 'IMPORT_JSON_PARSE_FAILED';
      throw parseError;
    }
  }

  /**
   * Kiểm tra danh sách sản phẩm JSON.
   * @param {Array} products - Danh sách sản phẩm cần kiểm tra.
   * @returns {Promise<Object>} Kết quả kiểm tra.
   */
  async validate(products, options = {}) {
    return validateProductArray(products, options);
  }

  /**
   * Lấy template JSON để tham khảo khi nhập dữ liệu.
   * @returns {String} Template JSON dưới dạng chuỗi.
   */
  getTemplate() {
    const template = [
      {
        name: "Razer Viper V3 Pro Gaming Mouse",
        brand: "Razer",
        price: 4990000,
        baseCurrencyCode: "VND",
        originalPrice: 5990000,
        category: "Mouse",
        countInStock: 50,
        image: "https://example.com/img.jpg",
        images: ["https://example.com/img1.jpg", "https://example.com/img2.jpg"],
        description: "Professional gaming mouse with high precision",
        specs: {
          connection: "Wireless",
          weight: "54g",
          maxDPI: 30000,
          pollRate: 8000,
          buttons: 8
        },
        featured: true,
        deal: {
          discount: 15,
          endTime: "2026-12-31"
        }
      },
      {
        name: "Keychron K3 Pro Mechanical Keyboard",
        brand: "Keychron",
        price: 3990000,
        baseCurrencyCode: "VND",
        originalPrice: 4990000,
        category: "Keyboard",
        countInStock: 30,
        image: "https://example.com/img2.jpg",
        description: "Wireless mechanical keyboard compact size",
        specs: {
          connection: "Wireless",
          weight: "445g",
          battery: "168 hours"
        },
        featured: false,
        deal: {
          discount: 20,
          endTime: "2026-12-25"
        }
      }
    ];

    return JSON.stringify(template, null, 2);
  }
}

module.exports = JSONAdapter;
