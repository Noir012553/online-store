/**
 * Controller quản lý đơn hàng
 * Xử lý: tạo đơn hàng, cập nhật trạng thái, soft/hard delete
 * Hỗ trợ phân trang, tìm kiếm, quản lý khách hàng tự động
 */
const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const User = require('../models/User');
const Currency = require('../models/Currency');
const { withTimeout } = require('../utils/mongooseUtils');
const { broadcastNewOrder, broadcastOrderStatusUpdate, broadcastOrderDeleted, broadcastOrderRestored } = require('../socket/socketHandler');
const { getMessage } = require('../i18n/messages');
const { convertOrderAmount, getReportingCurrency } = require('../utils/orderRevenue');
const { calculateSelectedShipping } = require('../services/shippingService');
const { formatOrders, formatCheckoutSummary, formatReportingOrders } = require('../utils/currencyResponseFormatter');
const { getProductWeightInGrams } = require('../utils/productShippingWeight');
const { sendOrderPaymentSuccessEmail } = require('../services/emailService');
const { normalizePhone, phoneLookupQuery } = require('../utils/phone');
const { markOrderPaid, releaseReservedOrderInventory, reserveOrderInventory } = require('../services/inventoryService');
const paymentMethodService = require('../services/paymentMethodService');
const { getProviderRuntimeValue } = require('../services/providerRuntimeConfigCache');

const configuredOrderTimeout = Number(process.env.ORDER_QUERY_TIMEOUT_MS);
const ORDER_QUERY_TIMEOUT_MS = Number.isFinite(configuredOrderTimeout) && configuredOrderTimeout > 0
  ? configuredOrderTimeout
  : 30000;

const formatOrderResponse = async (orders, req) => {
  if (!req.query.currencyCode) return formatOrders(orders, req.locale);

  const reportingCurrency = await getReportingCurrency(req.query.currencyCode);
  return formatReportingOrders(orders, reportingCurrency, req.locale);
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildOrderListQuery = async (query, isDeleted) => {
  const filters = { isDeleted };
  const keyword = typeof query.keyword === 'string' ? query.keyword.trim() : '';

  if (keyword) {
    const expression = new RegExp(escapeRegex(keyword), 'i');
    const [customers, users] = await Promise.all([
      Customer.find({ $or: [{ name: expression }, { email: expression }, { phone: expression }] }).select('_id').lean(),
      User.find({ $or: [{ name: expression }, { username: expression }, { email: expression }] }).select('_id').lean(),
    ]);
    const matches = [
      { 'orderItems.name': expression },
      { 'shippingAddress.name': expression },
      { 'shippingAddress.phone': expression },
      { 'shippingAddress.address': expression },
      { customer: { $in: customers.map(({ _id }) => _id) } },
      { user: { $in: users.map(({ _id }) => _id) } },
    ];
    if (mongoose.Types.ObjectId.isValid(keyword)) {
      matches.push({ _id: keyword });
    } else if (/^[a-f\d]{8}$/i.test(keyword)) {
      matches.push({
        $expr: {
          $regexMatch: {
            input: { $toString: '$_id' },
            regex: `${keyword}$`,
            options: 'i',
          },
        },
      });
    }
    filters.$or = matches;
  }

  if (query.status === 'pending') Object.assign(filters, { isPaid: false, isDelivered: false });
  if (query.status === 'paid') Object.assign(filters, { isPaid: true, isDelivered: false });
  if (query.status === 'delivered') filters.isDelivered = true;
  if (query.paymentMethod && query.paymentMethod !== 'all') filters.paymentMethod = query.paymentMethod;

  return filters;
};

const getPagination = (query, defaultPageSize = 10) => {
  const page = Math.max(1, Number.parseInt(query.pageNumber, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize, 10) || defaultPageSize));
  return { page, pageSize };
};

const createOrderError = (lang, errorCode, messageKey, values = {}, params = {}) => {
  const error = new Error(getMessage(lang, messageKey, values));
  error.errorCode = errorCode;
  error.params = params;
  return error;
};

const roundCurrencyAmount = (amount, decimalPlaces) => {
  const multiplier = 10 ** decimalPlaces;
  return Math.round(amount * multiplier) / multiplier;
};

const convertFromCatalogCurrency = (amount, catalogCurrency, currencyCode, exchangeRates, decimalPlaces) => {
  return roundCurrencyAmount(
    convertOrderAmount(amount, catalogCurrency, currencyCode, exchangeRates),
    decimalPlaces
  );
};

