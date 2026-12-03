/**
 * Dịch vụ quản lý tiền tệ.
 * Chức năng:
 * 1. CRUD đơn vị tiền tệ
 * 2. Kiểm tra mã tiền tệ
 * 3. Quản lý đơn vị tiền tệ mặc định
 */

const Currency = require('../models/Currency');
const ExchangeRate = require('../models/ExchangeRate');

class CurrencyService {
  /**
   * Tạo đơn vị tiền tệ mới.
   * @param {Object} data - { code, name, symbol, position, decimalPlaces, isActive, isDefault, description }
   * @returns {Object} Đối tượng tiền tệ.
   */
  async createCurrency(data) {
    // Khi đặt làm mặc định, bỏ trạng thái mặc định của các đơn vị tiền tệ khác.
    if (data.isDefault) {
      await Currency.updateMany({ isDefault: true }, { isDefault: false });
    }

    const currency = new Currency(data);
    await currency.save();
    return currency;
  }

  /**
   * Lấy tất cả đơn vị tiền tệ.
   * @param {Object} filter - { isActive, isDefault }
   * @returns {Array} Danh sách đơn vị tiền tệ.
   */
  async getCurrencies(filter = {}) {
    const query = {};
    if (filter.isActive !== undefined) query.isActive = filter.isActive;
    if (filter.isDefault !== undefined) query.isDefault = filter.isDefault;

    return await Currency.find(query).sort({ isDefault: -1, code: 1 });
  }

  /**
   * Lấy đơn vị tiền tệ theo mã.
   * @param {String} code - Mã tiền tệ (VND, USD, EUR...)
   * @returns {Object} Đối tượng tiền tệ.
   */
  async getCurrencyByCode(code) {
    const currency = await Currency.findOne({ code: code.toUpperCase() });
    if (!currency) {
      const error = new Error('Currency does not exist');
      error.code = 'CURRENCY_NOT_FOUND';
      error.params = { code: code.toUpperCase() };
      throw error;
    }
    return currency;
  }

  /**
   * Lấy đơn vị tiền tệ theo ID.
   * @param {String} id - MongoDB ID
   * @returns {Object} Đối tượng tiền tệ.
   */
  async getCurrencyById(id) {
    const currency = await Currency.findById(id);
    if (!currency) {
      const error = new Error('Currency does not exist');
      error.code = 'CURRENCY_NOT_FOUND';
      throw error;
    }
    return currency;
  }

  /**
   * Cập nhật đơn vị tiền tệ.
   * @param {String} id - MongoDB ID
   * @param {Object} updates - Dữ liệu cập nhật
   * @returns {Object} Đối tượng tiền tệ đã cập nhật.
   */
  async updateCurrency(id, updates) {
    const currency = await Currency.findById(id);
    if (!currency) {
      const error = new Error('Currency does not exist');
      error.code = 'CURRENCY_NOT_FOUND';
      throw error;
    }

    // Không được bỏ trạng thái mặc định nếu không có đơn vị tiền tệ mặc định khác.
    if (currency.isDefault && updates.isDefault === false) {
      // Kiểm tra xem có đơn vị tiền tệ mặc định khác không.
      const otherDefaults = await Currency.findOne({
        _id: { $ne: id },
        isDefault: true,
      });
      if (!otherDefaults && updates.isDefault !== true) {
        const error = new Error('At least one default currency is required');
        error.code = 'NO_DEFAULT_CURRENCY';
        throw error;
      }
    }

    // Khi đặt làm mặc định, bỏ trạng thái mặc định của các đơn vị tiền tệ khác.
    if (updates.isDefault === true) {
      await Currency.updateMany(
        { _id: { $ne: id }, isDefault: true },
        { isDefault: false }
      );
    }

    Object.assign(currency, updates);
    await currency.save();
    return currency;
  }

  /**
   * Xóa đơn vị tiền tệ.
   * @param {String} id - MongoDB ID
   */
  async deleteCurrency(id) {
    const currency = await Currency.findById(id);
    if (!currency) {
      const error = new Error('Currency does not exist');
      error.code = 'CURRENCY_NOT_FOUND';
      throw error;
    }

    // Không cho xóa đơn vị tiền tệ mặc định.
    if (currency.isDefault) {
      const error = new Error('Cannot delete default currency');
      error.code = 'CANNOT_DELETE_DEFAULT_CURRENCY';
      error.params = { currencyCode: currency.code };
      throw error;
    }

    // Không xóa đơn vị tiền tệ đang được tỷ giá sử dụng.
    const relatedRates = await ExchangeRate.findOne({
      $or: [{ fromCode: currency.code }, { toCode: currency.code }],
    });

    if (relatedRates) {
      const error = new Error('Cannot delete currency with related exchange rates');
      error.code = 'CURRENCY_HAS_RELATED_RATES';
      error.params = { currencyCode: currency.code };
      throw error;
    }

    await Currency.findByIdAndDelete(id);
  }

  /**
   * Lấy đơn vị tiền tệ mặc định.
   * @returns {Object} Đối tượng tiền tệ.
   */
  async getDefaultCurrency() {
    const currency = await Currency.findOne({ isDefault: true });
    if (!currency) {
      const error = new Error('No default currency found');
      error.code = 'NO_DEFAULT_CURRENCY';
      throw error;
    }
    return currency;
  }

  /**
   * Kiểm tra mã tiền tệ có tồn tại.
   * @param {String} code - Mã tiền tệ
   * @returns {Boolean}
   */
  async currencyExists(code) {
    const currency = await Currency.findOne({ code: code.toUpperCase() });
    return !!currency;
  }

  /**
   * Đếm số đơn vị tiền tệ.
   * @returns {Number}
   */
  async countCurrencies(filter = {}) {
    const query = {};
    if (filter.isActive !== undefined) query.isActive = filter.isActive;
    return await Currency.countDocuments(query);
  }
}

module.exports = new CurrencyService();
