/**
 * Các route thanh toán
 *
 * Endpoints:
 * POST /api/payments/initiate và /api/payments/create - Tạo payment session
 * GET  /api/payments/methods và /api/payments/gateways - Danh sách phương thức thanh toán
 * GET  /api/payments/debug/status - Trạng thái cấu hình (development, admin)
 * POST /api/payments/capture/:orderId - Capture đơn PayPal
 * GET  /api/payments/confirm/:orderId - Xác nhận thanh toán
 * ALL  /api/payments/webhook/:gateway - Webhook callback tùy gateway
 * GET  /api/payments/history/:orderId - Lịch sử thanh toán
 * GET  /api/payments/:paymentId - Chi tiết payment
 * POST /api/payments/:paymentId/refund - Hoàn tiền
 * GET  /api/payments - Danh sách payment (admin)
 */

const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const asyncHandler = require('express-async-handler');
const paymentService = require('../services/paymentService');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { initiatePaymentLimiter } = require('../middleware/rateLimitMiddleware');
const { protect, admin } = require('../middleware/authMiddleware');
const { getMessage } = require('../i18n/messages');

const getPaymentLanguage = (req) => req.lang;

// Webhook không cần đăng nhập nhưng phải xác minh chữ ký; đặt trước các route động để tránh xung đột.
// VNPAY có thể gửi callback bằng GET hoặc POST.
router.all('/webhook/:gateway', paymentController.handleWebhook);

// Dùng cùng handler khi VNPAY Dashboard cấu hình URL có tiền tố `vnpay-api`.
router.all('/vnpay-api/webhook/:gateway', paymentController.handleWebhook);

// Các route công khai.
router.get('/methods', paymentController.getAvailablePaymentMethods);
router.get('/gateways', paymentController.getSupportedGateways);

const requireDevelopment = (req, res, next) => {
  if (process.env.NODE_ENV === 'development') {
    return next();
  }

  return res.status(404).json({
    success: false,
    code: 'PAYMENT_DEBUG_DISABLED',
    params: {},
    message: getMessage(getPaymentLanguage(req), 'errors.page_not_found'),
  });
};

router.use('/debug', protect, admin, requireDevelopment);

// Các route debug chỉ dành cho admin trong môi trường phát triển.
router.get('/debug/status', asyncHandler(async (req, res) => {
  const paymentLang = getPaymentLanguage(req);
  const supportedGateways = paymentService.getSupportedGateways();
  const environmentVariables = {
    VNPAY_TMN_CODE: Boolean(process.env.VNPAY_TMN_CODE),
    VNPAY_HASH_SECRET: Boolean(process.env.VNPAY_HASH_SECRET),
    VNPAY_ENDPOINT: Boolean(process.env.VNPAY_ENDPOINT),
    VNPAY_RETURN_URL: Boolean(process.env.VNPAY_RETURN_URL),
    VNPAY_CALLBACK_URL: Boolean(process.env.VNPAY_CALLBACK_URL),
  };

  res.status(200).json({
    success: true,
    code: 'PAYMENT_DEBUG_STATUS',
    data: {
      supportedGateways,
      gatewayCount: supportedGateways.length,
      environmentVariables,
      configured: supportedGateways.length > 0,
    }
  });
}));