const recalculateOrderItems = async (order, cartItems, shippingAddress, lang, res) => {
  const quantities = new Map();
  for (const item of cartItems) {
    const productId = String(item.productId || '');
    const quantity = Number(item.quantity);
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_PRODUCT_ID_REQUIRED', 'validation.product.idRequired');
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_INVALID_QUANTITY', 'validation.quantity.invalid');
    }
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
  }

  const products = await withTimeout(
    Product.find({ _id: { $in: [...quantities.keys()] }, isDeleted: false }),
    ORDER_QUERY_TIMEOUT_MS,
  );
  const productMap = new Map(products.map(product => [String(product._id), product]));
  const orderProducts = [];
  for (const [productId, quantity] of quantities) {
    const product = productMap.get(productId);
    if (!product) {
      res.status(404);
      throw createOrderError(lang, 'ORDER_PRODUCT_NOT_FOUND', 'api-errors.product_not_found');
    }
    if (product.countInStock < quantity) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_INSUFFICIENT_STOCK', 'errors.insufficient_stock');
    }
    orderProducts.push({ product, quantity });
  }

  const baseCurrencyCode = order.baseCurrencyCode;
  const currencyCode = order.currencyCode;
  const exchangeRates = order.exchangeRates || [];
  const couponSnapshot = order.appliedCoupon;
  const currencyCodes = [...new Set([
    baseCurrencyCode,
    currencyCode,
    ...orderProducts.map(({ product }) => product.baseCurrencyCode),
    ...(couponSnapshot?.couponCurrencyCode ? [couponSnapshot.couponCurrencyCode] : []),
  ])];
  const currencies = await withTimeout(
    Currency.find({ code: { $in: currencyCodes } }, { code: 1, decimalPlaces: 1, _id: 0 }).lean(),
    ORDER_QUERY_TIMEOUT_MS,
  );
  const decimalPlaces = new Map(currencies.map(currency => [currency.code, currency.decimalPlaces]));
  if (currencyCodes.some(code => !decimalPlaces.has(code))) {
    res.status(503);
    throw createOrderError(lang, 'ORDER_CURRENCY_CONFIG_UNAVAILABLE', 'common.error_request_title');
  }

  const hasExchangeRate = (fromCode, toCode) => fromCode === toCode || exchangeRates.some(rate =>
    (rate.fromCode === fromCode && rate.toCode === toCode)
      || (rate.fromCode === toCode && rate.toCode === fromCode));
  if (currencyCodes.some(code => !hasExchangeRate(code, baseCurrencyCode)
    || !hasExchangeRate(baseCurrencyCode, currencyCode))) {
    res.status(503);
    throw createOrderError(lang, 'ORDER_RATES_UNAVAILABLE', 'common.error_server_desc');
  }

  const toBaseCurrency = (amount, sourceCurrency) => convertFromCatalogCurrency(
    amount,
    sourceCurrency,
    baseCurrencyCode,
    exchangeRates,
    decimalPlaces.get(baseCurrencyCode),
  );
  const baseItemsPrice = orderProducts.reduce(
    (total, { product, quantity }) => total + toBaseCurrency(product.price * quantity, product.baseCurrencyCode),
    0,
  );

  let baseDiscount = 0;
  let appliedCoupon = null;
  if (couponSnapshot?.code) {
    const couponCurrencyCode = couponSnapshot.couponCurrencyCode;
    const baseMinimum = toBaseCurrency(couponSnapshot.couponMinOrderAmount || 0, couponCurrencyCode);
    if (baseItemsPrice < baseMinimum) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_COUPON_MINIMUM_NOT_REACHED', 'coupons.error_min_order_requirement');
    }
    const requestedDiscount = couponSnapshot.discountType === 'percentage'
      ? Math.round((baseItemsPrice * couponSnapshot.discountValue) / 100)
      : couponSnapshot.discountType === 'fixed'
        ? toBaseCurrency(couponSnapshot.discountValue, couponCurrencyCode)
        : 0;
    baseDiscount = Math.min(baseItemsPrice, Math.max(0, requestedDiscount));
    appliedCoupon = {
      ...(typeof couponSnapshot.toObject === 'function' ? couponSnapshot.toObject() : couponSnapshot),
      baseMinOrderAmount: baseMinimum,
      baseDiscountAmount: baseDiscount,
    };
  }

  let baseShippingFee = 0;
  if (order.shippingProvider || order.shippingService) {
    if (!order.shippingProvider || !order.shippingService || !shippingAddress?.districtId || !shippingAddress?.wardCode) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_SHIPPING_SELECTION_INVALID', 'shipping.missingParametersService');
    }
    const totalWeight = orderProducts.reduce(
      (weight, { product, quantity }) => weight + getProductWeightInGrams(product) * quantity,
      0,
    );
    try {
      baseShippingFee = await calculateSelectedShipping({
        providerCode: order.shippingProvider,
        serviceType: order.shippingService,
        from: { districtId: Number(getProviderRuntimeValue('ghn', 'GHN_WAREHOUSE_DISTRICT_ID')) || 1458 },
        to: { districtId: shippingAddress.districtId, wardCode: shippingAddress.wardCode },
        weight: Math.max(totalWeight, 100),
        value: baseItemsPrice,
        lang,
      });
    } catch (error) {
      res.status(502);
      throw createOrderError(lang, error.errorCode || 'ORDER_SHIPPING_FEE_UNAVAILABLE', 'shipping.cannotCalculateFee');
    }
  }

  const itemsPrice = convertFromCatalogCurrency(baseItemsPrice, baseCurrencyCode, currencyCode, exchangeRates, decimalPlaces.get(currencyCode));
  const discount = convertFromCatalogCurrency(baseDiscount, baseCurrencyCode, currencyCode, exchangeRates, decimalPlaces.get(currencyCode));
  const shippingFee = convertFromCatalogCurrency(baseShippingFee, baseCurrencyCode, currencyCode, exchangeRates, decimalPlaces.get(currencyCode));
  if (appliedCoupon) appliedCoupon.discountAmount = discount;

  const taxPrice = order.taxPrice || 0;
  const totalPrice = roundCurrencyAmount(
    Math.max(0, itemsPrice + taxPrice + shippingFee - discount),
    decimalPlaces.get(currencyCode),
  );
  const baseTotalPrice = roundCurrencyAmount(
    Math.max(0, baseItemsPrice + baseShippingFee - baseDiscount),
    decimalPlaces.get(baseCurrencyCode),
  );
  const orderItems = orderProducts.map(({ product, quantity }) => {
    const hasDiscount = Number.isFinite(product.originalPrice) && product.originalPrice > product.price;
    return {
      product: product._id,
      name: typeof product.name === 'object'
        ? product.name[getDefaultLanguage().code] || Object.values(product.name).find(Boolean) || product.name
        : product.name,
      qty: quantity,
      price: convertFromCatalogCurrency(product.price, product.baseCurrencyCode, currencyCode, exchangeRates, decimalPlaces.get(currencyCode)),
      ...(hasDiscount && {
        originalPrice: convertFromCatalogCurrency(product.originalPrice, product.baseCurrencyCode, currencyCode, exchangeRates, decimalPlaces.get(currencyCode)),
        discountPercentage: Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100),
      }),
      image: product.image || product.images?.[0] || '',
    };
  });

  return {
    orderItems,
    itemsPrice,
    discount,
    shippingFee,
    totalPrice,
    appliedCoupon,
    baseItemsPrice,
    baseDiscount,
    baseShippingFee,
    baseTotalPrice,
  };
};

/**
 * Cập nhật trạng thái đơn hàng (isPaid, isDelivered)
 * @route PUT /api/orders/:id/status
 * @access Private/Admin
 */
