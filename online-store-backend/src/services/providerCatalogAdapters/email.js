module.exports = [
  { providerCode: 'smtp', capability: 'available', note: 'Backend có luồng gửi SMTP; hồ sơ này không thay đổi cấu hình SMTP runtime.' },
  { providerCode: 'sendgrid', capability: 'not-verified', note: 'Chưa xác minh adapter gửi độc lập; chưa thể kích hoạt từ catalog.' },
];