// Kiểm thử luồng tạo payment và gửi webhook cho order cụ thể.
router.post('/debug/test-complete-flow', asyncHandler(async (req, res) => {
  const paymentLang = getPaymentLanguage(req);

  if (process.env.NODE_ENV !== 'development') {
    return res.status(403).json({
      success: false,
      code: 'PAYMENT_DEBUG_DISABLED',
      params: {},
      message: getMessage(paymentLang, 'payment-messages.dev_mode_only')
    });
  }

  const { orderId } = req.body;

  if (!orderId) {
    return res.status(400).json({
      success: false,
      code: 'PAYMENT_DEBUG_ORDER_ID_REQUIRED',
      params: { field: 'orderId' },
      message: getMessage(paymentLang, 'payment-messages.missing_required_fields', { fields: 'orderId' })
    });
  }

  try {
    // Tạo payment session.
    const paymentResult = await paymentService.initiatePayment(
      orderId,
      'vnpay',
      {},
      {
        clientIp: '127.0.0.1',
        description: `Test payment for order ${orderId}`,
      }
    );

    if (!paymentResult.success) {
      return res.status(400).json({
        success: false,
        code: 'PAYMENT_DEBUG_CREATE_FAILED',
        params: paymentResult.params || {},
        message: getMessage(paymentLang, 'errors.generic_error'),
      });
    }

    const paymentId = paymentResult.data.paymentId;
    const requestData = paymentResult.data.requestData;

    // Tạo payload webhook.
    const vnpayAdapter = paymentService.adapters['vnpay'];

    const createDate = new Date();
    const year = createDate.getFullYear();
    const month = String(createDate.getMonth() + 1).padStart(2, '0');
    const day = String(createDate.getDate()).padStart(2, '0');
    const hours = String(createDate.getHours()).padStart(2, '0');
    const minutes = String(createDate.getMinutes()).padStart(2, '0');
    const seconds = String(createDate.getSeconds()).padStart(2, '0');
    const vnpCreateDate = `${year}${month}${day}${hours}${minutes}${seconds}`;

    const amountForVnpay = Math.round(28556000 * 100);

    const testPayload = {
      vnp_Amount: String(amountForVnpay),
      vnp_BankCode: 'NCB',
      vnp_BankTranNo: 'TEST-' + Date.now(),
      vnp_CardType: 'ATM',
      vnp_Command: 'pay',
      vnp_CreateDate: vnpCreateDate,
      vnp_CurrCode: 'VND',
      vnp_IpAddr: '127.0.0.1',
      vnp_Locale: 'vn',
      vnp_OrderInfo: requestData.vnp_OrderInfo,
      vnp_OrderType: '190000',
      vnp_PayDate: vnpCreateDate,
      vnp_ResponseCode: '00', // Thành công.
      vnp_TmnCode: process.env.VNPAY_TMN_CODE,
      vnp_TransactionNo: 'TEST-' + Date.now(),
      vnp_TxnRef: requestData.vnp_TxnRef, // Dùng cùng mã giao dịch của payment.
      vnp_Version: '2.1.0',
    };

    // Tính chữ ký.
    const sortedData = Object.keys(testPayload)
      .sort()
      .reduce((acc, key) => {
        acc[key] = testPayload[key];
        return acc;
      }, {});

    const signatureData = Object.keys(sortedData)
      .map(key => `${key}=${String(sortedData[key])}`)
      .join('&');

    const crypto = require('crypto');
    const secretKey = process.env.VNPAY_HASH_SECRET.trim();
    const signature = crypto.createHmac('sha512', secretKey)
      .update(signatureData)
      .digest('hex');

    const finalPayload = {
      ...testPayload,
      vnp_SecureHash: signature,
    };

    // Gửi webhook.
    const axios = require('axios');
    const backendUrl = `http://localhost:${process.env.PORT || 5000}`;
    const webhookUrl = `${backendUrl}/api/payments/webhook/vnpay`;

    const webhookResponse = await axios.post(webhookUrl, finalPayload, {
      headers: {
        'Content-Type': 'application/json',
      }
    });

    // Đọc lại payment sau khi webhook xử lý.
    if (webhookResponse.data.success) {
      const Payment = require('../models/Payment');
      const updatedPayment = await Payment.findById(paymentId);
    }

    res.status(200).json({
      success: webhookResponse.data.success,
      code: 'PAYMENT_DEBUG_FLOW_COMPLETED',
      data: {
        orderId,
        paymentId,
        webhookSucceeded: Boolean(webhookResponse.data.success),
      }
    });

  } catch (error) {
    console.error('[PAYMENT_DEBUG_COMPLETE_FLOW_ERROR]', error);
    res.status(400).json({
      success: false,
      code: 'PAYMENT_DEBUG_FLOW_FAILED',
      params: {},
      message: getMessage(paymentLang, 'errors.generic_error'),
    });
  }
}));

