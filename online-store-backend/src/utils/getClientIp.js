/** Lấy IP client; request qua Cloudflare Tunnel ưu tiên header cf-connecting-ip. */
function getClientIp(req) {
  return req.headers['cf-connecting-ip'] || req.ip || '0.0.0.0';
}

module.exports = { getClientIp };