const updateOrder = asyncHandler(async (req, res) => {
  const order = await withTimeout(
    Order.findOne({ _id: req.params.id, isDeleted: false }),
    ORDER_QUERY_TIMEOUT_MS,
  );

  if (!order) {
    res.status(404);
    throw new Error(getMessage(req.lang, 'orders.order_not_found'));
  }

  const hasShipmentStarted = order.isPaid || order.isDelivered
    || (order.shipmentStatus && order.shipmentStatus !== 'pending')
    || order.ghnOrderCode || order.trackingNumber || order.shipmentCreatedAt;
  if (hasShipmentStarted) {
    res.status(409);
    const error = new Error(getMessage(req.lang, 'orders.order_cannot_be_edited'));
    error.errorCode = 'ORDER_CANNOT_BE_EDITED';
    error.exposeMessage = true;
    throw error;
  }

  if (req.body.cartItems && ['reserved', 'committed'].includes(order.inventoryStatus)) {
    res.status(409);
    const error = new Error(getMessage(req.lang, 'orders.order_cannot_be_edited'));
    error.errorCode = 'ORDER_CANNOT_BE_EDITED';
    error.exposeMessage = true;
    throw error;
  }

  const shippingAddress = req.body.shippingAddress;
  const nextShippingAddress = {
    ...(order.shippingAddress?.toObject ? order.shippingAddress.toObject() : order.shippingAddress),
    ...shippingAddress,
    name: shippingAddress.name.trim(),
    phone: normalizePhone(shippingAddress.phone),
    address: shippingAddress.address.trim(),
  };

  if (req.body.cartItems) {
    const totals = await recalculateOrderItems(order, req.body.cartItems, nextShippingAddress, req.lang, res);
    Object.assign(order, totals);
  }
  order.shippingAddress = nextShippingAddress;

  const updatedOrder = await withTimeout(order.save(), ORDER_QUERY_TIMEOUT_MS);
  try {
    const io = req.app.get('io');
    if (io) broadcastOrderStatusUpdate(io, updatedOrder);
  } catch (error) {
    console.warn('[OrderController.updateOrder] Failed to broadcast order update:', error.message);
  }

  res.json((await formatOrders([updatedOrder], req.locale))[0]);
});

const updateOrderStatus = asyncHandler(async (req, res) => {
  const lang = req.lang;
  const { id: orderId } = req.params;
  const { isPaid, isDelivered } = req.body;

  let order = await withTimeout(Order.findOne({ _id: orderId, isDeleted: false }), ORDER_QUERY_TIMEOUT_MS);

  if (!order) {
    res.status(404);
    throw new Error(getMessage(lang, 'orders.order_not_found'));
  }

  let updated = false;
  if (isPaid === true && !order.isPaid) {
    const paymentResult = await markOrderPaid(orderId, order.paymentMethod || 'cod');
    order = paymentResult.order;
    updated = true;
  } else if (isPaid === false && order.isPaid) {
    order.isPaid = false;
    order.paidAt = null;
    updated = true;
  }

  if (isDelivered === true && order.inventoryStatus === 'needs_review') {
    res.status(409);
    throw createOrderError(lang, 'ORDER_INVENTORY_REVIEW_REQUIRED', 'orders.order_cannot_be_edited');
  }

  if (isDelivered !== undefined && order.isDelivered !== isDelivered) {
    order.isDelivered = isDelivered;
    order.deliveredAt = isDelivered ? new Date() : null;
    updated = true;
  }

  if (updated) {
    const updatedOrder = await order.save();

    if (isPaid === true && updatedOrder.isPaid === true) {
      try {
        const notificationOrder = await Order.findById(updatedOrder._id)
          .populate('customer', 'name email phone')
          .populate('user', 'name email');
        await sendOrderPaymentSuccessEmail(notificationOrder, req.lang);
      } catch (emailError) {
        console.error('[OrderController.updateOrderStatus] Payment confirmation email failed:', emailError.message);
      }
    }

    // Real-time broadcast
    const io = req.app.get('io');
    if (io) {
      broadcastOrderStatusUpdate(io, updatedOrder);
    }

    res.json((await formatOrders([updatedOrder], req.locale))[0]);
  } else {
    res.json((await formatOrders([order], req.locale))[0]);
  }
});


/**
 * Tạo đơn hàng mới
 * Kiểm tra stock, tự động upsert khách hàng theo phone number
 * Hỗ trợ idempotency key để prevent duplicate orders
 * ⚠️ SECURITY: Backend recalculates totalPrice từ DB, không tin client
 * @route POST /api/orders
 * @access Private
 */