// Kiểm tra cấu hình VNPAY.
router.get('/debug/vnpay-config', asyncHandler(async (req, res) => {
  const paymentLang = getPaymentLanguage(req);

  if (process.env.NODE_ENV !== 'development') {
    return res.status(403).json({
      success: false,
      code: 'PAYMENT_DEBUG_DISABLED',
      params: {},
      message: getMessage(paymentLang, 'payment-messages.dev_mode_only')
    });
  }

  res.status(200).json({
    success: true,
    code: 'PAYMENT_DEBUG_CONFIG_STATUS',
    data: {
      terminalCodeConfigured: Boolean(process.env.VNPAY_TMN_CODE),
      hashSecretConfigured: Boolean(process.env.VNPAY_HASH_SECRET),
      endpointConfigured: Boolean(process.env.VNPAY_ENDPOINT),
      returnUrlConfigured: Boolean(process.env.VNPAY_RETURN_URL),
      callbackUrlConfigured: Boolean(process.env.VNPAY_CALLBACK_URL),
    },
  });
}));

// Kiểm tra cách tính chữ ký VNPAY mà không cần order có sẵn.
router.post('/debug/test-signature', asyncHandler(async (req, res) => {
  if (process.env.NODE_ENV !== 'development') {
    const paymentLang = getPaymentLanguage(req);
    return res.status(403).json({
      success: false,
      code: 'PAYMENT_DEBUG_DISABLED',
      params: {},
      message: getMessage(paymentLang, 'payment-messages.dev_mode_only')
    });
  }

  const { orderId, amount = 1000000 } = req.body;

  // Nếu không có orderId, lấy một order chưa thanh toán trong cơ sở dữ liệu.
  let testOrderId = orderId;

  if (!testOrderId) {
    const unpaidOrder = await Order.findOne({ isPaid: false, isDeleted: false })
      .select('_id totalPrice')
      .lean();

    if (!unpaidOrder) {
      // Tạo order kiểm thử nếu chưa có order phù hợp.
      const testProduct = await Product.findOne().select('_id name price').lean();
      if (testProduct) {
        const testOrder = new Order({
          orderItems: [
            {
              name: testProduct.name || 'Test Product',
              qty: 1,
              image: testProduct.image || '',
              price: testProduct.price,
              product: testProduct._id,
            }
          ],
          itemsPrice: testProduct.price,
          taxPrice: 0,
          totalPrice: testProduct.price,
          isPaid: false,
          paymentMethod: 'card',
          shippingAddress: {
            name: 'Test Customer',
            phone: '0912345678',
            address: 'Test Address',
          },
        });

        await testOrder.save();
        testOrderId = testOrder._id.toString();
      } else {
        return res.status(400).json({
          success: false,
          code: 'PAYMENT_DEBUG_PRODUCTS_UNAVAILABLE',
          params: {},
          message: getMessage(getPaymentLanguage(req), 'errors.generic_error'),
        });
      }
    } else {
      testOrderId = unpaidOrder._id.toString();
    }
  }

  try {
    const result = await paymentService.initiatePayment(
      testOrderId,
      'vnpay',
      {},
      {
        clientIp: req.ip || '127.0.0.1',
        description: 'Test payment - DEBUG',
      }
    );

    if (result.success) {
      res.status(200).json({
        success: true,
        code: 'PAYMENT_DEBUG_SIGNATURE_COMPLETED',
        data: {
          paymentId: result.data.paymentId,
          redirectUrl: result.data.redirectUrl,
          orderId: testOrderId,
        }
      });
    } else {
      res.status(400).json({
        success: false,
        code: 'PAYMENT_DEBUG_SIGNATURE_FAILED',
        params: result.params || {},
        message: getMessage(getPaymentLanguage(req), 'errors.generic_error'),
      });
    }
  } catch (error) {
    console.error('[PAYMENT_DEBUG_SIGNATURE_ERROR]', error);
    res.status(500).json({
      success: false,
      code: 'PAYMENT_DEBUG_SIGNATURE_FAILED',
      params: {},
      message: getMessage(getPaymentLanguage(req), 'errors.generic_error'),
    });
  }
}));

