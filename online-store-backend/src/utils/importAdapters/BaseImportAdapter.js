/**
 * Adapter cơ sở cho việc nhập dữ liệu.
 * Lớp trừu tượng dùng chung cho các adapter nhập dữ liệu.
 *
 * Kiến trúc:
 * - Mỗi định dạng (JSON, CSV, Excel, API) có adapter riêng.
 * - Các adapter triển khai cùng một giao diện.
 * - Có thể thêm module nhập mới mà không ảnh hưởng code hiện có.
 */

class BaseImportAdapter {
  /**
   * Khởi tạo adapter.
   * @param {Object} config - Cấu hình cho adapter.
   */
  constructor(config = {}) {
    this.config = config;
    this.name = 'BaseAdapter';
    this.supportedFormats = [];
  }

  /**
   * Kiểm tra adapter có hỗ trợ định dạng này không.
   * @param {String} format - Loại định dạng (json, csv, excel, v.v.).
   * @returns {Boolean} `true` nếu được hỗ trợ.
   */
  supports(format) {
    return this.supportedFormats.includes(format.toLowerCase());
  }

  /**
   * Phân tích dữ liệu thô thành định dạng chuẩn.
   * Lớp con phải ghi đè phương thức này.
   * @param {*} data - Dữ liệu đầu vào thô.
   * @returns {Promise<Array>} Danh sách sản phẩm.
   */
  async parse(data) {
    throw new Error(`${this.name}.parse() must be implemented`);
  }

  /**
   * Kiểm tra dữ liệu đã phân tích.
   * Lớp con phải ghi đè phương thức này.
   * @param {Array} products - Danh sách sản phẩm đã phân tích.
   * @returns {Promise<Object>} Kết quả gồm `isValid`, `errors` và `warnings`.
   */
  async validate(products) {
    throw new Error(`${this.name}.validate() must be implemented`);
  }

  /**
   * Chuẩn hóa tên trường của sản phẩm.
   * Phương thức hỗ trợ các lớp con.
   * @param {Object} product - Đối tượng sản phẩm.
   * @returns {Object} Sản phẩm đã chuẩn hóa.
   */
  normalizeFieldNames(product) {
    const fieldMapping = {
      'tên sản phẩm': 'name',
      'thương hiệu': 'brand',
      'giá': 'price',
      'giá gốc': 'originalPrice',
      'danh mục': 'category',
      'số lượng': 'countInStock',
      'mô tả': 'description',
      'thông số': 'specs',
      'product name': 'name',
      'brand': 'brand',
      'price': 'price',
      'original price': 'originalPrice',
      'category': 'category',
      'quantity in stock': 'countInStock',
      'description': 'description',
      'specifications': 'specs',
      'productbrand': 'brand',
      'productid': 'sourceProductId',
      'productname': 'name',
      'productsku': 'sku',
      'productpricevnd': 'price',
      'productregularpricevnd': 'originalPrice',
      'productstockstatus': 'stockStatus',
      'productcategory': 'category',
      'productspecifications': 'specs',
      'producttechnicaldescription': 'technicalDescription',
      'productdescription': 'description',
      'productdescriptionimages': 'descriptionImages',
      'productpromotions': 'promotions',
      'productmainimage': 'image',
      'productgalleryimages': 'images',
      'producturl': 'sourceUrl',
    };
    const isCrawlerProduct = Object.hasOwn(product, 'Price_VND')
      || Object.hasOwn(product, 'ProductPriceVND');
    const normalized = {};

    for (const [key, value] of Object.entries(product)) {
      const normalizedKey = fieldMapping[key.toLowerCase()] || key;
      normalized[normalizedKey] = value;
    }

    if (!isCrawlerProduct) return normalized;

    const isNewCrawlerProduct = Object.hasOwn(product, 'ProductPriceVND');
    const getCrawlerValue = (newKey, legacyKey) => (
      isNewCrawlerProduct ? product[newKey] : product[legacyKey]
    );
    const parseCrawlerArray = (value) => {
      if (Array.isArray(value)) return value;
      if (typeof value !== 'string' || !value.trim()) return value;
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : value;
      } catch {
        return value;
      }
    };