const addOrderItems = asyncHandler(async (req, res) => {
  const lang = req.lang;
  const {
    cartItems,
    couponCode,
    customerPhone,
    customerName,
    customerEmail,
    idempotencyKey,
    shippingAddress,
    shippingProvider,
    shippingService,
    paymentMethod,
  } = req.body;

  if (!cartItems || cartItems.length === 0) {
    res.status(400);
    throw createOrderError(lang, 'ORDER_NO_ITEMS', 'orders.error_cart_empty');
  }

  // ==================== IDEMPOTENCY CHECK ====================
  // If idempotencyKey provided, check if order already created with this key
  if (!req.isSummaryRequest && idempotencyKey) {
    const existingOrder = await withTimeout(
      Order.findOne({
        ...(req.user?._id && { user: req.user._id }),
        idempotencyKey,
        createdAt: { $gte: new Date(Date.now() - 3600000) } // 1 hour window
      }),
      5000
    );

    if (existingOrder) {
      // Return existing order to prevent duplicate
      return res.status(200).json({
        success: true,
        data: (await formatOrders([existingOrder], req.locale))[0],
        isDuplicate: true,
      });
    }
  }

  // ==================== BACKEND PRICE RECALCULATION ====================
  // Security: Query DB prices, DO NOT trust client totalPrice
  // Optimized: Use $in to fetch all products in 1 query instead of N queries
  const productMap = new Map();
  const productIdList = [];
  const cartItemsByProductId = new Map();

  for (const item of cartItems) {
    const productId = item.productId || item.product;
    const quantity = Number(item.quantity ?? item.qty);
    if (!productId) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_PRODUCT_ID_REQUIRED', 'validation.product.idRequired');
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_INVALID_QUANTITY', 'validation.quantity.invalid');
    }

    const key = String(productId);
    const existingItem = cartItemsByProductId.get(key);
    cartItemsByProductId.set(key, {
      ...item,
      quantity: (existingItem?.quantity || 0) + quantity,
    });
    if (!existingItem) productIdList.push(productId);
  }

  // Fetch all products in 1 query with $in operator
  const products = await withTimeout(
    Product.find({ _id: { $in: productIdList }, isDeleted: false }),
    ORDER_QUERY_TIMEOUT_MS
  );

  // Create map for quick lookup
  const productLookup = new Map(products.map(p => [String(p._id), p]));

  // Validate all products exist and check stock
  for (const [productId, item] of cartItemsByProductId) {
    const product = productLookup.get(productId);

    if (!product) {
      res.status(404);
      throw createOrderError(lang, 'ORDER_PRODUCT_NOT_FOUND', 'api-errors.product_not_found');
    }

    // Stock check
    if (product.countInStock < item.quantity) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_INSUFFICIENT_STOCK', 'errors.insufficient_stock', {}, {
        productId,
        availableStock: product.countInStock,
      });
    }

    productMap.set(productId, {
      product,
      quantity: item.quantity,
    });

  }

  let customerId = null;

  // Always try to create or find customer data
  if (!req.isSummaryRequest && (customerPhone || customerName || customerEmail)) {
    try {
      // Case 1: Phone provided - upsert by phone (most reliable for order creation)
      if (customerPhone) {
        const normalizedPhone = normalizePhone(customerPhone);
        const normalizedEmail = customerEmail ? customerEmail.toLowerCase().trim() : null;
        const customerAddress = [
          shippingAddress?.address,
          shippingAddress?.wardName,
          shippingAddress?.districtName,
          shippingAddress?.provinceName,
        ].filter(Boolean).join(', ');

        // Use findOneAndUpdate with upsert to avoid race condition
        const customer = await withTimeout(
          Customer.findOneAndUpdate(
            { ...phoneLookupQuery(normalizedPhone), isDeleted: false },
            {
              $set: {
                ...(customerName && { name: customerName }),
                ...(normalizedEmail && { email: normalizedEmail }),
                ...(customerAddress && { address: customerAddress }),
                phone: normalizedPhone,
                updatedAt: new Date()
              }
            },
            { returnDocument: 'after', upsert: true, runValidators: true }
          ),
          ORDER_QUERY_TIMEOUT_MS
        );
        customerId = customer._id;
      }
      // Case 2: Email provided but no phone - upsert by email
      else if (customerEmail) {
        const normalizedEmail = customerEmail.toLowerCase().trim();

        if (!customerName) {
          res.status(400);
          throw createOrderError(lang, 'CUSTOMER_NAME_REQUIRED', 'login.name_required');
        }

        // Generate a unique phone number if not provided
        const generatedPhone = `090${String(Math.floor(Math.random() * 10000000)).padStart(7, '0')}`;

        const customer = await withTimeout(
          Customer.findOneAndUpdate(
            { email: normalizedEmail, isDeleted: false },
            {
              $set: {
                name: customerName,
                email: normalizedEmail,
                ...(generatedPhone && !customerPhone && { phone: generatedPhone }), // Only set if we generated it
              }
            },
            { returnDocument: 'after', upsert: true, runValidators: true }
          ),
          ORDER_QUERY_TIMEOUT_MS
        );
        customerId = customer._id;
      }
      // Case 3: Only name provided - create new with generated email and phone
      else if (customerName) {
        const generatedPhone = `090${String(Math.floor(Math.random() * 10000000)).padStart(7, '0')}`;
        const generatedEmail = `customer-${Date.now()}-${Math.random().toString(36).substr(2, 9)}@generated.local`;

        const customer = new Customer({
          name: customerName,
          email: generatedEmail,
          phone: generatedPhone,
        });
        await customer.save();
        customerId = customer._id;
      }
    } catch (err) {
      // Handle duplicate key errors from unique indexes
      if (err.code === 11000) {
        const field = Object.keys(err.keyPattern)[0];
        res.status(409);
        throw createOrderError(lang, 'CUSTOMER_FIELD_IN_USE', 'common.error_generic');
      }
      throw err;
    }
  }

  // PHASE 3: Historical Currency Accuracy - Get current exchange rates
  const { currencyCode: requestedCurrencyCode } = req.body;
  let exchangeRates = [];

  if (typeof requestedCurrencyCode !== 'string' || !requestedCurrencyCode) {
    res.status(400);
    throw createOrderError(lang, 'ORDER_CURRENCY_REQUIRED', 'checkout.error_currency_required');
  }

  const currencyCode = requestedCurrencyCode.toUpperCase();
  const paymentCurrency = await Currency.findOne({ code: currencyCode, isActive: true }, { code: 1 }).lean();
  if (!paymentCurrency) {
    res.status(400);
    throw createOrderError(lang, 'ORDER_CURRENCY_NOT_FOUND', 'checkout.error_currency_not_found');
  }

  try {
    const ExchangeRate = require('../models/ExchangeRate');
    const rates = await withTimeout(
      ExchangeRate.find({ isActive: true }, { fromCode: 1, toCode: 1, rate: 1, rateUpdatedAt: 1, _id: 0 }),
      5000
    );
    exchangeRates = rates.map((rate) => ({
      fromCode: rate.fromCode,
      toCode: rate.toCode,
      rate: rate.rate,
      rateUpdatedAt: rate.rateUpdatedAt,
    }));
  } catch (err) {
    res.status(503);
    throw createOrderError(lang, 'ORDER_RATES_UNAVAILABLE', 'common.error_server_desc');
  }

  const baseCurrency = await Currency.findOne(
    { isActive: true, isDefault: true },
    { code: 1 }
  ).lean();

  if (!baseCurrency) {
    res.status(503);
    throw createOrderError(lang, 'ORDER_CURRENCY_CONFIG_UNAVAILABLE', 'common.error_request_title');
  }

  const baseCurrencyCode = baseCurrency.code;
  const getProductBaseCurrencyCode = (product) => product.baseCurrencyCode;
  const productBaseCurrencyCodes = Array.from(
    productMap.values(),
    ({ product }) => getProductBaseCurrencyCode(product)
  );

  if (productBaseCurrencyCodes.some((code) => typeof code !== 'string' || !/^[A-Z]{3}$/.test(code))) {
    res.status(422);
    throw createOrderError(lang, 'ORDER_PRODUCT_CURRENCY_INVALID', 'common.error_request_title');
  }

  const referencedCurrencyCodes = new Set([
    baseCurrencyCode,
    currencyCode,
    ...productBaseCurrencyCodes,
  ]);
  const currencyMetadata = await Currency.find(
    { code: { $in: Array.from(referencedCurrencyCodes) } },
    { code: 1, decimalPlaces: 1, _id: 0 }
  ).lean();
  const currencyDecimalPlaces = new Map(currencyMetadata.map((currency) => [currency.code, currency.decimalPlaces]));

  for (const code of referencedCurrencyCodes) {
    if (!currencyDecimalPlaces.has(code)) {
      res.status(503);
      throw createOrderError(lang, 'ORDER_CURRENCY_CONFIG_UNAVAILABLE', 'common.error_request_title');
    }
  }

  const hasExchangeRate = (fromCode, toCode) =>
    fromCode === toCode || exchangeRates.some(
      (rate) =>
        (rate.fromCode === fromCode && rate.toCode === toCode) ||
        (rate.fromCode === toCode && rate.toCode === fromCode)
    );

  for (const sourceCurrencyCode of referencedCurrencyCodes) {
    if (!hasExchangeRate(sourceCurrencyCode, baseCurrencyCode) || !hasExchangeRate(baseCurrencyCode, currencyCode)) {
      res.status(503);
      throw createOrderError(lang, 'ORDER_RATES_UNAVAILABLE', 'common.error_server_desc');
    }
  }

  const convertToBaseCurrency = (amount, sourceCurrencyCode) =>
    convertFromCatalogCurrency(
      amount,
      sourceCurrencyCode,
      baseCurrencyCode,
      exchangeRates,
      currencyDecimalPlaces.get(baseCurrencyCode)
    );
  const calculatedItemsPrice = Array.from(productMap.values()).reduce(
    (total, { product, quantity }) =>
      total + convertToBaseCurrency(product.price * quantity, getProductBaseCurrencyCode(product)),
    0
  );
  let appliedCoupon = null;
  let discountAmount = 0;

  if (couponCode) {
    const Coupon = require('../models/Coupon');
    const coupon = await withTimeout(
      Coupon.findOne({ code: couponCode.toUpperCase(), isDeleted: false, isActive: true }),
      ORDER_QUERY_TIMEOUT_MS
    );

    if (!coupon) {
      res.status(404);
      throw createOrderError(lang, 'ORDER_COUPON_NOT_FOUND', 'coupons.error_not_found');
    }

    const now = new Date();
    if (coupon.startDate > now || coupon.endDate < now) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_COUPON_EXPIRED', 'coupons.error_coupon_expired');
    }
    if (coupon.currentUses >= coupon.maxUses) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_COUPON_USAGE_LIMIT_REACHED', 'coupons.error_usage_limit_reached');
    }
    if (!coupon.currencyCode) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_COUPON_CURRENCY_INVALID', 'common.error_request_title');
    }

    const couponCurrencyCode = coupon.currencyCode.toUpperCase();
    if (!currencyDecimalPlaces.has(couponCurrencyCode) || !hasExchangeRate(couponCurrencyCode, baseCurrencyCode)) {
      res.status(503);
      throw createOrderError(lang, 'ORDER_RATES_UNAVAILABLE', 'common.error_server_desc');
    }
    const baseMinOrderAmount = convertToBaseCurrency(coupon.minOrderAmount, couponCurrencyCode);
    if (calculatedItemsPrice < baseMinOrderAmount) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_COUPON_MINIMUM_NOT_REACHED', 'coupons.error_min_order_requirement');
    }

    const requestedDiscountAmount = coupon.discountType === 'percentage'
      ? Math.round((calculatedItemsPrice * coupon.discountValue) / 100)
      : coupon.discountType === 'fixed'
        ? convertToBaseCurrency(coupon.discountValue, couponCurrencyCode)
        : 0;
    discountAmount = Math.min(calculatedItemsPrice, Math.max(0, requestedDiscountAmount));
    appliedCoupon = {
      code: coupon.code,
      couponId: coupon._id,
      couponCurrencyCode,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      couponMinOrderAmount: coupon.minOrderAmount,
      baseMinOrderAmount,
      baseDiscountAmount: discountAmount,
      discountAmount,
    };
  }

  let baseShippingFee = 0;

  if (shippingProvider || shippingService) {
    if (!shippingProvider || !shippingService || !shippingAddress?.districtId || !shippingAddress?.wardCode) {
      res.status(400);
      throw createOrderError(lang, 'ORDER_SHIPPING_SELECTION_INVALID', 'shipping.missingParametersService');
    }

    const totalWeight = Array.from(productMap.values()).reduce(
      (weight, { product, quantity }) => weight + (getProductWeightInGrams(product) * quantity),
      0
    );

    try {
      baseShippingFee = await calculateSelectedShipping({
        providerCode: shippingProvider,
        serviceType: shippingService,
        from: { districtId: Number(getProviderRuntimeValue('ghn', 'GHN_WAREHOUSE_DISTRICT_ID')) || 1458 },
        to: { districtId: shippingAddress.districtId, wardCode: shippingAddress.wardCode },
        weight: Math.max(totalWeight, 100),
        value: calculatedItemsPrice,
        lang,
      });
    } catch (error) {
      res.status(502);
      throw createOrderError(
        lang,
        error.errorCode || 'ORDER_SHIPPING_FEE_UNAVAILABLE',
        'shipping.cannotCalculateFee'
      );
    }
  }

  const convertedItemsPrice = convertFromCatalogCurrency(
    calculatedItemsPrice,
    baseCurrencyCode,
    currencyCode,
    exchangeRates,
    currencyDecimalPlaces.get(currencyCode)
  );
  const convertedShippingFee = convertFromCatalogCurrency(
    baseShippingFee,
    baseCurrencyCode,
    currencyCode,
    exchangeRates,
    currencyDecimalPlaces.get(currencyCode)
  );
  const convertedDiscountAmount = convertFromCatalogCurrency(
    discountAmount,
    baseCurrencyCode,
    currencyCode,
    exchangeRates,
    currencyDecimalPlaces.get(currencyCode)
  );

  if (appliedCoupon) {
    appliedCoupon.discountAmount = convertedDiscountAmount;
  }

  // ==================== FINAL TOTAL CALCULATION ====================
  const taxPrice = 0;
  const totalPrice = roundCurrencyAmount(
    Math.max(0, convertedItemsPrice + taxPrice + convertedShippingFee - convertedDiscountAmount),
    currencyDecimalPlaces.get(currencyCode)
  );
  const baseTotalPrice = roundCurrencyAmount(
    Math.max(0, calculatedItemsPrice + baseShippingFee - discountAmount),
    currencyDecimalPlaces.get(baseCurrencyCode)
  );
  const exchangeRateCapturedAt = new Date();

  // Map cartItems to orderItems with actual product data from DB
  const orderItems = Array.from(productMap.entries()).map(([productId, { product, quantity }]) => {
    const catalogCurrencyCode = getProductBaseCurrencyCode(product);
    const price = convertFromCatalogCurrency(
      product.price,
      catalogCurrencyCode,
      currencyCode,
      exchangeRates,
      currencyDecimalPlaces.get(currencyCode)
    );
    const hasProductDiscount = Number.isFinite(product.originalPrice) && product.originalPrice > product.price;
    const originalPrice = hasProductDiscount
      ? convertFromCatalogCurrency(
        product.originalPrice,
        catalogCurrencyCode,
        currencyCode,
        exchangeRates,
        currencyDecimalPlaces.get(currencyCode)
      )
      : undefined;

    return {
      product: product._id,
      name: typeof product.name === 'object' ? product.name[getDefaultLanguage().code] || Object.values(product.name).find(Boolean) || product.name : product.name,
      qty: quantity,
      price,
      ...(originalPrice !== undefined && {
        originalPrice,
        discountPercentage: Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100),
      }),
      image: product.image || product.images?.[0] || '',
    };
  });

  if (req.isSummaryRequest) {
    const summary = await formatCheckoutSummary({
      orderItems,
      itemsPrice: convertedItemsPrice,
      discount: convertedDiscountAmount,
      taxPrice,
      totalPrice,
      shippingFee: convertedShippingFee,
      appliedCoupon,
      currencyCode,
      baseCurrencyCode,
      baseItemsPrice: calculatedItemsPrice,
      baseDiscount: discountAmount,
      baseTotalPrice,
      baseShippingFee,
      exchangeRates,
    }, req.locale);

    return res.json({ success: true, data: summary });
  }

  const selectedPaymentMethod = paymentMethod || 'cod';
  const methodAvailable = await paymentMethodService.isPaymentMethodAvailable(selectedPaymentMethod);
  if (!methodAvailable) {
    res.status(409);
    const error = new Error('Selected payment method is unavailable.');
    error.errorCode = 'PAYMENT_METHOD_UNAVAILABLE';
    error.exposeMessage = true;
    throw error;
  }

  const order = new Order({
    orderItems,
    user: req.user._id,
    customer: customerId,
    itemsPrice: convertedItemsPrice,
    discount: convertedDiscountAmount,
    taxPrice,
    totalPrice,
    shippingFee: convertedShippingFee,
    appliedCoupon, // Store coupon used for audit trail
    shippingAddress, // ← Save shipping address for shipment creation
    shippingProvider, // ← Save shipping provider preference
    shippingService, // ← Save shipping service preference
    isPaid: false, // Mặc định chưa thanh toán
    isDelivered: false, // Mặc định chưa giao
    paymentMethod: selectedPaymentMethod, // ← Use provided payment method, default to COD
    idempotencyKey, // ← Store idempotency key for duplicate prevention
    currencyCode, // PHASE 3: Save currency code at order creation time
    baseCurrencyCode,
    baseItemsPrice: calculatedItemsPrice,
    baseDiscount: discountAmount,
    baseTotalPrice,
    baseShippingFee,
    exchangeRateCapturedAt,
    exchangeRates, // PHASE 3: Save exchange rates snapshot for historical accuracy
  });

  const createdOrder = await reserveOrderInventory(
    order,
    Array.from(productMap.values()),
    order.paymentMethod !== 'cod',
  );

  // Return populated order with customer data
  const populatedOrder = await withTimeout(
    Order.findById(createdOrder._id)
      .populate('customer', 'name email phone')
      .populate('user', 'username email name'),
    ORDER_QUERY_TIMEOUT_MS
  );

  // ==================== REAL-TIME BROADCAST ====================
  // Emit socket event để admin dashboard cập nhật tự động
  try {
    const io = req.app.get('io');
    if (io) {
      const formattedOrder = (await formatOrders([populatedOrder], req.locale))[0];
      broadcastNewOrder(io, {
        _id: populatedOrder._id,
        orderItems: populatedOrder.orderItems,
        customer: populatedOrder.customer,
        user: populatedOrder.user,
        totalPrice: populatedOrder.totalPrice,
        formattedTotalPrice: formattedOrder.formattedTotalPrice,
        currencyCode: populatedOrder.currencyCode,
        isPaid: populatedOrder.isPaid,
        isDelivered: populatedOrder.isDelivered,
        createdAt: populatedOrder.createdAt,
      });
    }
  } catch (err) {
    // Socket broadcast error không nên làm request fail
  }

  res.status(201).json({
    success: true,
    data: (await formatOrders([populatedOrder], req.locale))[0],
  });
});