// Gửi webhook VNPAY giả lập kèm chữ ký hợp lệ.
router.post('/debug/test-webhook', asyncHandler(async (req, res) => {
  const paymentLang = getPaymentLanguage(req);

  if (process.env.NODE_ENV !== 'development') {
    return res.status(403).json({
      success: false,
      code: 'PAYMENT_DEBUG_DISABLED',
      params: {},
      message: getMessage(paymentLang, 'payment-messages.dev_mode_only')
    });
  }

  // Lấy order chưa thanh toán gần nhất.
  const orders = await Order.find({ isPaid: false, isDeleted: false })
    .select('_id totalPrice')
    .sort({ createdAt: -1 })
    .limit(1)
    .lean();

  if (orders.length === 0) {
    return res.status(400).json({
      success: false,
      code: 'PAYMENT_DEBUG_UNPAID_ORDER_NOT_FOUND',
      params: {},
      message: getMessage(paymentLang, 'errors.generic_error'),
    });
  }

  const order = orders[0];
  const orderId = order._id.toString();
  const amount = order.totalPrice;

  const vnpayAdapter = paymentService.adapters['vnpay'];
  if (!vnpayAdapter) {
    return res.status(400).json({
      success: false,
      code: 'PAYMENT_DEBUG_GATEWAY_UNAVAILABLE',
      params: { gateway: 'vnpay' },
      message: getMessage(paymentLang, 'payment-messages.gateway_adapter_not_found'),
    });
  }

  // Tạo payload kiểm thử.
  const createDate = new Date();
  const year = createDate.getFullYear();
  const month = String(createDate.getMonth() + 1).padStart(2, '0');
  const day = String(createDate.getDate()).padStart(2, '0');
  const hours = String(createDate.getHours()).padStart(2, '0');
  const minutes = String(createDate.getMinutes()).padStart(2, '0');
  const seconds = String(createDate.getSeconds()).padStart(2, '0');
  const vnpCreateDate = `${year}${month}${day}${hours}${minutes}${seconds}`;

  const txnRef = `${orderId}-${Date.now()}`;
  const amountForVnpay = Math.round(amount * 100);

  const testPayload = {
    vnp_Amount: String(amountForVnpay),
    vnp_BankCode: 'NCB',
    vnp_BankTranNo: 'TEST12345678',
    vnp_CardType: 'ATM',
    vnp_Command: 'pay',
    vnp_CreateDate: vnpCreateDate,
    vnp_CurrCode: 'VND',
    vnp_IpAddr: '127.0.0.1',
    vnp_Locale: 'vn',
    vnp_OrderInfo: `Thanhtoandonhang${orderId}`,
    vnp_OrderType: '190000',
    vnp_PayDate: vnpCreateDate,
    vnp_ResponseCode: '00',
    vnp_TmnCode: process.env.VNPAY_TMN_CODE,
    vnp_TransactionNo: 'TEST-' + Date.now(),
    vnp_TxnRef: txnRef,
    vnp_Version: '2.1.0',
  };

  // Sắp xếp trường và tính chữ ký.
  const sortedData = Object.keys(testPayload)
    .sort()
    .reduce((acc, key) => {
      acc[key] = testPayload[key];
      return acc;
    }, {});

  const signatureData = Object.keys(sortedData)
    .map(key => `${key}=${String(sortedData[key])}`)
    .join('&');

  const crypto = require('crypto');
  const secretKey = process.env.VNPAY_HASH_SECRET.trim();
  const signature = crypto.createHmac('sha512', secretKey)
    .update(signatureData)
    .digest('hex');

  const finalPayload = {
    ...testPayload,
    vnp_SecureHash: signature,
  };

  // Gửi webhook giả lập đến chính backend.
  try {
    const axios = require('axios');
    const backendUrl = `http://localhost:${process.env.PORT || 5000}`;
    const webhookUrl = `${backendUrl}/api/payments/webhook/vnpay`;

    const webhookResponse = await axios.post(webhookUrl, finalPayload, {
      headers: {
        'Content-Type': 'application/json',
      }
    });

    res.status(200).json({
      success: true,
      code: 'PAYMENT_DEBUG_WEBHOOK_COMPLETED',
      data: {
        orderId,
        webhookSucceeded: Boolean(webhookResponse.data.success),
      }
    });
  } catch (error) {
    console.error('[PAYMENT_DEBUG_WEBHOOK_ERROR]', error);
    res.status(500).json({
      success: false,
      code: 'PAYMENT_DEBUG_WEBHOOK_FAILED',
      params: {},
      message: getMessage(paymentLang, 'errors.generic_error'),
    });
  }
}));

