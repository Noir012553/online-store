# Hướng dẫn chuyển tên miền cửa hàng

## Tóm tắt

Mua domain mới không tự chuyển website sang domain đó. Cần cấu hình DNS/hosting, cập nhật URL trong ứng dụng, rà soát các hostname được giới hạn trong mã nguồn và cập nhật callback tại những đối tác đang tích hợp.

`siteUrl` ở bước `/admin/domain` (Quản lý đổi tên miền) là cấu hình runtime cho storefront, dùng cho URL canonical/SEO, link cửa hàng, allowlist CORS/Socket.IO và cookie đăng nhập. Browser REST requests dùng cùng origin `/api`; Next.js rewrite, SSR và Socket.IO dùng chung backend origin được resolve lúc build theo thứ tự `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` → `BACKEND_URL` → `https://backend.<hostname của FRONTEND_URL>` (development có fallback localhost). `BACKEND_URL` chỉ cần khi API dùng hostname khác quy ước này. `NEXT_PUBLIC_SITE_URL` là storefront origin cho SEO/fallback, không tự quyết định backend origin. Backend cũng ưu tiên `BACKEND_URL`, sau đó suy backend host từ storefront runtime hoặc `FRONTEND_URL`. `FRONTEND_URL` là fallback storefront phía backend khi `siteUrl` chưa được cấu hình, đồng thời là đầu vào để frontend build suy backend/API hostname theo quy ước. Refresh-token cookie dùng domain từ hostname của `siteUrl` (bỏ tiền tố `www`); đổi domain có thể yêu cầu người dùng đăng nhập lại. Lưu `siteUrl` không thay DNS, Cloudflare Tunnel/Worker, hosting, hostname public, URL đã đóng gói lúc build hoặc URL đối tác. Form `/admin/deployment` chỉ lưu upstream tham chiếu, không tự sửa DNS, Worker bindings/routes hay cấu hình nhà cung cấp. Xem thêm `DEPLOYMENT_FLOW_SWITCHING_GUIDE.md`.

## Trạng thái phần code đã làm

- Dùng `branding.siteUrl` hiện có trong `/admin/domain` làm origin cửa hàng runtime; không thêm biến env để admin sửa trực tiếp.
- Backend nạp origin vào cache 10 giây, cập nhật ngay trên instance sau khi Super Admin lưu và dùng `FRONTEND_URL` làm fallback khi setting trống/không hợp lệ. Các instance khác tự đọc lại sau khi cache hết hạn.
- Browser REST requests dùng same-origin `/api`; rewrite, SSR và Socket.IO cùng dùng backend origin đã resolve từ `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` → `BACKEND_URL` → `FRONTEND_URL` theo quy ước `https://backend.<hostname storefront>` → localhost development. Backend origin frontend được chốt lúc build; đổi `branding.siteUrl` trong Admin không tự cập nhật bundle frontend.
- Express CORS và Socket.IO dùng cùng allowlist origin runtime, gồm biến thể `www`/apex; origin cũ trong `FRONTEND_URL` không còn được giữ lại khi có `siteUrl` hợp lệ. `localhost` chỉ được phép ngoài production.
- Backend suy ra hostname public API cùng quy ước khi tạo link unsubscribe. Email xác minh/đặt lại mật khẩu, redirect sau Google OAuth và trang hủy newsletter dùng origin runtime. Google OAuth callback URL vẫn là cấu hình env/đối tác.
- Refresh-token cookie dùng domain lấy từ hostname `siteUrl` (bỏ tiền tố `www`) để hỗ trợ frontend và backend subdomain cùng domain. Khi chuyển domain, người dùng cần đăng nhập lại.
- SSR/ISR, Next.js rewrites và Socket.IO dùng cùng backend origin đã resolve lúc build theo thứ tự Builder override → `BACKEND_URL` → `FRONTEND_URL` theo quy ước `backend.<hostname storefront>`. Cần rebuild/redeploy frontend nếu đổi `FRONTEND_URL` hoặc override. Đổi `branding.siteUrl` không tự đổi origin đã đóng gói; vẫn cần rà soát hosting, DNS/Tunnel/Worker, hostname ảnh và image optimizer riêng khi cutover.
- Kiểm thử backend liên quan đến origin, CORS, auth cookie, email và newsletter đã qua trước đó; kiểm thử hiện tại cần chạy lại sau các thay đổi frontend. Chưa xác minh trực tiếp admin preview nếu Tunnel trả 530.
- Partner callbacks/webhooks và các dashboard đối tác vẫn deferred; không tự sửa trong code.