/**
 * Lấy chi tiết đơn hàng theo ID
 * @route GET /api/orders/:id
 * @access Private
 */
const getOrderById = asyncHandler(async (req, res) => {
  const lang = req.lang;
  const isAdmin = req.user && (req.user.role === 'admin' || req.user.role === 'super-admin');
  const orderQuery = { _id: req.params.id, ...(!isAdmin && { isDeleted: false }) };

  const order = await withTimeout(
    Order.findOne(orderQuery)
      .populate('user', 'username email')
      .populate('customer', 'name email phone'),
    ORDER_QUERY_TIMEOUT_MS
  );

  if (order) {
    const isOwner = req.user && (
      String(order.user?._id || order.user || '') === String(req.user._id) ||
      (req.user.isEmailVerified && order.customer?.email && order.customer.email.toLowerCase() === req.user.email.toLowerCase())
    );

    if (!isOwner && !isAdmin) {
      res.status(403);
      throw new Error(getMessage(lang, 'auth.notAuthorized'));
    }

    res.json((await formatOrderResponse([order], req))[0]);
  } else {
    res.status(404);
    throw new Error(getMessage(lang, 'orders.order_not_found'));
  }
});

/**
 * Lấy danh sách đơn hàng của người dùng hiện tại (có phân trang)
 * @route GET /api/orders/myorders
 * @access Private
 * @param {string} lang - Ngôn ngữ (e.g., 'vi', 'en') để dịch product names từ cache
 *
 * Fallback: Nếu user không có orders (ví dụ orders cũ không có field user),
 * sẽ match orders theo customer email của user
 */