// Tạo payload callback VNPAY có chữ ký để kiểm tra.
router.get('/debug/simulate-webhook', asyncHandler(async (req, res) => {
  const paymentLang = getPaymentLanguage(req);

  if (process.env.NODE_ENV !== 'development') {
    return res.status(403).json({
      success: false,
      code: 'PAYMENT_DEBUG_DISABLED',
      params: {},
      message: getMessage(paymentLang, 'payment-messages.dev_mode_only')
    });
  }

  // Lấy order chưa thanh toán gần nhất; không tự tạo order mới.
  const orders = await Order.find({ isPaid: false, isDeleted: false })
    .select('_id totalPrice')
    .sort({ createdAt: -1 })
    .limit(1)
    .lean();

  if (orders.length === 0) {
    return res.status(400).json({
      success: false,
      code: 'PAYMENT_DEBUG_UNPAID_ORDER_NOT_FOUND',
      params: {},
      message: getMessage(paymentLang, 'errors.generic_error'),
    });
  }

  const order = orders[0];
  const orderId = order._id.toString();
  const amount = order.totalPrice;

  // Tạo payload và chữ ký theo định dạng callback VNPAY.
  const vnpayAdapter = paymentService.adapters['vnpay'];
  if (!vnpayAdapter) {
    return res.status(400).json({
      success: false,
      code: 'PAYMENT_DEBUG_GATEWAY_UNAVAILABLE',
      params: { gateway: 'vnpay' },
      message: getMessage(paymentLang, 'payment-messages.gateway_adapter_not_found'),
    });
  }

  const createDate = new Date();
  const year = createDate.getFullYear();
  const month = String(createDate.getMonth() + 1).padStart(2, '0');
  const day = String(createDate.getDate()).padStart(2, '0');
  const hours = String(createDate.getHours()).padStart(2, '0');
  const minutes = String(createDate.getMinutes()).padStart(2, '0');
  const seconds = String(createDate.getSeconds()).padStart(2, '0');
  const vnpCreateDate = `${year}${month}${day}${hours}${minutes}${seconds}`;

  const txnRef = `${orderId}-${Date.now()}`;
  const amountForVnpay = Math.round(amount * 100); // VNPAY format

  const testPayload = {
    vnp_Amount: amountForVnpay.toString(),
    vnp_BankCode: 'NCB',
    vnp_BankTranNo: '12345678',
    vnp_CardType: 'ATM',
    vnp_Command: 'pay',
    vnp_CreateDate: vnpCreateDate,
    vnp_CurrCode: 'VND',
    vnp_IpAddr: '127.0.0.1',
    vnp_Locale: 'vn',
    vnp_OrderInfo: `Payment for order ${orderId}`,
    vnp_OrderType: '190000',
    vnp_PayDate: vnpCreateDate,
    vnp_ResponseCode: '00', // Thành công.
    vnp_ReturnUrl: process.env.VNPAY_RETURN_URL,
    vnp_TmnCode: process.env.VNPAY_TMN_CODE,
    vnp_TransactionNo: '12345678',
    vnp_TxnRef: txnRef,
    vnp_Version: '2.1.0',
  };

  // Sắp xếp trường trước khi tính chữ ký.
  const sortedData = Object.keys(testPayload)
    .sort()
    .reduce((acc, key) => {
      acc[key] = testPayload[key];
      return acc;
    }, {});

  // Tính chữ ký theo cách VNPAY yêu cầu.
  const signatureString = Object.keys(sortedData)
    .map(key => `${key}=${sortedData[key]}`)
    .join('&');

  const crypto = require('crypto');
  const secretKey = process.env.VNPAY_HASH_SECRET.trim();
  const signature = crypto.createHmac('sha512', secretKey)
    .update(signatureString)
    .digest('hex');

  const finalPayload = {
    ...testPayload,
    vnp_SecureHash: signature,
  };


  res.status(200).json({
    success: true,
    code: 'PAYMENT_DEBUG_WEBHOOK_PAYLOAD_CREATED',
    data: {
      orderId,
      amount,
    },
  });
}));