## Biến môi trường hay giao diện admin?

- Biến môi trường phù hợp cho fallback và cấu hình build/deploy. Admin website không thể sửa `process.env` đang chạy trên Vercel, Render hay container; thay env thường cần redeploy hoặc restart.
- Giao diện admin hiện quản lý `siteUrl` runtime qua API Super Admin có version, validation và audit; chỉ các consumer đã nối với cấu hình này thay đổi theo.
- Không cho phép sửa tùy ý mọi biến môi trường từ website. Chỉ mở allowlist đã đánh giá; không đưa secret xuống frontend, không ghi secret vào log hoặc Git.
- Browser REST gọi same-origin `/api`; Next.js rewrite, SSR và Socket.IO dùng cùng backend origin được resolve từ `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN`, `BACKEND_URL`, hoặc suy từ `FRONTEND_URL` theo quy ước `https://backend.<hostname storefront>` khi build. `/admin/deployment` chỉ chuyển nguồn traffic theo hostname Worker đã cấu hình, không đổi hostname public hay DNS. Giao diện `/admin/domain` chỉ lưu `siteUrl`, không báo rằng toàn bộ domain đã chuyển. Quản lý đổi tên miền là bước riêng sau bước Chuyển luồng deploy trong quy trình Admin.
- `FRONTEND_URL` là fallback khi `siteUrl` trống và đầu vào để frontend suy API hostname lúc build; `NEXT_PUBLIC_SITE_URL` cung cấp storefront origin cho SEO/fallback. `BACKEND_URL` là HTTPS origin backend/API tùy chọn khi hostname khác quy ước; `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` ghi đè cao nhất trên Builder. Đảm bảo backend hostname tương thích với CORS, cookie và Socket.IO.

## Runbook: chuyển hai domain mua tại Nhân Hòa

Domain đã chốt: `manln.ap.vn` là storefront production và `manln.io.vn` là domain kiểm thử/staging. Giữ nguyên zone/domain cũ trong giai đoạn chuyển tiếp để rollback; không ghi mật khẩu, API token, Tunnel token hoặc Access secret vào tài liệu này. Backend/API host và nơi chạy backend vẫn phải xác nhận từ cấu hình/provider thực tế trước khi thay đổi routing.

### 1. Chọn vai trò của hai domain trước

Khuyến nghị an toàn cho cấu hình hiện tại:

| Vai trò | Hostname | Cấu hình liên quan |
| --- | --- | --- |
| Storefront production | `https://manln.ap.vn` | `/admin/domain` → `branding.siteUrl`; `NEXT_PUBLIC_SITE_URL` là fallback SEO |
| Backend/API production | Chưa chốt | Lấy origin đã provision từ dashboard/provider; cấu hình `BACKEND_URL` và Worker public backend host riêng nếu dùng Worker |
| Storefront kiểm thử/staging | `https://manln.io.vn` | Chỉ dùng sau khi provision DNS/hosting/staging; không tự biến thành API host |

**Không mặc định dùng `manln.io.vn` làm API host của storefront production.** Backend đặt refresh-cookie theo domain storefront, còn Socket.IO kết nối trực tiếp tới backend origin; hai domain gốc khác nhau có thể làm cookie cross-site/Socket.IO không hoạt động như cấu hình cùng domain. Hostname backend/API production chưa chốt; lấy từ provider sau khi custom domain được provision. Nếu sau này chọn API trên `manln.io.vn`, phải kiểm thử đăng nhập/refresh, cookie, CORS, Socket.IO, checkout và OAuth trên staging trước khi cutover.

Trong mã hiện tại, Worker có đúng một public frontend host và một public backend host; hai hostname phải khác nhau. Hai domain cùng muốn hiển thị hai storefront độc lập hoặc hai frontend alias không được tự hỗ trợ chỉ bằng cách thêm DNS; cần có kế hoạch redirect/Worker routing riêng.

Trước khi tiếp tục, ghi lại: tên đầy đủ của hai domain, vai trò từng hostname, frontend/backend provider, mode traffic hiện tại (`tunnel` hay `vercel-render`), quyền quản lý Cloudflare zone/Worker/Tunnel và ai có quyền rollback. Lấy origin backend từ dashboard provider, không đoán URL. Tài liệu trạng thái hiện ghi production Worker dùng route theo hostname; xác minh trạng thái đang chạy ngay trước khi thay đổi.

### 2. Thêm từng domain vào Cloudflare và chuẩn bị DNS

Nếu muốn Cloudflare quản lý DNS/Tunnel/Worker cho mỗi domain gốc:

