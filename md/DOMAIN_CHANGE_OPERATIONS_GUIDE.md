# Hướng dẫn chuyển tên miền cửa hàng

## Tóm tắt

Mua domain mới không tự chuyển website sang domain đó. Cần cấu hình DNS/hosting, cập nhật URL trong ứng dụng, rà soát các hostname được giới hạn trong mã nguồn và cập nhật callback tại những đối tác đang tích hợp.

`siteUrl` ở `/admin/settings` là cấu hình runtime cho origin cửa hàng và dùng cho URL canonical/SEO, link storefront cùng allowlist CORS/Socket.IO. Browser REST requests dùng cùng origin `/api`; Next.js rewrite trỏ tới `backend.<hostname storefront>` suy từ `NEXT_PUBLIC_SITE_URL` lúc build. `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` có thể override backend đích cho Builder rewrites, SSR và Socket.IO. `BACKEND_URL` ở backend vẫn khai báo API origin độc lập cho backend-generated links và callbacks. `FRONTEND_URL` chỉ là fallback khi `siteUrl` chưa được cấu hình. Refresh-token cookie dùng domain từ hostname của `siteUrl` (bỏ tiền tố `www`) để frontend và backend trên các subdomain cùng domain gốc có thể dùng phiên đăng nhập; chuyển sang domain mới sẽ yêu cầu người dùng đăng nhập lại. Lưu `siteUrl` không thay DNS, Cloudflare Tunnel/Worker, hosting, hostname public, URL SSR/rewrite đã đóng gói lúc build hoặc URL đối tác. Form `/admin/deployment` chuyển traffic giữa upstream Tunnel và Vercel/Render theo hostname public đã cấu hình trong Worker; origin Tunnel/backend/frontend trong form chỉ là upstream tham chiếu, không tự sửa DNS, Worker bindings/routes hay cấu hình nhà cung cấp. Vì vậy cần đồng bộ hostname public, origins và env ứng dụng trước khi cutover. Xem thêm `DEPLOYMENT_FLOW_SWITCHING_GUIDE.md`.

## Trạng thái phần code đã làm

- Dùng `branding.siteUrl` hiện có trong `/admin/settings` làm origin cửa hàng runtime; không thêm biến env để admin sửa trực tiếp.
- Backend nạp origin vào cache 10 giây, cập nhật ngay trên instance sau khi Super Admin lưu và dùng `FRONTEND_URL` làm fallback khi setting trống/không hợp lệ. Các instance khác tự đọc lại sau khi cache hết hạn.
- Browser REST requests dùng cùng origin `/api`, sau đó Next.js rewrite tới backend. Storefront suy backend từ `NEXT_PUBLIC_SITE_URL`; `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` override backend đích trong Builder. Socket.IO dùng biến này nếu được đặt, nếu không sẽ suy host từ hostname trình duyệt; `NEXT_PUBLIC_SOCKET_URL` vẫn là override riêng nếu Socket.IO ở host khác. Localhost dev dùng API ở cổng 5000.
- Express CORS và Socket.IO dùng cùng allowlist origin runtime, gồm biến thể `www`/apex; origin cũ trong `FRONTEND_URL` không còn được giữ lại khi có `siteUrl` hợp lệ. `localhost` chỉ được phép ngoài production.
- Backend suy ra hostname public API cùng quy ước khi tạo link unsubscribe. Email xác minh/đặt lại mật khẩu, redirect sau Google OAuth và trang hủy newsletter dùng origin runtime. Google OAuth callback URL vẫn là cấu hình env/đối tác.
- Refresh-token cookie dùng domain lấy từ hostname `siteUrl` (bỏ tiền tố `www`) để hỗ trợ frontend và backend subdomain cùng domain. Khi chuyển domain, người dùng cần đăng nhập lại.
- Các fetch SSR/ISR và Next.js rewrites suy backend từ `NEXT_PUBLIC_SITE_URL` tại build time; trên Builder, `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` có thể override đích này. Cần rebuild khi đổi storefront domain hoặc backend override. Cấu hình hosting, DNS/Tunnel/Worker, hostname ảnh và ảnh optimizer cũng cần rà soát riêng khi cutover.
- Kiểm thử backend liên quan đến origin, CORS, auth cookie, email và newsletter đã qua trước đó; kiểm thử hiện tại cần chạy lại sau các thay đổi frontend. Chưa xác minh trực tiếp admin preview nếu Tunnel trả 530.
- Partner callbacks/webhooks và các dashboard đối tác vẫn deferred; không tự sửa trong code.

## Biến môi trường hay giao diện admin?

- Biến môi trường phù hợp cho fallback và cấu hình build/deploy. Admin website không thể sửa `process.env` đang chạy trên Vercel, Render hay container; thay env thường cần redeploy hoặc restart.
- Giao diện admin hiện quản lý `siteUrl` runtime qua API Super Admin có version, validation và audit; chỉ các consumer đã nối với cấu hình này thay đổi theo.
- Không cho phép sửa tùy ý mọi biến môi trường từ website. Chỉ mở allowlist đã đánh giá; không đưa secret xuống frontend, không ghi secret vào log hoặc Git.
- Browser REST gọi same-origin `/api`; Next.js rewrite dùng backend suy từ `NEXT_PUBLIC_SITE_URL` tại build. `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` là override riêng cho Builder, dùng cho rewrite/SSR/Socket.IO. `/admin/deployment` chỉ chuyển nguồn traffic theo hostname Worker đã cấu hình, không đổi hostname public hay DNS. Giao diện `/admin/settings` chỉ lưu `siteUrl`, không báo rằng toàn bộ domain đã chuyển.
- `FRONTEND_URL` là fallback khi `siteUrl` trống; `NEXT_PUBLIC_SITE_URL` là fallback SEO và backend SSR/rewrite theo quy ước `backend.<hostname storefront>`. Builder có thể ghi đè backend đích riêng bằng `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN`.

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

