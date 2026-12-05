module.exports = [
  { providerCode: 'cod', capability: 'payment-method', note: 'Phương thức thanh toán hiện có; catalog không bật/tắt checkout.' },
  { providerCode: 'vnpay', capability: 'available', note: 'Adapter sandbox/runtime hiện có; catalog không cấu hình credentials hoặc endpoint.' },
  { providerCode: 'paypal', capability: 'available', note: 'PayPal Checkout Sandbox, capture và xác minh webhook đã được tích hợp; chỉ bật sau khi cấu hình REST app và webhook.' },
];
