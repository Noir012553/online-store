/**
 * Adapter nhập dữ liệu CSV.
 * Phân tích sản phẩm từ định dạng CSV.
 *
 * Định dạng CSV:
 * name,brand,price,baseCurrencyCode,category,specs_connection,specs_weight,...
 * "Product Name","Brand",100000,"VND","Category","Wireless","54g",...
 */

const BaseImportAdapter = require('./BaseImportAdapter');
const { validateProductArray } = require('../productImportValidator');

class CSVAdapter extends BaseImportAdapter {
  constructor(config = {}) {
    super(config);
    this.name = 'CSVAdapter';
    this.supportedFormats = ['csv', 'text'];
    this.description = 'Import products from CSV format';
    this.delimiter = config.delimiter || ',';
  }

  /**
   * Phân tích chuỗi CSV thành danh sách sản phẩm.
   * @param {String} csvText - Nội dung CSV thô.
   * @returns {Promise<Array>} Danh sách sản phẩm đã phân tích.
   */
  async parse(csvText) {
    try {
      const records = this.parseCSVRecords(csvText);
      if (records.length < 2) {
        const error = new Error('IMPORT_CSV_CONTENT_INVALID');
        error.code = 'IMPORT_CSV_CONTENT_INVALID';
        throw error;
      }

      const headers = records[0].map((header) => header.replace(/^\uFEFF/, ''));
      if (headers.length === 0 || headers.some((header) => !header)) {
        const error = new Error('IMPORT_CSV_HEADER_INVALID');
        error.code = 'IMPORT_CSV_HEADER_INVALID';
        throw error;
      }
      if (new Set(headers.map(header => header.toLowerCase())).size !== headers.length) {
        const error = new Error('IMPORT_CSV_HEADER_DUPLICATE');
        error.code = 'IMPORT_CSV_HEADER_DUPLICATE';
        throw error;
      }

      const products = [];
      for (let i = 1; i < records.length; i++) {
        const values = records[i];
        if (values.length !== headers.length) {
          const error = new Error(`IMPORT_CSV_ROW_INVALID:${i + 1}`);
          error.code = 'IMPORT_CSV_ROW_INVALID';
          throw error;
        }

        const product = {};
        for (let j = 0; j < headers.length; j++) {
          const header = headers[j];
          const value = values[j];

          // Xử lý các trường specs_*.
          if (header.startsWith('specs_')) {
            const specKey = header.substring(6);
            if (!product.specs) product.specs = {};
            product.specs[specKey] = value;
          }
          // Xử lý các trường deal_* (deal_discount, deal_endTime).
          else if (header.startsWith('deal_')) {
            const dealKey = header.substring(5);
            if (!product.deal) product.deal = {};
            product.deal[dealKey] = value;
          }
          // Lưu trực tiếp các trường còn lại.
          else {
            product[header] = value;
          }
        }

        // Chuẩn hóa tên trường từ tiếng Việt sang tiếng Anh.
        const normalized = this.normalizeFieldNames(product);
        products.push(normalized);
      }

      if (products.length === 0) {
        const error = new Error('IMPORT_CSV_CONTENT_INVALID');
        error.code = 'IMPORT_CSV_CONTENT_INVALID';
        throw error;
      }

      return products;
    } catch (error) {
      if (error.code) throw error;

      const parseError = new Error('IMPORT_CSV_PARSE_FAILED');
      parseError.code = 'IMPORT_CSV_PARSE_FAILED';
      throw parseError;
    }
  }

  parseCSVRecords(csvText) {
    const records = [];
    let record = [];
    let field = '';
    let inQuotes = false;

    for (let index = 0; index < csvText.length; index += 1) {
      const char = csvText[index];
      const nextChar = csvText[index + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === this.delimiter && !inQuotes) {
        record.push(field.trim());
        field = '';
      } else if ((char === '\n' || char === '\r') && !inQuotes) {
        if (char === '\r' && nextChar === '\n') index += 1;
        record.push(field.trim());
        if (record.some(value => value !== '')) records.push(record);
        record = [];
        field = '';
      } else {
        field += char;
      }
    }

    if (inQuotes) {
      const error = new Error('IMPORT_CSV_QUOTE_INVALID');
      error.code = 'IMPORT_CSV_QUOTE_INVALID';
      throw error;
    }

    if (field !== '' || record.length > 0) {
      record.push(field.trim());
      if (record.some(value => value !== '')) records.push(record);
    }

    return records;
  }

  /**
   * Phân tích một dòng CSV có trường đặt trong dấu ngoặc kép.
   * @param {String} line - Dòng CSV cần phân tích.
   * @returns {Array} Các giá trị đã tách.
   * 
   * Ví dụ:
   * Đầu vào:  "Name","Price with, comma",1000
   * Đầu ra: ["Name", "Price with, comma", "1000"]
   */
  parseCSVLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          // Hai dấu nháy kép liên tiếp biểu thị một dấu nháy trong dữ liệu.
          current += '"';
          i++; // Bỏ qua dấu nháy kép đã xử lý.
        } else {
          // Đổi trạng thái bên trong dấu ngoặc kép.
          inQuotes = !inQuotes;
        }
      } else if (char === this.delimiter && !inQuotes) {
        // Kết thúc trường CSV.
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }

    // Thêm trường cuối.
    if (current || line.endsWith(this.delimiter)) {
      result.push(current.trim());
    }

    return result;
  }

  /**
   * Kiểm tra danh sách sản phẩm CSV.
   * @param {Array} products - Các sản phẩm cần kiểm tra.
   * @returns {Promise<Object>} Kết quả kiểm tra.
   */
  async validate(products, options = {}) {
    return validateProductArray(products, options);
  }

  /**
   * Lấy template CSV.
   * @returns {String} Template CSV.
   */
  getTemplate() {
    return `productId,name,brand,price,baseCurrencyCode,originalPrice,category,countInStock,image,specs_connection,specs_weight,specs_battery,specs_mouseType,description,deal_discount,deal_endTime
,"Razer Viper V3 Pro Gaming Mouse","Razer",4990000,"VND",5990000,"Mouse",50,"https://example.com/img.jpg","Wireless","54g","Rechargeable Battery","Gaming","Professional gaming mouse",15,"2026-12-31"
,"Keychron K3 Pro Mechanical Keyboard","Keychron",3990000,"VND",4990000,"Keyboard",30,"https://example.com/img2.jpg","Wireless","445g","168 hours","Mechanical","Wireless mechanical keyboard",20,"2026-12-25"`;
  }
}

module.exports = CSVAdapter;
