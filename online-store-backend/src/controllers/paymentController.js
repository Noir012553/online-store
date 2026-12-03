/**
 * Bộ điều khiển thanh toán.
 * Các endpoint:
 * - POST /api/payments/initiate và /api/payments/create - Tạo payment session
 * - GET /api/payments/methods và /api/payments/gateways - Danh sách phương thức thanh toán
 * - POST /api/payments/capture/:orderId - Capture đơn PayPal
 * - GET /api/payments/confirm/:orderId - Xác nhận thanh toán
 * - ALL /api/payments/webhook/:gateway - Webhook callback từ gateway
 * - GET /api/payments/history/:orderId - Lịch sử thanh toán
 * - GET /api/payments/:paymentId - Chi tiết payment
 * - POST /api/payments/:paymentId/refund - Hoàn tiền
 * - GET /api/payments - Danh sách payment (admin)
 */

const asyncHandler = require('express-async-handler');
const paymentService = require('../services/paymentService');
const Payment = require('../models/Payment');
const Order = require('../models/Order');
const { getClientIp } = require('../utils/getClientIp');
const { getMessage } = require('../i18n/messages');
const { formatPayments } = require('../utils/currencyResponseFormatter');
const paymentMethodService = require('../services/paymentMethodService');
const { isAdmin, isOrderOwner } = require('../utils/resourceAuthorization');

const findOrderForRequest = async (req, orderId) => {
  const order = await Order.findById(orderId).populate('customer');
  if (!order || (!isAdmin(req.user) && !isOrderOwner(order, req.user))) return null;
  return order;
};

const formatPaymentResponse = async (payment, lang) => (await formatPayments([payment], lang))[0];

const PAYMENT_MESSAGE_KEYS = {
  PAYMENT_GATEWAY_UNSUPPORTED: 'gateway_unsupported',
  PAYMENT_GATEWAY_CURRENCY_UNSUPPORTED: 'gateway_currency_unsupported',
  PAYMENT_EXCHANGE_RATE_UNAVAILABLE: 'exchange_rate_unavailable',
  PAYMENT_INITIATION_FAILED: 'payment_initiation_failed',
  PAYMENT_WEBHOOK_SIGNATURE_MISSING: 'webhook_signature_missing',
  PAYMENT_WEBHOOK_INVALID: 'webhook_invalid',
  PAYMENT_WEBHOOK_PROCESSING_FAILED: 'webhook_processing_failed',
  PAYMENT_RECORD_NOT_FOUND: 'payment_record_not_found',
  PAYMENT_ORDER_NOT_FOUND: 'order_not_found',
  PAYMENT_RECONCILIATION_FAILED: 'payment_reconciliation_failed',
  PAYMENT_WEBHOOK_ALREADY_PROCESSED: 'webhook_already_processed',
  PAYMENT_WEBHOOK_PROCESSED: 'webhook_processed',
  PAYMENT_NOT_FOUND: 'payment_not_found',
  PAYMENT_SUCCESSFUL_RECORD_NOT_FOUND: 'successful_payment_not_found',
  PAYMENT_GATEWAY_ADAPTER_NOT_FOUND: 'gateway_adapter_not_found',
  PAYMENT_REFUND_FAILED: 'refund_failed',
  PAYMENT_REFUND_PROCESSED: 'refund_success',
  PAYMENT_CONFIRMATION_FAILED: 'payment_confirmation_failed',
  PAYMENT_HISTORY_FETCH_FAILED: 'payment_history_fetch_failed',
  PAYMENT_REQUIRED_FIELDS: 'missing_required_fields',
  PAYMENT_ORDER_ALREADY_PAID: 'order_already_paid',
  PAYMENT_CLIENT_IP_UNAVAILABLE: 'cannot_determine_client_ip',
};

const getPaymentMessage = (lang, code, params) => {
  const key = PAYMENT_MESSAGE_KEYS[code] || 'payment_failed';
  return getMessage(lang, `payment-messages.${key}`, params);
};

const createPaymentError = (result, lang) => {
  const code = result.code || 'PAYMENT_INITIATION_FAILED';
  const error = new Error(getPaymentMessage(lang, code, result.params));
  error.errorCode = code;
  error.exposeMessage = true;
  error.params = result.params;
  return error;
};

