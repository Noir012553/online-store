module.exports = [
  { code: 'cod', category: 'payment', name: 'Thanh toán khi nhận hàng (COD)' },
  { code: 'vnpay', category: 'payment', name: 'VNPay' },
  {
    code: 'paypal', category: 'payment', name: 'PayPal',
    configurationSchema: [
      { key: 'PAYPAL_CLIENT_ID', label: 'Client ID Sandbox', type: 'text', required: true, helpText: 'Lấy Client ID của REST API app trong Apps & Credentials, chọn Sandbox.' },
      { key: 'PAYPAL_CLIENT_SECRET', label: 'Client Secret Sandbox', type: 'secret', required: true, helpText: 'Lấy Client Secret cùng REST API app Sandbox với Client ID.' },
      { key: 'PAYPAL_WEBHOOK_ID', label: 'Webhook ID Sandbox', type: 'text', required: true, placeholder: 'Nhập ID webhook Sandbox của REST API app này', helpText: 'Bắt buộc để xác minh webhook. Nếu app đã đủ 10 webhook, dùng lại ID của webhook Sandbox hiện có trong cùng REST API app.' },
      { key: 'PAYPAL_RETURN_URL', label: 'URL quay lại', type: 'url', helpText: 'Chọn URL của cửa hàng hoặc nhập URL khác. Route đã xử lý token PayPal ở trang /return.' },
      { key: 'PAYPAL_CANCEL_URL', label: 'URL hủy', type: 'url', helpText: 'Chọn URL của cửa hàng hoặc nhập URL khác. URL hủy không xác nhận đơn đã thanh toán.' },
      { key: 'PAYPAL_WEBHOOK_URL', label: 'URL webhook', type: 'url', helpText: 'Endpoint PayPal Sandbox đang xác minh chữ ký và cập nhật đơn; đăng ký đúng URL này trong ứng dụng PayPal.' },
    ],
    setupGuide: { label: 'PayPal REST Authentication & Sandbox', url: 'https://developer.paypal.com/api/rest/authentication/', note: 'Dùng Client ID và Client Secret của REST API app trong Apps & Credentials, ở chế độ Sandbox. Đăng ký URL webhook đã hiển thị và bật checkout sau khi lưu đủ cấu hình.' },
  },
];