// Liệt kê các order chưa thanh toán.
router.get('/debug/orders', asyncHandler(async (req, res) => {
  const { limit = 10, page = 1 } = req.query;
  const skip = (page - 1) * limit;

  const orders = await Order.find({ isPaid: false, isDeleted: false })
    .select('_id totalPrice orderItems createdAt paymentMethod')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit))
    .lean();

  const total = await Order.countDocuments({ isPaid: false, isDeleted: false });

  res.status(200).json({
    success: true,
    data: {
      orders: orders.map(order => ({
        orderId: order._id.toString(),
        totalPrice: order.totalPrice,
        itemCount: order.orderItems?.length || 0,
        createdAt: order.createdAt,
        paymentMethod: order.paymentMethod,
      })),
      pagination: {
        total,
        limit: parseInt(limit),
        page: parseInt(page),
        pages: Math.ceil(total / limit),
      },
    },
  });
}));

// Tạo order kiểm thử.
router.post('/debug/create-test-order', asyncHandler(async (req, res) => {
  const { amount = 5000000, itemCount = 1 } = req.body;

  // Lấy sản phẩm đầu tiên trong cơ sở dữ liệu.
  let product = await Product.findOne().lean();

  if (!product) {
    return res.status(400).json({
      success: false,
      code: 'PAYMENT_DEBUG_PRODUCTS_UNAVAILABLE',
      message: getMessage(getPaymentLanguage(req), 'errors.generic_error'),
    });
  }

  // Tạo order kiểm thử.
  const testOrder = new Order({
    orderItems: [
      {
        name: product.name || 'Test Product',
        qty: itemCount,
        image: product.image || '',
        price: Math.floor(amount / itemCount),
        product: product._id,
      }
    ],
    itemsPrice: amount,
    taxPrice: 0,
    totalPrice: amount,
    isPaid: false,
    paymentMethod: 'card',
    shippingAddress: {
      name: 'Test Customer',
      phone: '0912345678',
      address: 'Test Address',
    },
  });

  await testOrder.save();

  res.status(201).json({
    success: true,
    data: {
      orderId: testOrder._id.toString(),
      orderItem: testOrder.orderItems[0],
      totalPrice: testOrder.totalPrice,
      isPaid: testOrder.isPaid,
    }
  });
}));

// Các route riêng tư yêu cầu đăng nhập; giới hạn 10 lần khởi tạo payment mỗi giờ cho mỗi người dùng.
router.post('/initiate', protect, initiatePaymentLimiter, paymentController.initiatePayment);
router.post('/create', protect, initiatePaymentLimiter, paymentController.initiatePayment); // Bí danh của /initiate.
router.post('/capture/:orderId', protect, paymentController.capturePayPalOrder);
router.get('/confirm/:orderId', protect, paymentController.confirmPayment);
router.get('/history/:orderId', protect, paymentController.getPaymentHistory);
router.get('/:paymentId', protect, paymentController.getPaymentDetails);
router.post('/:paymentId/refund', protect, admin, paymentController.refundPayment);

// Các endpoint quản trị.
router.get('/', protect, admin, paymentController.getAllPayments);

module.exports = router;