/**
 * Tạo payment session
 * @route POST /api/payments/initiate
 * @access Private
 */
const initiatePayment = asyncHandler(async (req, res) => {
  const {
    orderId,
    gateway,
    customerInfo = {},
  } = req.body;


  // Kiểm tra các trường bắt buộc.
  if (!orderId || !gateway) {
    const missingFields = [];
    if (!orderId) missingFields.push('orderId');
    if (!gateway) missingFields.push('gateway');
    res.status(400);
    throw createPaymentError({
      code: 'PAYMENT_REQUIRED_FIELDS',
      params: { fields: missingFields.join(', ') },
    }, req.lang);
  }


  // Kiểm tra order tồn tại và quyền truy cập
  const order = await findOrderForRequest(req, orderId);
  if (!order) {
    res.status(404);
    throw createPaymentError({
      code: 'PAYMENT_ORDER_NOT_FOUND',
      params: { orderId },
    }, req.lang);
  }

  // Kiểm tra order chưa thanh toán
  if (order.isPaid) {
    res.status(400);
    throw createPaymentError({
      code: 'PAYMENT_ORDER_ALREADY_PAID',
      params: { orderId },
    }, req.lang);
  }

  const methodAvailable = await paymentMethodService.isPaymentMethodAvailable(gateway);
  if (!methodAvailable || order.paymentMethod !== gateway) {
    res.status(409);
    throw createPaymentError({ code: 'PAYMENT_METHOD_UNAVAILABLE' }, req.lang);
  }

  // Lấy IP từ Cloudflare Tunnel
  const clientIp = getClientIp(req);
  if (String(gateway).toLowerCase() !== 'paypal' && (!clientIp || clientIp === '0.0.0.0')) {
    res.status(400);
    throw createPaymentError({ code: 'PAYMENT_CLIENT_IP_UNAVAILABLE' }, req.lang);
  }

  // Tạo yêu cầu thanh toán.
  const result = await paymentService.initiatePayment(
    orderId,
    gateway,
    customerInfo,
    {
      clientIp,
      lang: req.lang,
      description: String(gateway).toLowerCase() === 'paypal'
        ? getMessage(req.lang, 'checkout.paypal_order_description', { orderId })
        : `Thanh toan don hang ${orderId}`,
    }
  );

  if (!result.success) {
    res.status(400);
    throw createPaymentError(result, req.lang);
  }

  return res.status(200).json({
    success: true,
    data: await formatPaymentResponse(result.data, req.locale),
  });
});

/**
 * Danh sách gateway thanh toán hỗ trợ
 * @route GET /api/payments/gateways
 * @access Public
 */
const getSupportedGateways = asyncHandler(async (_req, res) => {
  const methods = await paymentMethodService.listAvailablePaymentMethods();
  const gateways = methods.filter(method => method.code !== 'cod').map(method => method.code);

  res.status(200).json({
    success: true,
    data: {
      gateways,
      count: gateways.length,
    },
  });
});

const getAvailablePaymentMethods = asyncHandler(async (_req, res) => {
  const available = await paymentMethodService.listAvailablePaymentMethods();
  res.set({ 'Cache-Control': 'no-store, private', Pragma: 'no-cache' });
  res.status(200).json({ success: true, data: { methods: available.map(({ code, name, description }) => ({ code, name, description })) } });
});

/**
 * Capture đơn PayPal sau khi người mua quay lại từ cổng thanh toán.
 * @route POST /api/payments/capture/:orderId
 * @access Private
 */
const capturePayPalOrder = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const paypalOrderId = req.body?.token;
  const order = await findOrderForRequest(req, orderId);
  if (!order) {
    console.warn('[PayPal capture rejected]', { code: 'PAYMENT_ORDER_NOT_FOUND', stage: 'authorize-order' });
    res.status(404);
    throw createPaymentError({ code: 'PAYMENT_ORDER_NOT_FOUND' }, req.lang);
  }
  if (!paypalOrderId || typeof paypalOrderId !== 'string') {
    console.warn('[PayPal capture rejected]', { code: 'PAYMENT_REQUIRED_FIELDS', stage: 'read-token' });
    res.status(400);
    throw createPaymentError({ code: 'PAYMENT_REQUIRED_FIELDS', params: { fields: 'token' } }, req.lang);
  }
  const result = await paymentService.capturePayPalOrder(orderId, paypalOrderId, req.app.get('io'), req.lang);
  if (!result.success) {
    res.status(result.code === 'PAYMENT_RECORD_NOT_FOUND' ? 404 : 400);
    throw createPaymentError(result, req.lang);
  }
  res.status(200).json({ success: true, data: result.data || { orderId, isPaid: true, paymentStatus: 'success' } });
});