    normalized.name = getCrawlerValue('ProductName', 'Name');
    normalized.brand = getCrawlerValue('ProductBrand', 'Brand');
    normalized.sku = getCrawlerValue('ProductSKU', 'SKU');
    normalized.sourceProductId = getCrawlerValue('ProductID', 'ID');
    normalized.sourceUrl = getCrawlerValue('ProductURL', 'URL');
    normalized.price = getCrawlerValue('ProductPriceVND', 'Price_VND');
    normalized.originalPrice = getCrawlerValue('ProductRegularPriceVND', 'Regular_Price');
    normalized.category = getCrawlerValue('ProductCategory', 'Categories');
    normalized.specs = getCrawlerValue('ProductSpecifications', 'Attributes');
    normalized.technicalDescription = getCrawlerValue('ProductTechnicalDescription', 'Description');
    normalized.description = isNewCrawlerProduct
      ? product.ProductDescription
      : product.Description;
    normalized.descriptionImages = isNewCrawlerProduct
      ? (Array.isArray(product.ProductDescriptionImages)
        ? product.ProductDescriptionImages.flatMap(image => {
          const sourceUrl = image?.ProductDescriptionImageURL || image?.url || image?.sourceUrl;
          const assetPath = image?.ProductDescriptionImageLocalPath;
          const hasPreparedPath = image && typeof image === 'object'
            && Object.hasOwn(image, 'ProductDescriptionImageLocalPath');
          if (hasPreparedPath && !String(assetPath || '').trim()) return [];
          return [{
            url: sourceUrl,
            sourceUrl,
            ...(assetPath ? { assetPath } : {}),
            alt: image?.ProductDescriptionImageAlt || image?.alt || '',
          }];
        })
        : product.ProductDescriptionImages)
      : undefined;
    normalized.promotions = isNewCrawlerProduct
      ? (Array.isArray(product.ProductPromotions)
        ? product.ProductPromotions.map(promotion => ({
          type: promotion?.ProductPromotionType || promotion?.type,
          title: promotion?.ProductPromotionTitle || promotion?.title,
          giftQuantity: promotion?.ProductPromotionGiftQuantity ?? promotion?.giftQuantity,
          giftProductName: promotion?.ProductPromotionGiftProductName || promotion?.giftProductName,
          giftProductUrl: promotion?.ProductPromotionGiftProductURL || promotion?.giftProductUrl,
          giftValueVND: promotion?.ProductPromotionGiftValueVND ?? promotion?.giftValueVND,
          scope: promotion?.ProductPromotionScope || promotion?.scope,
          discountText: promotion?.ProductPromotionDiscountText || promotion?.discountText,
        }))
        : product.ProductPromotions)
      : undefined;
    const sourceMainImage = getCrawlerValue('ProductMainImage', 'MainImage');
    const mainLocalKey = isNewCrawlerProduct ? 'ProductMainImageLocalPath' : 'MainImageLocalPath';
    const localMainImage = product[mainLocalKey];
    const sourceGalleryImages = parseCrawlerArray(getCrawlerValue('ProductGalleryImages', 'GalleryImages'));
    const galleryLocalKey = isNewCrawlerProduct ? 'ProductGalleryImageLocalPaths' : 'GalleryImageLocalPaths';
    const localGalleryImages = parseCrawlerArray(product[galleryLocalKey]);
    const imagePreparationFailures = [];
    const sourceDescriptionImages = isNewCrawlerProduct ? product.ProductDescriptionImages : product.DescriptionImages;
    if (Array.isArray(sourceDescriptionImages)) {
      sourceDescriptionImages.forEach((image, index) => {
        if (!image || typeof image !== 'object' || !Object.hasOwn(image, 'ProductDescriptionImageLocalPath')) return;
        const sourceUrl = image.ProductDescriptionImageURL || image.url || image.sourceUrl;
        if (sourceUrl && !String(image.ProductDescriptionImageLocalPath || '').trim()) {
          imagePreparationFailures.push({ role: 'description', index, sourceUrl: String(sourceUrl) });
        }
      });
    }
    if (imagePreparationFailures.length > 0) normalized.imagePreparationFailures = imagePreparationFailures;
    normalized.image = localMainImage || sourceMainImage;
    const hasLocalGallery = Array.isArray(localGalleryImages);
    normalized.images = Array.isArray(sourceGalleryImages)
      ? sourceGalleryImages.map((image, index) => (
        hasLocalGallery ? localGalleryImages[index] || image : image
      ))
      : sourceGalleryImages;
    const configuredInitialStock = this.config.initialStock;
    const initialStock = Number.isInteger(configuredInitialStock) && configuredInitialStock >= 0
      ? configuredInitialStock
      : 1;
    if (isNewCrawlerProduct) {
      normalized.countInStock = initialStock;
    } else {
      const stockStatus = getCrawlerValue('ProductStockStatus', 'InStock');
      const isInStock = /^(in stock|còn hàng|true|1)$/i.test(String(stockStatus).trim());
      normalized.countInStock = isInStock ? initialStock : 0;
    }
    normalized.baseCurrencyCode = 'VND';

    if (normalized.sku === 'TAI-RAZ-BLACK-SHARK-V2-X') {
      normalized.description = String(normalized.description || '')
        .replace(/^\s*Thông số kỹ thuật\s*:?\s*/i, '')
        .replace(/khả năngnhận/gi, 'khả năng nhận')
        .replace(/thiếtkế/gi, 'thiết kế');
      if (normalized.specs?.['Phương thức kết nối'] === 'Công nghệ Driver loa') {
        normalized.specs = {
          ...normalized.specs,
          'Phương thức kết nối': 'Có dây (jack 3,5 mm)',
        };
      }
      normalized.technicalDescription = String(normalized.technicalDescription || '').replace(
        /("Phương thức kết nối"\s*:\s*)"Công nghệ Driver loa"/,
        '$1"Có dây (jack 3,5 mm)"',
      );
    }

    return normalized;
  }

  /**
   * Lấy thông tin adapter.
   * @returns {Object} Thông tin adapter.
   */
  getInfo() {
    return {
      name: this.name,
      supportedFormats: this.supportedFormats,
      description: this.description || 'No description',
    };
  }
}

module.exports = BaseImportAdapter;