const getMyOrders = asyncHandler(async (req, res) => {
  const pageSize = 10;
  const page = Number(req.query.pageNumber) || 1;

  // Trước tiên, cố gắng lấy orders có user field
  let count = await withTimeout(Order.countDocuments({ user: req.user._id, isDeleted: false }), ORDER_QUERY_TIMEOUT_MS);
  let orders = await withTimeout(
    Order.find({ user: req.user._id, isDeleted: false })
      .populate('user', 'username email')
      .populate('customer', 'name email phone')
      .sort({ createdAt: -1 })
      .limit(pageSize)
      .skip(pageSize * (page - 1)),
    ORDER_QUERY_TIMEOUT_MS
  );

  // Fallback: Nếu user không có orders, match theo customer email (cho mock/old data)
  // Sử dụng aggregation pipeline để join với Customer collection
  if (orders.length === 0 && req.user.isEmailVerified && req.user.email) {

    const customerEmail = req.user.email.toLowerCase().trim();

    // Count total matching orders with aggregation
    const countResult = await withTimeout(
      Order.aggregate([
        {
          $match: { isDeleted: false }
        },
        {
          $lookup: {
            from: 'customers',
            localField: 'customer',
            foreignField: '_id',
            as: 'customerData'
          }
        },
        {
          $match: {
            'customerData.email': customerEmail
          }
        },
        {
          $count: 'total'
        }
      ]),
      ORDER_QUERY_TIMEOUT_MS
    );

    count = countResult.length > 0 ? countResult[0].total : 0;

    // Get paginated results with aggregation
    if (count > 0) {
      const aggregationResult = await withTimeout(
        Order.aggregate([
          {
            $match: { isDeleted: false }
          },
          {
            $lookup: {
              from: 'customers',
              localField: 'customer',
              foreignField: '_id',
              as: 'customerData'
            }
          },
          {
            $match: {
              'customerData.email': customerEmail
            }
          },
          {
            $lookup: {
              from: 'users',
              localField: 'user',
              foreignField: '_id',
              as: 'userData'
            }
          },
          {
            $sort: { createdAt: -1 }
          },
          {
            $skip: pageSize * (page - 1)
          },
          {
            $limit: pageSize
          }
        ]),
        ORDER_QUERY_TIMEOUT_MS
      );

      // Format results to match expected structure
      orders = aggregationResult.map(order => ({
        ...order,
        customer: order.customerData && order.customerData.length > 0 ? order.customerData[0] : null,
        user: order.userData && order.userData.length > 0 ? order.userData[0] : null
      }));

    } else {
      orders = [];
    }
  }


  const formattedOrders = await formatOrderResponse(orders, req);
  const totalsByCurrency = orders.reduce((totals, order) => {
    const currencyCode = order.currencyCode;
    if (!currencyCode || !Number.isFinite(order.totalPrice)) return totals;
    totals[currencyCode] = (totals[currencyCode] || 0) + order.totalPrice;
    return totals;
  }, {});
  const formattedSummary = await formatOrders(
    Object.entries(totalsByCurrency).map(([currencyCode, totalPrice]) => ({
      currencyCode,
      totalPrice,
      orderItems: [],
    })),
    req.locale
  );

  res.json({
    orders: formattedOrders,
    summary: {
      totalSpentByCurrency: formattedSummary.map(({ currencyCode, formattedTotalPrice }) => ({
        currencyCode,
        formattedTotalPrice,
      })),
    },
    page,
    pages: Math.ceil(count / pageSize),
  });
});