/**
 * Xác nhận thanh toán sau khi người mua quay lại từ cổng thanh toán.
 * @route GET /api/payments/confirm/:orderId
 * @access Private
 */
const confirmPayment = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const order = await findOrderForRequest(req, orderId);
  if (!order) {
    res.status(404);
    throw createPaymentError({ code: 'PAYMENT_ORDER_NOT_FOUND' }, req.lang);
  }

  const result = await paymentService.confirmPayment(orderId);

  if (!result.success) {
    const code = result.code || 'PAYMENT_CONFIRMATION_FAILED';
    res.status(result.httpStatus || 500).json({
      success: false,
      code,
      params: result.params || {},
      message: getPaymentMessage(req.lang, code, result.params),
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: await formatPaymentResponse(result.data, req.locale),
  });
});

/**
 * Nhận webhook từ payment gateway; VNPAY gửi GET hoặc POST.
 * @route ALL /api/payments/webhook/:gateway
 * @access Public (cần xác minh chữ ký)
 */
const handleWebhook = asyncHandler(async (req, res) => {
  const { gateway } = req.params;
  if (String(gateway).toLowerCase() === 'paypal') {
    if (req.method !== 'POST') return res.status(405).json({ success: false, code: 'PAYMENT_WEBHOOK_INVALID' });
    const event = req.body;
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      return res.status(400).json({ success: false, code: 'PAYMENT_WEBHOOK_INVALID' });
    }
    const result = await paymentService.handlePayPalWebhook(req.headers, event, req.app.get('io'), req.lang);
    if (!result.success) {
      const status = result.code === 'PAYMENT_WEBHOOK_INVALID' ? 400 : 500;
      return res.status(status).json({ success: false, code: result.code || 'PAYMENT_WEBHOOK_PROCESSING_FAILED' });
    }
    return res.status(200).json({ success: true });
  }

  // Dữ liệu callback có thể nằm trong query hoặc body tùy gateway.
  // VNPAY hỗ trợ GET với query string hoặc POST với body; MoMo dùng POST.
  let webhookData = {};

  // Ưu tiên query vì VNPAY thường gửi callback bằng GET.
  if (Object.keys(req.query).length > 0) {
    // Tham số trùng tên có thể thành mảng; lấy giá trị đầu tiên.
    webhookData = Object.keys(req.query).reduce((acc, key) => {
      const value = req.query[key];
      acc[key] = Array.isArray(value) ? value[0] : value;
      return acc;
    }, {});
  }

  // Hợp nhất thêm dữ liệu trong body nếu có.
  if (req.body && Object.keys(req.body).length > 0) {
    // Chuẩn hóa body giống query, lấy giá trị đầu nếu là mảng.
    const bodyData = Object.keys(req.body).reduce((acc, key) => {
      const value = req.body[key];
      acc[key] = Array.isArray(value) ? value[0] : value;
      return acc;
    }, {});
    webhookData = { ...webhookData, ...bodyData };
  }

  // Signature có thể ở query string hoặc header
  let signature = req.query.vnp_SecureHash ||
                  req.body?.vnp_SecureHash ||
                  req.headers['x-vnpay-signature'];

  // Express có thể parse signature trùng tên thành mảng.
  if (Array.isArray(signature)) {
    signature = signature[0];
  }

  if (!signature || signature === undefined) {
    // Trả 200 để VNPAY xác nhận đã nhận callback; mã lỗi có thể khiến gateway gửi lại.
    res.status(200).json({
      success: false,
      code: 'PAYMENT_WEBHOOK_SIGNATURE_MISSING',
      params: { field: 'signature' },
      message: getPaymentMessage(req.lang, 'PAYMENT_WEBHOOK_SIGNATURE_MISSING', { field: 'signature' }),
    });
    return;
  }

  const io = req.app.get('io');

  const result = await paymentService.handleWebhook(gateway, webhookData, signature, io, req.lang);

  if (!result.success) {
    // Trả 200 theo ràng buộc của gateway; kết quả xử lý được phản ánh trong response.
    const code = result.code || 'PAYMENT_WEBHOOK_PROCESSING_FAILED';
    res.status(200).json({
      success: false,
      code,
      params: result.params || {},
      message: getPaymentMessage(req.lang, code, result.params),
    });
    return;
  }

  console.log(`✅ Webhook processed: ${gateway} - Order ${result.orderId} - ${result.transactionStatus}`);

  res.status(200).json({
    success: true,
    code: 'PAYMENT_WEBHOOK_PROCESSED',
    message: getPaymentMessage(req.lang, 'PAYMENT_WEBHOOK_PROCESSED'),
    orderId: result.orderId,
  });
});

