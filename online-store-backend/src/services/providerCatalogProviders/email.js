module.exports = [
  { code: 'smtp', category: 'email', name: 'SMTP', adapter: 'available', note: 'Backend có luồng gửi SMTP; hồ sơ này không thay đổi cấu hình SMTP runtime.' },
  {
    code: 'sendgrid', category: 'email', name: 'SendGrid', adapter: 'not-verified', note: 'Chưa xác minh adapter gửi độc lập; chưa thể kích hoạt từ catalog.',
    configurationSchema: [
      { key: 'EMAIL_HOST', label: 'SMTP host', type: 'select', required: true, options: ['smtp.sendgrid.net'], defaultValue: 'smtp.sendgrid.net' },
      { key: 'EMAIL_PORT', label: 'SMTP port', type: 'select', required: true, options: ['587', '465'], defaultValue: '587' },
      { key: 'EMAIL_USER', label: 'SMTP username (giá trị cố định)', type: 'select', required: true, options: ['apikey'], defaultValue: 'apikey' },
      { key: 'SENDGRID_API_KEY', label: 'API key (dùng làm SMTP password)', type: 'secret', required: true },
      { key: 'EMAIL_FROM', label: 'Địa chỉ gửi đã xác minh', type: 'text', required: true },
    ],
    setupGuide: { label: 'SendGrid SMTP', url: 'https://docs.sendgrid.com/for-developers/sending-email/getting-started-smtp', note: 'Chỉ dùng API key và sender đã xác minh cho môi trường staging.' },
  },
];