1. Đăng nhập Cloudflare, xác nhận zone `manln.ap.vn` đã active. Onboard `manln.io.vn` riêng nếu staging cũng cần Cloudflare; mỗi zone có cặp nameserver riêng, không lấy cặp của domain kia và không dùng nameserver Cloudflare mẫu từ Internet.
2. Trước khi đổi nameserver, kiểm kê toàn bộ record đang dùng: `A`, `AAAA`, `CNAME`, `MX`, `TXT` (SPF/DKIM/DMARC, xác minh Google/OAuth), subdomain API/CDN và các record TXT xác minh khác. Cloudflare scan có thể thiếu record; tạo/đối chiếu thủ công. Nếu domain chưa có dịch vụ email thì không tạo MX theo phỏng đoán.
3. Nếu DNSSEC đang bật ở registrar/provider DNS cũ, xử lý DS/DNSSEC theo hướng dẫn của Cloudflare trước khi chuyển; cấu hình DS cũ lệch với nameserver mới có thể làm domain không phân giải được. Bật lại DNSSEC chỉ sau khi Cloudflare zone active và cấu hình DS mới đã đồng bộ.
4. Giữ zone cũ và DNS cũ hoạt động trong thời gian chuyển tiếp. Không xóa domain cũ, zone cũ hoặc Tunnel cũ trước khi hostname mới được xác minh.

