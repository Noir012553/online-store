# Hướng dẫn chuyển tên miền cửa hàng

## Tóm tắt

Mua domain mới không tự chuyển website sang domain đó. Cần cấu hình DNS/hosting, cập nhật URL trong ứng dụng, rà soát các hostname được giới hạn trong mã nguồn và cập nhật callback tại những đối tác đang tích hợp.

`siteUrl` ở `/admin/settings` là cấu hình runtime cho origin cửa hàng. Backend dùng nó cho URL canonical/SEO, link cửa hàng trong email/redirect và allowlist CORS/Socket.IO. Refresh-token cookie dùng domain từ hostname của `siteUrl` (bỏ tiền tố `www`) để frontend và backend subdomain cùng domain có thể dùng phiên đăng nhập; chuyển sang domain mới sẽ yêu cầu người dùng đăng nhập lại. Origin được cache ngắn hạn ở backend và cập nhật ngay trên instance sau khi Super Admin lưu. Env `FRONTEND_URL` chỉ là fallback khi `siteUrl` chưa được cấu hình. Cấu hình này không tự thay đổi API host, DNS, Cloudflare Tunnel, biến môi trường hosting, build-time Next.js settings hoặc URL đã lưu tại đối tác. Form `/admin/deployment` quản lý các origin tham chiếu cho luồng deployment; form không tự cập nhật DNS hay cấu hình Vercel/Render/Cloudflare. Xem thêm `DEPLOYMENT_FLOW_SWITCHING_GUIDE.md` để biết chi tiết hiện trạng và giới hạn.

## Biến môi trường hay giao diện admin?

- Biến môi trường phù hợp cho giá trị bootstrap/fallback và cấu hình build/deploy. Admin của website không thể sửa `process.env` đang chạy trong Vercel, Render hay container. Thay đổi env thường cần redeploy hoặc restart dịch vụ.
- Giao diện admin có thể quản lý cấu hình runtime nếu backend có API được bảo vệ, lưu cấu hình có phiên bản, validate, audit và các thành phần trong ứng dụng thực sự đọc cấu hình runtime đó.
- Không nên cho phép sửa tùy ý mọi biến môi trường từ website. Chỉ mở allowlist đã đánh giá; không đưa secret xuống frontend, không ghi secret vào log hoặc Git.
- Một số giá trị không thể đổi nóng an toàn, ví dụ API origin được đóng gói lúc build hoặc cấu hình của nền tảng hosting. Chúng cần quy trình deploy riêng; giao diện admin không nên giả vờ đã áp dụng nếu mới chỉ lưu giá trị.
- Có thể giữ env làm fallback/giá trị khởi tạo, nhưng cần xác định rõ thứ tự ưu tiên giữa env và runtime setting, cách cache đồng bộ giữa các backend instance, health check và rollback.

## Checklist chuyển domain

### 1. Xác định phạm vi domain

Ghi rõ domain nào sẽ đổi:

- Domain frontend/cửa hàng.
- Domain backend/API.
- Domain CDN/ảnh, email hoặc các hostname dịch vụ khác.

Nếu chỉ đổi frontend và backend vẫn giữ nguyên hostname, phạm vi nhỏ hơn. Nếu domain gốc hết hạn và các subdomain backend/API cũng thuộc domain đó, cần chuyển cả backend và mọi callback phụ thuộc vào nó.

### 2. DNS, TLS và nền tảng hosting

- Xác minh quyền quản lý domain mới tại registrar/DNS provider.
- Cấu hình DNS và HTTPS/TLS; thêm domain vào hosting frontend/backend tương ứng.
- Nếu dùng Cloudflare Tunnel/Worker, kiểm tra zone, DNS records, routes, hostname ingress và Access policy. Không dùng public hostname đi qua Worker làm Tunnel origin nếu có thể tạo vòng lặp.
- Kiểm tra health của frontend và backend trên hostname mới trước khi chuyển traffic chính.
- Giữ domain cũ hoạt động trong giai đoạn chuyển tiếp nếu còn kiểm soát domain đó; chuẩn bị rollback. Nếu domain đã hết hạn và mất quyền quản lý, không thể dựa vào redirect từ domain cũ.

### 3. Cấu hình ứng dụng

Rà soát các cấu hình theo môi trường đang triển khai:

- Backend: `FRONTEND_URL`, `BACKEND_URL`, `GOOGLE_CALLBACK_URL_PROD`, `VNPAY_RETURN_URL`, `VNPAY_CALLBACK_URL`.
- Frontend build: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_API_BASE_URL` nếu API đổi, `NEXT_PUBLIC_SOCKET_URL` nếu Socket.IO đổi.
- Cập nhật `siteUrl` tại `/admin/settings` để canonical, sitemap và URL SEO/share dùng domain mới sau khi API backend tương ứng đã được triển khai.
- Kiểm tra cấu hình origin trong `/admin/deployment`; đây là cấu hình ứng dụng/deployment, không thay DNS hoặc cấu hình nhà cung cấp.
- Rà soát hostname cố định trong CORS, Socket.IO, API fallback, Next.js `allowedOrigins`/image hosts và các fallback URL của email. Cập nhật rồi deploy lại nếu có thay đổi trong source.
- Kiểm tra cookie domain/refresh token, OAuth redirect, API proxy/rewrites, ảnh, upload và websocket trên domain mới.

### 4. Cập nhật đối tác

Các mục sau phải được cập nhật ở dashboard/API của từng nhà cung cấp nếu URL tương ứng thay đổi:

| Đối tác/dịch vụ | Thông tin cần rà soát |
| --- | --- |
| Registrar/DNS provider | Nameserver hoặc DNS records cho frontend, backend/API và các hostname dịch vụ; không đổi nameserver nếu chưa có kế hoạch đã kiểm thử. |
| Vercel/Render hoặc hosting đang dùng | Custom domains, domain verification, HTTPS và URL backend/frontend. Lấy URL thật từ dashboard, không đoán URL. |
| Cloudflare | Zone, DNS, Worker routes, Tunnel ingress/origins và Access policy nếu domain/hostname nằm trong phạm vi chuyển đổi. Cần kiểm tra quyền API riêng. |
| Google Cloud OAuth | Authorized redirect URI/callback URL của backend; cập nhật URL chính xác theo cấu hình OAuth đang dùng. |
| VNPay | Return URL và IPN/callback URL trong merchant portal hoặc API được VNPay cấp; cập nhật cả cấu hình runtime đã lưu trong ứng dụng nếu có. Xác minh sandbox/production đúng môi trường. |
| PayPal (nếu sử dụng) | Webhook URL, return URL và cancel URL; URL đã lưu trong cấu hình ứng dụng không tự cập nhật theo `siteUrl`. |
| Email provider | Link xác minh/đặt lại mật khẩu, unsubscribe và domain gửi thư. Nếu đổi domain địa chỉ email, cấu hình SPF/DKIM/DMARC tại DNS provider. |
| Google Search Console (SEO) | Xác minh property/domain mới và gửi sitemap mới; kiểm tra canonical, robots và hreflang. Redirect từ domain cũ chỉ dùng được khi còn quyền kiểm soát domain cũ. |

Danh sách đối tác thực tế phụ thuộc những tích hợp cửa hàng đang bật. Không sửa URL callback trước khi backend mới sẵn sàng nhận request và xác minh chữ ký.

## Có thể dùng Node.js hoặc PowerShell không?

Có thể tự động hóa những bước mà nhà cung cấp có API hoặc CLI phù hợp, ví dụ một số thao tác DNS, Cloudflare, hosting và quản lý OAuth. Không có một lệnh Node/PowerShell chung để cập nhật mọi đối tác; quyền API, scope và các thao tác được hỗ trợ khác nhau. VNPay/PayPal hoặc cấu hình merchant có thể cần portal của đối tác hoặc hỗ trợ từ họ.

Nếu xây script vận hành:

1. Chỉ hỗ trợ provider/API đã xác minh và allowlist domain/project/zone cụ thể.
2. Dùng token quyền tối thiểu lấy từ secret store hoặc biến môi trường; không ghi token vào source, Markdown, Git, command history hay log.
3. Trước khi áp dụng, in diff các hostname/records/callback sắp thay đổi và yêu cầu xác nhận rõ ràng.
4. Ghi audit kết quả, xác minh API response, DNS/TLS và health check sau thay đổi; có kế hoạch rollback.
5. Không chạy lệnh shell tùy ý từ request giao diện admin. Nếu cần tích hợp UI, backend phải gọi adapter cố định với quyền tối thiểu và xác thực Super Admin.

## Kiểm tra sau khi chuyển

- Mở trang chủ, trang sản phẩm và ảnh; kiểm tra canonical, sitemap, robots và hreflang.
- Đăng nhập/refresh session; kiểm tra cookie, Google OAuth, API và Socket.IO.
- Kiểm tra link email thử nghiệm và callback của từng cổng thanh toán trong sandbox hoặc quy trình test được đối tác hỗ trợ.
- Theo dõi log và audit; xác nhận domain cũ không còn được tham chiếu ngoài các redirect có chủ đích.
- Chỉ kết luận chuyển đổi hoàn tất sau khi frontend, backend, callback và rollback đã được kiểm tra riêng.