/**
 * Lịch sử thanh toán của một đơn hàng.
 * @route GET /api/payments/history/:orderId
 * @access Private
 */
const getPaymentHistory = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const order = await findOrderForRequest(req, orderId);
  if (!order) {
    res.status(404);
    throw createPaymentError({ code: 'PAYMENT_ORDER_NOT_FOUND' }, req.lang);
  }

  const result = await paymentService.getPaymentHistory(orderId);

  if (!result.success) {
    res.status(400);
    throw createPaymentError(result, req.lang);
  }

  res.status(200).json({
    success: true,
    data: await formatPayments(result.data, req.locale),
  });
});

/**
 * Hoàn tiền.
 * @route POST /api/payments/:paymentId/refund
 * @access Private (admin only)
 */
const refundPayment = asyncHandler(async (req, res) => {
  const { paymentId } = req.params;
  const { reason } = req.body;

  const payment = await Payment.findById(paymentId);
  if (!payment) {
    res.status(404);
    throw createPaymentError({ code: 'PAYMENT_NOT_FOUND' }, req.lang);
  }

  const result = await paymentService.refundPayment(payment.orderId, reason);

  if (!result.success) {
    res.status(400);
    throw createPaymentError(result, req.lang);
  }

  res.status(200).json({
    success: true,
    code: 'PAYMENT_REFUND_PROCESSED',
    message: getPaymentMessage(req.lang, 'PAYMENT_REFUND_PROCESSED'),
    data: {
      refundId: result.refundId,
      orderId: payment.orderId,
    },
  });
});

/**
 * Lấy chi tiết payment.
 * @route GET /api/payments/:paymentId
 * @access Private
 */
const getPaymentDetails = asyncHandler(async (req, res) => {
  const { paymentId } = req.params;

  const payment = await Payment.findById(paymentId).lean();
  if (!payment || (!isAdmin(req.user) && !(await findOrderForRequest(req, payment.orderId)))) {
    res.status(404);
    throw createPaymentError({ code: 'PAYMENT_NOT_FOUND' }, req.lang);
  }

  res.status(200).json({
    success: true,
    data: await formatPaymentResponse(payment, req.locale),
  });
});

/**
 * Lấy danh sách payment (chỉ dành cho admin).
 * @route GET /api/payments
 * @access Private (admin only)
 */
const getAllPayments = asyncHandler(async (req, res) => {
  const {
    page = 1,
    limit = 10,
    gateway,
    status,
    orderId,
  } = req.query;

  const filter = {};
  if (gateway) filter.gateway = gateway.toLowerCase();
  if (status) filter.status = status.toLowerCase();
  if (orderId) filter.orderId = orderId;

  const skip = (page - 1) * limit;

  const payments = await Payment.find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  const total = await Payment.countDocuments(filter);

  res.status(200).json({
    success: true,
    data: await formatPayments(payments, req.locale),
    pagination: {
      page: parseInt(page),
      limit: parseInt(limit),
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

module.exports = {
  initiatePayment,
  getSupportedGateways,
  getAvailablePaymentMethods,
  capturePayPalOrder,
  confirmPayment,
  handleWebhook,
  getPaymentHistory,
  refundPayment,
  getPaymentDetails,
  getAllPayments,
};