- Backend: `FRONTEND_URL` là fallback cho origin storefront khi `siteUrl` trống; `BACKEND_URL` khai báo riêng origin API/backend cho backend-generated links và callbacks. OAuth/payment callbacks vẫn cấu hình riêng.
- Frontend: browser REST gọi same-origin `/api`; rewrite và SSR suy API từ `NEXT_PUBLIC_SITE_URL` theo quy ước `backend.<hostname storefront>`. Chỉ riêng Builder mới cần `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` nếu backend preview không theo quy ước đó; biến này cũng là backend origin mặc định của Socket.IO. `NEXT_PUBLIC_SOCKET_URL` vẫn có thể override Socket.IO riêng.
- Lưu `siteUrl` tại `/admin/settings`. Backend dùng origin runtime này cho sitemap/SEO, link storefront, CORS và Socket.IO; cookie đăng nhập dùng domain của `siteUrl` để hỗ trợ subdomain.
- `/admin/deployment` chỉ lưu origin tham chiếu cho luồng deployment; không đổi DNS hoặc cấu hình nhà cung cấp.
- CORS backend cho phép storefront theo `siteUrl`. REST API qua rewrite `/api` cùng origin không cần ngoại lệ CORS Builder. Nếu Builder cần gọi API trực tiếp cross-origin hoặc dùng Socket.IO, backend phải có `BUILDER_PREVIEW_ORIGIN_SUFFIXES`; biến này cho phép origin HTTPS kết thúc bằng các suffix đã cấu hình. `.builderio.dev,.builderio.xyz` cho phép mọi Builder preview dưới hai suffix đó, nên chỉ bật nếu chấp nhận phạm vi này. Next.js image hosts lấy từ URL R2 public; `NEXT_PUBLIC_*` cần đặt trước build/deploy.
- Kiểm tra OAuth callback, cookie domain/refresh token, API proxy, ảnh, upload và websocket. Người dùng sẽ cần đăng nhập lại sau khi domain đổi.

### Env key đã tìm thấy trong source

Danh sách dưới đây là tên key được quét từ source, không khẳng định key nào đang có giá trị trong từng môi trường. Chỉ cập nhật key có liên quan tới hostname thực sự thay đổi:

| Nhóm | Key | Khi nào rà soát |
| --- | --- | --- |
| Domain storefront | `FRONTEND_URL` | Fallback khi `siteUrl` trong admin trống. |
| Backend/API | `BACKEND_URL` | Origin backend độc lập; dùng cho callback suggestions, SSR/docs/tooling và backend-generated links. Không tự suy từ domain storefront. |
| Frontend build | `NEXT_PUBLIC_SITE_URL` | Storefront origin cho SEO và backend mặc định SSR/rewrites `backend.<hostname storefront>`; cần đồng bộ nếu domain storefront đổi. |
| Builder frontend | `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` | Override tùy chọn backend origin cho Builder rewrites, SSR và Socket.IO; đặt trước build nếu preview cần backend khác backend suy từ `NEXT_PUBLIC_SITE_URL`. Không phải secret. |
| Socket.IO | `NEXT_PUBLIC_SOCKET_URL` | Override riêng nếu Socket.IO dùng host khác backend; khi không đặt, frontend dùng backend origin hiện hành. |
| Backend CORS | `BUILDER_PREVIEW_ORIGIN_SUFFIXES` | Cho phép Builder preview gọi trực tiếp REST/Socket.IO cross-origin. Không cần cho REST qua same-origin `/api`; suffix rộng như `.builderio.dev,.builderio.xyz` cho phép mọi origin HTTPS kết thúc bằng các suffix đó. |
| Google OAuth | `GOOGLE_CALLBACK_URL_PROD`, `GOOGLE_CALLBACK_URL_DEV` | Chỉ khi callback URL của môi trường tương ứng đổi; phải đồng bộ với cấu hình OAuth bên ngoài. |
| VNPay | `VNPAY_RETURN_URL`, `VNPAY_CALLBACK_URL` | Chỉ khi URL callback đổi; phải đồng bộ với cấu hình merchant bên ngoài. |
| CDN/ảnh R2 | `NEXT_PUBLIC_R2_PUBLIC_BASE_URL`, `R2_PUBLIC_BASE_URL`, `R2_PUBLIC_BASE_URL_2` đến `R2_PUBLIC_BASE_URL_9` | Chỉ khi public hostname của ảnh/CDN đổi. Các suffix R2 được tạo động trong source; frontend image optimizer chỉ cho phép host lấy từ các URL này. |
| Cloudflare frontend debug | `NEXT_PUBLIC_CLOUDFLARE_FRONTEND_HOST` | Hostname tùy chọn để trang debug nhận diện frontend; không ảnh hưởng routing. |
| Control plane deployment | `DEPLOYMENT_ROUTER_URL` | Không đổi theo domain storefront; chỉ đổi nếu URL router/control plane deployment đổi. |
| Endpoint dịch vụ khác | `GHN_API_URL`, `EMAIL_HOST`, `REDIS_URL` | API vận chuyển, SMTP host và Redis; không đổi chỉ vì domain cửa hàng đổi. |
| Test/tooling | `API_BASE_URL`, `BASE_URL`, `EXPORT_BACKEND_BASE_URL`, `TEST_API_BASE_URL`, `TEST_BASE_URL` | Chỉ rà soát cho test, script hoặc export job ở môi trường tương ứng. |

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