/**
 * Lấy tất cả đơn hàng (Admin only, có phân trang)
 * @route GET /api/orders
 * @access Private/Admin
 */
const getOrders = asyncHandler(async (req, res) => {
  const { page, pageSize } = getPagination(req.query);
  const query = await buildOrderListQuery(req.query, false);

  const count = await withTimeout(
    Order.countDocuments(query).maxTimeMS(ORDER_QUERY_TIMEOUT_MS),
    ORDER_QUERY_TIMEOUT_MS,
  );
  const orders = await withTimeout(
    Order.find(query)
      .populate({
        path: 'user',
        select: 'username email name',
        model: 'User'
      })
      .populate({
        path: 'customer',
        select: 'name email phone',
        model: 'Customer'
      })
      .sort({ createdAt: -1 })
      .limit(pageSize)
      .skip(pageSize * (page - 1))
      .maxTimeMS(ORDER_QUERY_TIMEOUT_MS)
      .lean(),
    ORDER_QUERY_TIMEOUT_MS
  );


  res.json({
    orders: await formatOrderResponse(orders, req),
    page,
    pages: Math.ceil(count / pageSize),
  });
});

/**
 * Xóa mềm đơn hàng (Admin only)
 * @route DELETE /api/orders/:id
 * @access Private/Admin
 */
const deleteOrder = asyncHandler(async (req, res) => {
  const lang = req.lang;
  const order = await withTimeout(Order.findOne({ _id: req.params.id, isDeleted: false }), ORDER_QUERY_TIMEOUT_MS);

  if (!order) {
    res.status(404);
    throw new Error(getMessage(lang, 'admin-controllers-messages.order_already_deleted'));
  }

  await releaseReservedOrderInventory(order._id);
  order.isDeleted = true;
  await order.save();

  // ==================== REAL-TIME BROADCAST ====================
  // Emit socket event để admin dashboard cập nhật tự động
  try {
    const io = req.app.get('io');
    if (io) {
      broadcastOrderDeleted(io, order._id.toString());
    }
  } catch (err) {
    // Socket broadcast error không nên làm request fail
  }

  res.json({
    message: getMessage(lang, 'admin-controllers-messages.order_deleted'),
  });
});

