const express = require('express');
const router = express.Router();
const asyncHandler = require('express-async-handler');
const Product = require('../models/Product');
const {
  getProducts,
  getAdminProducts,
  getAdminTranslationProducts,
  getFeaturedProducts,
  getProductById,
  getProductBySlug,
  getProductSitemap,
  getAdminProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  restoreProduct,
  getDeletedProducts,
  hardDeleteProduct,
  getTopRatedProducts,
  getStatsOverview,
  getAboutMedia,
  getTestimonials,
} = require('../controllers/productController');
const { sendApiError } = require('../middleware/errorMiddleware');
const { uploadAsset } = require('../services/r2AssetService');
const {
  importProductsFromFile,
  getImportGuide,
  getImportFormats,
  exportProducts,
  exportProductsWithTranslations,
  getExportStats,
} = require('../controllers/productImportController');
const { getProductTranslations } = require('../controllers/translationController');
const { protect, admin } = require('../middleware/authMiddleware');
const { uploadLimiter, importConcurrencyLimiter } = require('../middleware/rateLimitMiddleware');
const { uploadMemory, uploadImport } = require('../middleware/uploadMiddleware');
const { validateImageUpload, validateImportUpload } = require('../middleware/uploadValidationMiddleware');


/**
 * GET /api/products/stats/overview - Lấy thống kê tổng quan của cửa hàng.
 */
router.get('/stats/overview', getStatsOverview);
router.get('/about/media', getAboutMedia);

/**
 * GET /api/products/testimonials/featured - Lấy đánh giá nổi bật từ review sản phẩm.
 */
router.get('/testimonials/featured', getTestimonials);

/**
 * GET /api/products/top/rated - Lấy sản phẩm có đánh giá cao nhất.
 */
router.get('/top/rated', getTopRatedProducts);

/**
 * GET /api/products/featured/list - Lấy danh sách sản phẩm nổi bật.
 * Dùng cho trang chủ để giảm nguy cơ timeout khi tải nhiều sản phẩm.
 */
router.get('/featured/list', getFeaturedProducts);

router.get('/admin/list', protect, admin, getAdminProducts);

/** GET /api/products/admin/translations - Lấy sản phẩm cho trang quản lý bản dịch. */
router.get('/admin/translations', protect, admin, getAdminTranslationProducts);
router.post('/admin/import-file', protect, admin, uploadLimiter, importConcurrencyLimiter, uploadImport.single('file'), validateImportUpload, importProductsFromFile);
router.get('/admin/import-guide', protect, admin, getImportGuide);
router.get('/admin/import-formats', protect, admin, getImportFormats);
router.get('/admin/export', protect, admin, exportProducts);
router.get('/admin/export-bundle', protect, admin, exportProductsWithTranslations);
router.get('/admin/export-stats', protect, admin, getExportStats);
router.get('/admin/:id', protect, admin, getAdminProductById);

const {
  getExportJob,
  cancelExportJob,
  retryExportJob,
  downloadExportJob,
} = require('../services/exportJobService');
router.get('/admin/export-jobs/:id', protect, admin, asyncHandler(async (req, res) => {
  res.json({ success: true, job: await getExportJob(req.params.id, req.user._id) });
}));
router.post('/admin/export-jobs/:id/cancel', protect, admin, asyncHandler(async (req, res) => {
  res.json({ success: true, job: await cancelExportJob(req.params.id, req.user._id) });
}));
router.post('/admin/export-jobs/:id/retry', protect, admin, asyncHandler(async (req, res) => {
  res.status(202).json({ success: true, job: await retryExportJob(req.params.id, req.user._id) });
}));
router.get('/admin/export-jobs/:id/download', protect, admin, asyncHandler(async (req, res, next) => {
  await downloadExportJob(req.params.id, res, next, req.user._id);
}));

/**
 * @openapi
 * /api/products:
 *   get:
 *     tags: [Products]
 *     summary: Lấy danh sách sản phẩm
 *     parameters:
 *       - in: query
 *         name: pageNumber
 *         schema: { type: integer }
 *       - in: query
 *         name: keyword
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Thành công
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 products:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/Product' }
 *                 page: { type: integer }
 *                 pages: { type: integer }
 *                 total: { type: integer }
 */
router.route('/')
  .get(getProducts)
  .post(protect, admin, uploadLimiter, uploadMemory.single('image'), validateImageUpload, createProduct);

/** GET /api/products/deleted/list - Lấy danh sách sản phẩm đã xóa (dùng middleware admin). */
router.get('/deleted/list', protect, admin, getDeletedProducts);

/**
 * GET /api/products/:id/translations - Lấy bản dịch sản phẩm theo ngôn ngữ.
 * Query `lang` mặc định theo ngôn ngữ của hệ thống.
 */
router.get('/:id/translations', getProductTranslations);
router.get('/sitemap.xml', getProductSitemap);
router.get('/slug/:slug', getProductBySlug);

/**
 * @openapi
 * /api/products/{id}:
 *   get:
 *     tags: [Products]
 *     summary: Lấy chi tiết sản phẩm theo ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Thành công
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Product' }
 *       404:
 *         description: Không tìm thấy sản phẩm
 */
router.route('/:id')
  .get(getProductById)
  .put(protect, admin, uploadLimiter, uploadMemory.single('image'), validateImageUpload, updateProduct)
  .delete(protect, admin, deleteProduct);

/**
 * PUT /api/products/:id/restore - Khôi phục sản phẩm đã xóa (dùng middleware admin).
 */
router.put('/:id/restore', protect, admin, restoreProduct);

/**
 * DELETE /api/products/:id/hard - Xóa vĩnh viễn sản phẩm và tài nguyên R2.
 * Route dùng middleware `admin`, giống các thao tác quản trị sản phẩm khác.
 */
router.delete('/:id/hard', protect, admin, hardDeleteProduct);

/**
 * POST /api/products/upload - Tải ảnh sản phẩm lên R2 (dùng middleware admin).
 * Trả về URL công khai và thông tin tham chiếu tài nguyên R2.
 */
router.post('/upload', protect, admin, uploadLimiter, uploadMemory.single('image'), validateImageUpload, asyncHandler(async (req, res) => {
  if (!req.file) {
    return sendApiError(res, req, 400, 'PRODUCT_IMAGE_REQUIRED', 'api-errors.no_image_file');
  }

  try {
    const asset = await uploadAsset(req.file.buffer, {
      role: 'product',
      stableKey: `${req.user._id}:product:${req.file.originalname}`,
      sourceName: req.file.originalname,
      mimeType: req.file.mimetype,
      storagePrefix: `incoming/products/${req.user._id}`,
    });

    res.json({
      image: asset.publicUrl,
      url: asset.publicUrl,
      asset,
      success: true,
    });
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.error('[UPLOAD_ERROR]', error);
    }
    sendApiError(res, req, 500, 'PRODUCT_IMAGE_UPLOAD_FAILED', 'common.error_server_desc');
  }
}));


module.exports = router;
