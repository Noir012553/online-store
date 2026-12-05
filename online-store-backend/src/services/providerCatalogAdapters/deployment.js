module.exports = [
  { providerCode: 'vercel', capability: 'control-plane', note: 'Frontend target trong luồng cutover production; trạng thái mode được hiển thị riêng từ control plane.' },
  { providerCode: 'render', capability: 'control-plane', note: 'Backend target trong luồng cutover production; trạng thái mode được hiển thị riêng từ control plane.' },
  { providerCode: 'cloudflare_tunnel', capability: 'control-plane', note: 'Luồng Tunnel được điều phối qua control plane; cấu hình tham chiếu không tự cập nhật Worker hoặc runner.' },
];