/**
 * Khôi phục đơn hàng đã xóa mềm (Admin only)
 * @route PUT /api/orders/:id/restore
 * @access Private/Admin
 */
const restoreOrder = asyncHandler(async (req, res) => {
  const lang = req.lang;
  const order = await withTimeout(Order.findById(req.params.id), ORDER_QUERY_TIMEOUT_MS);

  if (!order) {
    res.status(404);
    throw new Error(getMessage(lang, 'orders.order_not_found'));
  }

  if (!order.isDeleted) {
    res.status(400);
    throw new Error(getMessage(lang, 'admin-controllers-messages.order_not_deleted'));
  }

  order.isDeleted = false;
  const restoredOrder = await order.save();

  // ==================== REAL-TIME BROADCAST ====================
  // Emit socket event để admin dashboard cập nhật tự động
  try {
    const io = req.app.get('io');
    if (io) {
      const populatedOrder = await withTimeout(
        Order.findById(restoredOrder._id)
          .populate('customer', 'name email phone')
          .populate('user', 'username email name'),
        ORDER_QUERY_TIMEOUT_MS
      );

      broadcastOrderRestored(io, {
        _id: populatedOrder._id,
        orderItems: populatedOrder.orderItems,
        customer: populatedOrder.customer,
        user: populatedOrder.user,
        totalPrice: populatedOrder.totalPrice,
        isPaid: populatedOrder.isPaid,
        isDelivered: populatedOrder.isDelivered,
        createdAt: populatedOrder.createdAt,
      });
    }
  } catch (err) {
    // Socket broadcast error không nên làm request fail
  }

  res.json((await formatOrders([restoredOrder], req.locale))[0]);
});

/**
 * Lấy danh sách đơn hàng đã xóa mềm (Admin only)
 * @route GET /api/orders/deleted/list
 * @access Private/Admin
 */
const getDeletedOrders = asyncHandler(async (req, res) => {
  const { page, pageSize } = getPagination(req.query);
  const query = await buildOrderListQuery(req.query, true);

  const count = await withTimeout(Order.countDocuments(query), ORDER_QUERY_TIMEOUT_MS);
  const orders = await withTimeout(
    Order.find(query)
      .populate({
        path: 'user',
        select: 'username email name',
        model: 'User'
      })
      .populate({
        path: 'customer',
        select: 'name email phone',
        model: 'Customer'
      })
      .sort({ deletedAt: -1 })
      .limit(pageSize)
      .skip(pageSize * (page - 1)),
    ORDER_QUERY_TIMEOUT_MS
  );

  res.json({
    orders: await formatOrderResponse(orders, req),
    page,
    pages: Math.ceil(count / pageSize),
  });
});

/**
 * Cập nhật đơn hàng thành đã giao
 * @route PUT /api/orders/:id/deliver
 * @access Private/Admin
 */
const updateOrderToDelivered = asyncHandler(async (req, res) => {
  const orderId = req.params.id;

  const lang = req.lang;
  const order = await withTimeout(Order.findOne({ _id: orderId, isDeleted: false }), ORDER_QUERY_TIMEOUT_MS);

  if (!order) {
    res.status(404);
    throw new Error(getMessage(lang, 'orders.order_not_found'));
  }
  if (order.inventoryStatus === 'needs_review') {
    res.status(409);
    throw createOrderError(lang, 'ORDER_INVENTORY_REVIEW_REQUIRED', 'orders.order_cannot_be_edited');
  }

  order.isDelivered = true;
  order.deliveredAt = Date.now();

  const updatedOrder = await withTimeout(order.save(), ORDER_QUERY_TIMEOUT_MS);

  // ==================== REAL-TIME BROADCAST ====================
  // Emit socket event để admin dashboard & khách hàng cập nhật tự động
  try {
    const io = req.app.get('io');
    if (io) {
      // Populate customer data để broadcast
      const populatedOrder = await withTimeout(
        Order.findById(updatedOrder._id)
          .populate('customer', 'name email phone')
          .populate('user', 'username email name'),
        ORDER_QUERY_TIMEOUT_MS
      );

      broadcastOrderStatusUpdate(io, {
        _id: populatedOrder._id,
        customer: populatedOrder.customer,
        user: populatedOrder.user,
        isPaid: populatedOrder.isPaid,
        isDelivered: populatedOrder.isDelivered,
        deliveredAt: populatedOrder.deliveredAt,
        totalPrice: populatedOrder.totalPrice,
        createdAt: populatedOrder.createdAt,
      });
    }
  } catch (err) {
    // Socket broadcast error không nên làm request fail
  }

  res.json((await formatOrders([updatedOrder], req.locale))[0]);
});

/**
 * Xóa cứng đơn hàng (Admin only)
 * Xóa vĩnh viễn khỏi database
 * @route DELETE /api/orders/:id/hard
 * @access Private/Admin
 */
const hardDeleteOrder = asyncHandler(async (req, res) => {
  const lang = req.lang;
  const order = await withTimeout(Order.findById(req.params.id), ORDER_QUERY_TIMEOUT_MS);

  if (!order) {
    res.status(404);
    throw new Error(getMessage(lang, 'orders.order_not_found'));
  }
  if (!order.isDeleted) {
    res.status(409);
    throw new Error(getMessage(lang, 'admin-controllers-messages.order_not_deleted'));
  }

  await withTimeout(Order.findByIdAndDelete(req.params.id), ORDER_QUERY_TIMEOUT_MS);

  res.json({
    message: getMessage(lang, 'admin-controllers-messages.order_permanently_deleted'),
  });
});

const getOrderSummary = (req, res, next) => {
  req.isSummaryRequest = true;
  return addOrderItems(req, res, next);
};

module.exports = {
  addOrderItems,
  getOrderSummary,
  getOrderById,
  updateOrderToDelivered,
  getMyOrders,
  getOrders,
  deleteOrder,
  restoreOrder,
  getDeletedOrders,
  hardDeleteOrder,
  updateOrderStatus,
  updateOrder,
};
