module.exports = [
  {
    code: 'vercel', category: 'deploy', name: 'Vercel', adapter: 'not-implemented', note: 'Chưa có adapter deploy; cấu hình được lưu riêng và không tự triển khai.',
    configurationSchema: [
      { key: 'VERCEL_ACCESS_TOKEN', label: 'Access Token', type: 'secret', required: true, helpText: 'Tạo token trong Vercel Account Settings → Tokens; giới hạn quyền vào project staging cần thiết.' },
      { key: 'VERCEL_TEAM_ID', label: 'Team ID', type: 'text', helpText: 'Chỉ nhập khi project thuộc team; lấy ID team từ dashboard/API. Để trống với personal account.' },
      { key: 'VERCEL_PROJECT_ID', label: 'Project ID staging', type: 'text', required: true, helpText: 'Lấy trong Project Settings → General của project staging, không dùng tên project.' },
      { key: 'VERCEL_API_BASE_URL', label: 'API base URL', type: 'select', required: true, options: ['https://api.vercel.com'], defaultValue: 'https://api.vercel.com' },
      { key: 'VERCEL_DEPLOY_ENVIRONMENT', label: 'Môi trường deploy', type: 'select', required: true, options: ['preview'], defaultValue: 'preview', helpText: 'Chỉ cho phép Preview; không dùng Production trong cấu hình này.' },
      { key: 'VERCEL_STAGING_BRANCH', label: 'Branch staging', type: 'text', required: true, helpText: 'Tên branch Git đã liên kết với project và dùng cho Preview deployment.' },
      { key: 'VERCEL_STAGING_DOMAIN', label: 'Domain staging', type: 'url', helpText: 'URL HTTPS tùy chọn trỏ tới Preview/branch staging; không bắt buộc để tạo Preview deployment.' },
    ],
    setupGuide: { label: 'Vercel REST API', url: 'https://vercel.com/docs/rest-api#creating-an-access-token', note: 'Preview branch có thể dùng cho staging; không mặc định dùng Vercel Hobby cho cửa hàng thương mại, hãy xác minh điều khoản hiện hành. Cấu hình tại đây chưa tự deploy.' },
  },
  {
    code: 'render', category: 'deploy', name: 'Render', adapter: 'not-implemented', note: 'Chưa có adapter deploy; cấu hình được lưu riêng và không tự triển khai.',
    configurationSchema: [
      { key: 'RENDER_API_KEY', label: 'API key', type: 'secret', required: true, helpText: 'Tạo tại Account Settings → API Keys và chỉ cấp quyền cần thiết cho workspace/service staging.' },
      { key: 'RENDER_OWNER_ID', label: 'Workspace owner ID', type: 'text', helpText: 'ID workspace/owner, có thể xem từ thông tin service/API. Không phải tên workspace.' },
      { key: 'RENDER_SERVICE_ID', label: 'Service ID staging', type: 'text', required: true, helpText: 'ID của service staging; có thể lấy từ URL Dashboard hoặc kết quả API của service.' },
      { key: 'RENDER_API_BASE_URL', label: 'API base URL', type: 'select', required: true, options: ['https://api.render.com/v1'], defaultValue: 'https://api.render.com/v1' },
      { key: 'RENDER_STAGING_BRANCH', label: 'Branch staging', type: 'text', required: true, helpText: 'Branch đã cấu hình trong phần Build & Deploy của service Render staging.' },
      { key: 'RENDER_STAGING_URL', label: 'URL staging', type: 'url', helpText: 'URL HTTPS của service staging; Free web services có thể ngủ sau thời gian không hoạt động.' },
    ],
    setupGuide: { label: 'Render API', url: 'https://render.com/docs/api', note: 'Render Free có thể spin down sau 15 phút không có traffic và filesystem không bền vững; Preview Environments đa dịch vụ không có trên Free. Cấu hình tại đây chưa tự deploy.' },
  },
  {
    code: 'cloudflare_tunnel', category: 'deploy', name: 'Cloudflare Tunnel', adapter: 'launcher-only', note: 'Chỉ có launcher; chưa có adapter deploy/quản lý tuyến từ Settings.',
    configurationSchema: [
      { key: 'CLOUDFLARE_TUNNEL_ID', label: 'Tunnel ID', type: 'text', required: true, helpText: 'Lấy Tunnel ID trong Cloudflare Dashboard → Zero Trust → Networks → Tunnels → chọn tunnel cần dùng.' },
      { key: 'CLOUDFLARE_TUNNEL_TOKEN', label: 'Tunnel token', type: 'secret', required: true, helpText: 'Trong Zero Trust → Networks → Tunnels, chọn tunnel → Configure và sao chép token. Đây là thông tin bí mật; chỉ dùng tunnel staging.' },
      { key: 'CLOUDFLARE_TUNNEL_HOSTNAME', label: 'Hostname', type: 'text', required: true, helpText: 'Dùng hostname đã khai báo trong Public Hostname của tunnel staging ở Cloudflare Zero Trust.' },
    ],
  },
];