Nhân Hòa hướng dẫn thao tác đổi nameserver trong hệ thống DNS của họ tại [`zonedns.vn`](https://zonedns.vn/): đăng nhập → chọn đúng domain → **Đổi DNS** → nhập chính xác nameserver được Cloudflare cấp cho domain đó → cập nhật. Làm riêng cho từng domain cần chuyển DNS. Thao tác này đổi nơi quản lý DNS; sau khi Cloudflare trở thành authoritative, các record phải được quản lý ở Cloudflare, không phải ở DNS cũ của Nhân Hòa. Xác minh trạng thái zone trong Cloudflare và có thể tra cứu nameserver qua [`whois.nhanhoa.com`](https://whois.nhanhoa.com/). Không có thời gian lan truyền cố định bảo đảm; đợi trạng thái authoritative cập nhật trước khi tiếp tục.

### 3. Cấu hình hostname public và upstream đúng lớp

**Nếu production đang đi qua Cloudflare Worker** (như cấu hình được ghi nhận trong repo):

1. Thêm custom domain vào hosting frontend/backend tương ứng và chờ TLS/HTTPS sẵn sàng trước khi chuyển traffic. Với Vercel/Render, khai báo hostname trong đúng project/service và lấy origin backend thật từ dashboard.
2. Cấu hình Worker production variables `DEPLOYMENT_PUBLIC_FRONTEND_HOST=manln.ap.vn` và `DEPLOYMENT_PUBLIC_BACKEND_HOST=<backend-host-đã-xác-minh>` sau khi hostname backend được chốt. `cloudflare/deployment-router/wrangler.toml` không còn ghim hostname production; cấu hình các giá trị thực tế trong environment production của Worker. Không deploy Worker khi thiếu hostname cần thiết hoặc chỉ sửa file mà chưa cập nhật đúng environment.
3. Gắn Worker route/custom domain cho `manln.ap.vn` trong zone tương ứng và route API trong zone chứa hostname backend đã xác minh. Nếu backend được provision trên `manln.io.vn`, route API phải nằm trong zone `manln.io.vn`. Worker so khớp chính xác hostname với hai biến; hai biến phải khác nhau.
4. Tạo/điều chỉnh DNS theo loại Worker route/custom domain đang dùng, bảo đảm hostname được Cloudflare proxy và route gắn đúng Worker. Không nhập một IP A record tùy ý và không giả định deploy Worker tự tạo mọi DNS/route.
5. Khi Worker upstream là Vercel/Render, các Tunnel origins không phải nơi nhận traffic production ở mode đó. Có thể giữ Tunnel làm rollback, nhưng giữ nguyên origins cũ chỉ khi domain/zone cũ và Tunnel DNS/ingress tiếp tục được duy trì.

**Nếu muốn public hostname đi trực tiếp qua Cloudflare Tunnel thay vì Worker:**

1. Trong tunnel đang chạy `cloudflared`, tạo Published Application/hostname mới cho đúng service. Frontend và backend phải trỏ đúng service/port hiện tại (tài liệu trước ghi local frontend `3000` và backend `5000`; xác minh máy chạy thực tế trước khi dùng).
2. Tạo DNS CNAME trong zone Cloudflare cho mỗi hostname Tunnel, target là UUID tunnel được Cloudflare cấp dạng `<UUID>.cfargotunnel.com`, bật proxy; đồng thời xác nhận hostname/service mapping trong Tunnel. Không nhập IP/UUID đoán trước.
3. Nếu Worker vẫn đứng trước public hostname, không thêm direct-Tunnel route cho cùng hostname theo cách vượt qua Worker. Giữ public hostname tách biệt với Tunnel origin để tránh vòng lặp.
4. Tunnel origin `TUNNEL_FRONTEND_ORIGIN`/`TUNNEL_BACKEND_ORIGIN` phải là hostname trỏ trực tiếp tới service Tunnel, không phải public hostname đã đi qua Worker. Sau khi `branding.siteUrl` là `https://manln.ap.vn`, Admin Deployment gợi ý `https://tunnel-frontend.manln.ap.vn` và `https://tunnel-backend.manln.ap.vn`. Đây chỉ là gợi ý động, chưa tạo DNS, ingress hay Access policy. Chỉ dùng sau khi tạo và xác minh DNS/ingress tương ứng; cập nhật Worker Secrets `TUNNEL_ACCESS_CLIENT_ID`/`TUNNEL_ACCESS_CLIENT_SECRET` nếu token thay đổi, rồi lưu origin và chạy preflight.
5. Không xóa Tunnel origin cũ cho tới khi preflight frontend `/` và backend `/readyz` đạt, và rollback đã được thử trong cửa sổ an toàn.

DNS CNAME tới Tunnel không tự khởi động Tunnel hoặc bảo đảm service khỏe. DNS record, Tunnel hostname route, origin service, Access policy và Worker route là các cấu hình riêng, cần kiểm tra từng lớp.

### 4. Cập nhật ứng dụng và deploy

1. Giữ `BACKEND_URL` theo HTTPS origin backend/API đã provision và xác minh; chưa thay bằng hostname đoán trước. Frontend dùng biến này cho rewrite, SSR và Socket.IO, nên nếu backend origin thực sự thay đổi thì cần rebuild/redeploy frontend.
2. Đặt `FRONTEND_URL=https://manln.ap.vn` làm fallback storefront phía backend và `NEXT_PUBLIC_SITE_URL=https://manln.ap.vn` làm SEO fallback/build. Nếu `branding.siteUrl` trống hoặc không hợp lệ, backend sẽ dùng `FRONTEND_URL`; thay biến môi trường cần cập nhật môi trường deploy thực tế. Không đặt `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` trừ khi Builder cần backend khác; biến này ưu tiên cao hơn `BACKEND_URL`.
3. Mở Admin → bước 4 **Quản lý đổi tên miền** (`/admin/domain`) và lưu `https://manln.ap.vn` (chỉ HTTPS origin, không path/query). Đây chỉ cập nhật `branding.siteUrl`; không tự đổi DNS, Worker, Tunnel, provider URLs hay `BACKEND_URL`.
4. Tải lại bước 3 **Chuyển luồng deploy** để nhận gợi ý từ `branding.siteUrl`; với `manln.ap.vn`, Tunnel origin gợi ý là `tunnel-frontend.manln.ap.vn` và `tunnel-backend.manln.ap.vn`. Chỉ lưu sau khi hostname đó đã được provision và preflight phù hợp đạt. Trang này không tự thêm domain vào Nhân Hòa, Cloudflare, Vercel hay Render.
5. Với staging, chỉ dùng `https://manln.io.vn` trong môi trường tương ứng sau khi domain đó được provision; không ghi đè storefront production bằng domain test.
6. Cập nhật callback OAuth/thanh toán, webhook, CDN/R2, email DNS và Search Console chỉ khi hostname tương ứng thật sự thay đổi. Callback đã lưu ở provider không tự đổi theo `siteUrl`.

### 5. Kiểm tra, cutover và rollback

Thực hiện trước ở staging hoặc hostname kiểm thử; không thay đồng thời nameserver, Worker routes, Tunnel origins và app settings trong một thao tác không thể khoanh vùng lỗi.

- Xác nhận Cloudflare báo zone active và nameserver tại Nhân Hòa khớp chính xác nameserver được cấp cho từng zone.
- Kiểm tra DNS cho apex/www, API, Tunnel origins, MX/TXT và CDN; xác nhận TLS hợp lệ, không có DNSSEC mismatch.
- Kiểm tra frontend `/`, API `/readyz`, browser `/api` rewrite, đăng nhập/refresh, Socket.IO, upload ảnh, canonical/sitemap và CORS. Nếu API ở domain gốc khác storefront, kiểm tra cookie/Socket.IO trên trình duyệt thật kỹ trước cutover.
- Nếu dùng Worker, xác nhận request host mới vào đúng Worker, Worker host bindings khớp, upstream đúng provider và preflight đạt trước khi chuyển mode/traffic.
- Giữ bản ghi cấu hình cũ, hostname cũ, Worker variables/routes, Tunnel origins/ingress, `BACKEND_URL` cũ và cách quay lại nameserver. Nếu lỗi, khôi phục từng lớp theo runbook; đổi nameserver ngược có thể không lập tức xóa cache DNS trên toàn mạng.
- Sau cutover, người dùng có thể cần đăng nhập lại do cookie domain đổi. Theo dõi log và xác nhận không còn request tới origin cũ ngoài redirect/rollback có chủ đích.

### Nguồn hướng dẫn nhà cung cấp

- Nhân Hòa: [đổi nameserver trên tài khoản quản trị](https://wiki.nhanhoa.com/kb/huong-dan-doi-nameserver-ve-cong-ty-nhan-hoa-tren-tai-khoan-quan-tri-ca-nhan/) và [quản lý DNS Cloudflare](https://wiki.nhanhoa.com/kb/huong-dan-tao-ban-ghi-tren-cloudfare/).
- Cloudflare: [cập nhật nameserver tại registrar bên ngoài](https://developers.cloudflare.com/dns/nameservers/update-nameservers/) và [DNS record cho Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/routing-to-tunnel/dns/).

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

- Backend: `FRONTEND_URL` là fallback cho storefront khi `siteUrl` trống; `BACKEND_URL` là override origin API/backend nếu hostname không theo quy ước `backend.<hostname storefront>`. OAuth/payment callbacks vẫn cấu hình riêng.
- Frontend: browser REST gọi same-origin `/api`; rewrite, SSR và Socket.IO dùng cùng backend origin. Builder có thể override bằng `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN`; nếu không có override, `BACKEND_URL` được ưu tiên, sau đó frontend suy host API từ `FRONTEND_URL`. `NEXT_PUBLIC_SITE_URL` dùng cho SEO/fallback; đổi env frontend cần rebuild/redeploy.
- Lưu `siteUrl` tại `/admin/domain`. Backend dùng origin runtime này cho sitemap/SEO, link storefront, CORS và Socket.IO; cookie đăng nhập dùng domain của `siteUrl` để hỗ trợ subdomain.
- `/admin/deployment` chỉ lưu origin tham chiếu cho luồng deployment; không đổi DNS hoặc cấu hình nhà cung cấp.
- CORS backend cho phép storefront theo `siteUrl`. REST API qua rewrite `/api` cùng origin không cần ngoại lệ CORS Builder. Nếu Builder cần gọi API trực tiếp cross-origin hoặc dùng Socket.IO, backend phải có `BUILDER_PREVIEW_ORIGIN_SUFFIXES`; biến này cho phép origin HTTPS kết thúc bằng các suffix đã cấu hình. `.builderio.dev,.builderio.xyz` cho phép mọi Builder preview dưới hai suffix đó, nên chỉ bật nếu chấp nhận phạm vi này. Next.js image hosts lấy từ URL R2 public; `NEXT_PUBLIC_*` cần đặt trước build/deploy.
- Kiểm tra OAuth callback, cookie domain/refresh token, API proxy, ảnh, upload và websocket. Người dùng sẽ cần đăng nhập lại sau khi domain đổi.

### Env key đã tìm thấy trong source

Danh sách dưới đây là tên key được quét từ source, không khẳng định key nào đang có giá trị trong từng môi trường. Chỉ cập nhật key có liên quan tới hostname thực sự thay đổi:

| Nhóm | Key | Khi nào rà soát |
| --- | --- | --- |
| Domain storefront | `FRONTEND_URL` | Fallback khi `siteUrl` trong admin trống. |
| Backend/API | `BACKEND_URL` | HTTPS origin backend/API tùy chọn để ghi đè quy ước `https://backend.<hostname của FRONTEND_URL>`; dùng bởi backend và frontend build cho rewrite, SSR, Socket.IO, docs/tooling và backend-generated links. Nếu thay đổi, frontend cần restart/rebuild/redeploy. |
| Frontend build | `NEXT_PUBLIC_SITE_URL` | Storefront origin cho SEO/fallback khi thiếu `branding.siteUrl`; không điều khiển backend/API origin. Cần đồng bộ nếu storefront domain đổi. |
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
