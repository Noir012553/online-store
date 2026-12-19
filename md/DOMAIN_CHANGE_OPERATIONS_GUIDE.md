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

**Cập nhật quyết định:** storefront production mục tiêu là `https://www.manln.io.vn` và backend/API mục tiêu là `https://backend.manln.io.vn`. Backend production hiện vẫn chạy tại `https://backend.manln.ap.vn`; chưa đổi frontend/backend env hoặc callback cho tới khi Render xác minh custom domain mới, TLS hoạt động và `/readyz` trả 200. Giữ host `.ap.vn` trong giai đoạn chuyển tiếp để rollback. Các bước và hostname `manln.ap.vn` ở phần runbook cũ bên dưới là thông tin lịch sử, không thực hiện theo chúng cho cutover mới. Sau khi backend host mới sẵn sàng, đặt `FRONTEND_URL=https://www.manln.io.vn`, `NEXT_PUBLIC_SITE_URL=https://www.manln.io.vn`, `BACKEND_URL=https://backend.manln.io.vn`; Google callback dùng `https://backend.manln.io.vn/api/users/auth/google/callback`, còn VNPay IPN dùng `https://backend.manln.io.vn/vnpay-api/webhook/vnpay`. Các URL callback ở merchant/OAuth console cũng phải được đối tác cập nhật.

### 1. Chọn vai trò của hai domain trước

Khuyến nghị an toàn cho cấu hình hiện tại:

| Vai trò | Hostname | Cấu hình liên quan |
| --- | --- | --- |
| Storefront production mục tiêu | `https://www.manln.io.vn` | `/admin/domain` → `branding.siteUrl`; `FRONTEND_URL` và `NEXT_PUBLIC_SITE_URL` |
| Backend/API production hiện tại | `https://backend.manln.ap.vn` | Giữ để phục vụ và rollback cho tới khi host mục tiêu khỏe |
| Backend/API production mục tiêu | `https://backend.manln.io.vn` | Render custom domain + TLS; sau đó dùng làm `BACKEND_URL` và callback host |
| Domain cũ/rollback | `https://manln.ap.vn` | Chỉ giữ trong giai đoạn chuyển tiếp nếu còn cần rollback; không phải domain storefront production mục tiêu |

`manln.io.vn` là domain gốc cho cả storefront và backend sau khi Render provision `backend.manln.io.vn`. Browser REST dùng same-origin `/api` qua frontend rewrite; sau khi host mới khỏe, đặt `BACKEND_URL=https://backend.manln.io.vn` cho rewrite, SSR và Socket.IO. Google OAuth callback có thể dùng trực tiếp `https://backend.manln.io.vn/api/users/auth/google/callback`; cập nhật Google OAuth Console và `GOOGLE_CALLBACK_URL_PROD` cùng lúc, rồi kiểm thử login/refresh-cookie thực tế. Giữ `.ap.vn` làm rollback cho tới khi các bài test qua.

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

### Cập nhật env và dashboard theo hostname mục tiêu

Thực hiện theo thứ tự dưới đây. `https://manln.ap.vn` là storefront đã chốt. `https://backend.manln.ap.vn` chỉ dùng nếu DNS/TLS/backend hoặc Worker route đã được provision và `/readyz` trả 2xx; hiện trạng trước đó ghi nhận hostname backend chưa phân giải được. Nếu backend provider cấp một hostname khác, dùng đúng hostname trong dashboard và đặt `BACKEND_URL` rõ ràng thay vì dùng giá trị suy đoán.

#### 1. Xác minh backend đích trước

Trong PowerShell, kiểm tra DNS và endpoint trước khi đổi callback:

```powershell
Resolve-DnsName manln.ap.vn
Resolve-DnsName backend.manln.ap.vn
Invoke-WebRequest 'https://backend.manln.ap.vn/readyz' -Method Get
```

Kết quả PowerShell ngày 2026-11-28: truy vấn apex `manln.ap.vn` chỉ trả SOA, chưa có A/AAAA/CNAME trong kết quả; `backend.manln.ap.vn` trả `DNS name does not exist`, và `/readyz` không thể kết nối. Vì vậy hiện chưa thể thay callback/API host hoặc quảng bá storefront mới.

Trong Cloudflare Dashboard, mở đúng zone `manln.ap.vn` → **DNS → Records** và xác nhận zone active. Tài liệu triển khai hiện ghi production dùng Cloudflare Worker Routes, vì vậy hãy giữ cùng mô hình này, không đổi sang Custom Domains trong lúc cutover:

1. Thêm DNS record proxied (orange cloud) cho apex `manln.ap.vn` và hostname `backend.manln.ap.vn`, dùng đúng target frontend/backend được chỉ định trong dashboard Vercel/Render hiện tại. Ở apex dùng CNAME flattening của Cloudflare nếu provider cấp hostname CNAME; không tự đặt IP hoặc target CNAME. Nếu provider đưa hướng dẫn DNS riêng cho custom domain, dùng đúng record họ cấp.
2. Trong **Workers & Pages → online-store → Settings → Domains & Routes**, thêm route `manln.ap.vn/*` và `backend.manln.ap.vn/*` vào đúng Worker/environment production. Chưa đổi `DEPLOYMENT_PUBLIC_FRONTEND_HOST`/`DEPLOYMENT_PUBLIC_BACKEND_HOST` cho tới thời điểm cutover cặp route.
3. Chờ record proxied/TLS sẵn sàng và kiểm tra host mới. Ghi lại giá trị routes/variables cũ để có thể rollback cặp hostname cùng nhau.

- Nếu cần Tunnel fallback, provision riêng `tunnel-frontend.manln.ap.vn` và `tunnel-backend.manln.ap.vn` trong **Zero Trust → Networks → Tunnels → đúng tunnel → Public Hostnames**, map lần lượt tới service frontend port `3000` và backend port `5000` đúng trên host Tunnel. DNS Tunnel phải trỏ tới tunnel UUID do Cloudflare cấp. Hai tunnel-origin host này không phải public Worker host.
- Chờ Cloudflare báo custom domain/TLS active; kiểm tra lại A/AAAA/CNAME và HTTPS. Với Worker đang chỉ cấu hình cặp hostname cũ, hostname mới có thể chưa trả nội dung ứng dụng cho tới khi public host variables/routes được cutover; không đổi callback chỉ dựa trên việc DNS đã resolve.

Sau khi DNS/TLS và upstream đã provision, mới thực hiện cutover Worker ở bước 3, kiểm tra storefront/API/`readyz`, rồi cập nhật callback/provider ở bước 4. Nếu backend thực tế dùng origin khác, thay host trong các URL dưới đây bằng origin HTTPS chính xác lấy từ hosting dashboard.

#### 2. Cập nhật biến môi trường theo đúng nơi chạy

Trong local files `online-store-backend/.env` và `online-store-frontend/.env.local`, sửa các key đang có; không chép file `.env` lên chat/Git. Dùng các giá trị sau sau khi backend hostname đã được xác minh:

| File / key | Giá trị mục tiêu | Ghi chú |
| --- | --- | --- |
| Backend `FRONTEND_URL` | `https://manln.ap.vn` | Fallback storefront phía backend. |
| Backend `BACKEND_URL` | Để trống nếu API public thật sự là `https://backend.manln.ap.vn`; nếu không, dùng origin backend đã xác minh. | Đây là override; hostname này hiện chưa được xác nhận DNS. |
| Frontend `FRONTEND_URL` | `https://manln.ap.vn` | Đầu vào build để suy API host `backend.manln.ap.vn`. |
| Frontend `NEXT_PUBLIC_SITE_URL` | `https://manln.ap.vn` | SEO/storefront fallback. |
| Frontend `BACKEND_URL` | Để trống nếu dùng quy ước `backend.<storefront>`; nếu không, dùng backend origin đã xác minh. | Override build-time. |
| Frontend `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` | Để trống nếu Builder không cần origin khác. | Biến này ưu tiên cao hơn `BACKEND_URL`; giá trị cũ có thể tiếp tục trỏ API sang domain cũ. |
| Backend `GOOGLE_CALLBACK_URL_PROD` | `https://backend.manln.ap.vn/api/users/auth/google/callback` | Chỉ sau khi host backend mới sẵn sàng và Google Console được cập nhật đúng URI. |
| Backend `GITHUB_OAUTH_CALLBACK_URL` | `https://backend.manln.ap.vn/api/admin/deployment/source-control/github/callback` | Dùng cho GitHub source-control OAuth App trong Admin Deployment; đăng ký cùng URI ở GitHub. |
| Backend `VNPAY_RETURN_URL` | `https://manln.ap.vn/return` | Trang frontend hiện tại xử lý return tại `/return`; phải trùng cấu hình VNPay đang dùng. |
| Backend `VNPAY_CALLBACK_URL` | `https://backend.manln.ap.vn/vnpay-api/webhook/vnpay` | Endpoint IPN root-level theo `src/app.js`; đồng bộ với merchant portal. Alias `/api/payments/webhook/vnpay` cũng có trong ứng dụng, nhưng chọn một URL duy nhất và cấu hình thống nhất. |

Không đổi `R2_PUBLIC_BASE_URL` chỉ vì storefront đổi domain. Chỉ đổi sau khi đã gắn custom domain CDN mới vào đúng R2 bucket, kiểm tra ảnh tải được, rồi cập nhật đồng bộ `R2_PUBLIC_BASE_URL` và `NEXT_PUBLIC_R2_PUBLIC_BASE_URL` nếu frontend build cần tối ưu ảnh qua host đó. `CLOUDFLARE_TUNNEL_HOSTNAME` chỉ cập nhật nếu provider config cụ thể đang dùng tunnel hostname; không thay nó bằng public storefront host.

Các file `.cloudflared/config.windows.yml` và `.cloudflared/config.yaml` trong source hiện khai báo alias `tunnel-frontend.manln.ap.vn`/`tunnel-backend.manln.ap.vn` và giữ route cũ để rollback. Đây mới là file local. Nếu Tunnel chạy bằng token/remote-managed configuration, sửa Published Application hostname trong Cloudflare Zero Trust → Networks → Tunnels → chọn đúng tunnel → Public Hostname; cập nhật hostname và service/port tương ứng ở đó. Xác nhận DNS CNAME và ingress tồn tại trước khi dùng alias mới. `scripts/tunnel.js` có thể chạy Tunnel bằng token nên file local không nhất thiết là cấu hình đang có hiệu lực.

##### Bảo vệ Tunnel origins bằng Service Auth

Từ trang **Access → Applications** (nếu đang thấy lời nhắc thêm IdP hoặc rule group thì có thể bỏ qua; Service Token không cần IdP/group):

1. Chọn **Add an application → Self-hosted**. Đặt tên `online-store-tunnel-frontend`, hostname `tunnel-frontend.manln.ap.vn`, tạo policy có Action **Service Auth**, Include → **Service Token** → chọn token hiện có `online-store-tunnel-origin-worker`. Lưu application.
2. Lặp lại cho `online-store-tunnel-backend`, hostname `tunnel-backend.manln.ap.vn`, với cùng policy Service Auth và token đó.
3. Không thêm policy **Allow Everyone**, **Bypass** hoặc policy user-based thay cho Service Auth. Nếu hostname có thể truy cập mà không cần token, dừng và sửa policy trước khi dùng.
4. Trong Worker `online-store` → Settings → Variables and Secrets → Production, đặt `TUNNEL_ACCESS_CLIENT_ID` và `TUNNEL_ACCESS_CLIENT_SECRET` từ token hiện có dưới dạng secret. Không ghi giá trị ra Markdown/Git/chat; nếu không biết Worker Secrets có khớp token này không, cập nhật lại từ token. Mã Worker fail-closed khi thiếu một trong hai.
5. Sau khi app/policy/secrets lưu xong, dùng Admin → Deployment chạy preflight Tunnel. Trạng thái `Not Seen Yet` của token chỉ hết khi một request Worker xác thực thành công.

Sau khi sửa `.env.local`, khởi động lại frontend local. Với production, cập nhật cùng key tại dashboard môi trường thực tế: Vercel project → Settings → Environment Variables cho frontend (Production và Preview nếu cần); Render service → Environment cho backend. Chọn đúng scope, lưu rồi tạo deployment/redeploy để build/restart nhận biến mới. Nếu Vercel frontend gọi Worker public API, đặt `FRONTEND_URL=https://manln.ap.vn` và để override rỗng để suy `https://backend.manln.ap.vn`; chỉ đặt `BACKEND_URL` nếu host API khác quy ước.

#### 3. Đồng bộ Cloudflare Worker public host

Trong Cloudflare Dashboard, mở Workers & Pages → Worker `online-store` → Settings → Variables and Secrets → Production. Đặt `DEPLOYMENT_PUBLIC_FRONTEND_HOST=manln.ap.vn` và `DEPLOYMENT_PUBLIC_BACKEND_HOST=backend.manln.ap.vn` chỉ khi backend public host đó đã được provision. Gắn Worker route cho `manln.ap.vn/*` và `backend.manln.ap.vn/*` ở zone tương ứng, kiểm tra DNS proxy/TLS và đảm bảo hostname route khớp chính xác với hai biến. Worker cần giữ đúng các origin upstream hiện tại cho mode đang chạy; không đổi `VERCEL_FRONTEND_ORIGIN`/`RENDER_BACKEND_ORIGIN` thành public Worker URL vì sẽ tạo vòng lặp.

Worker hiện cấu hình đúng một cặp public hostname. Trước khi lưu/deploy thay đổi, ghi lại hai hostname cũ và routes hiện tại để rollback; không giả định old/new host có thể cùng phục vụ qua một Worker config cùng lúc. Giữ route/domain cũ và kế hoạch khôi phục variables; không xóa DNS/Tunnel cũ trong quá trình xác minh.

#### 4. Cập nhật các đối tác chỉ khi host tương ứng đổi

- **Google OAuth:** Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client ID đang dùng → Authorized redirect URIs. Thêm URI chính xác `https://<backend-host-đã-xác-minh>/api/users/auth/google/callback`; sau đó đặt URI đó vào `GOOGLE_CALLBACK_URL_PROD` ở backend. Không đổi Client ID/secret chỉ vì đổi domain.
- **GitHub OAuth cho Admin Deployment:** GitHub → Settings → Developer settings → OAuth Apps → ứng dụng đang dùng → Authorization callback URL. Đặt `https://<backend-host-đã-xác-minh>/api/admin/deployment/source-control/github/callback` và cùng giá trị vào `GITHUB_OAUTH_CALLBACK_URL`. Nếu ứng dụng đang dùng loại GitHub App thay vì OAuth App, xác minh callback field tương ứng trước khi lưu.
- **VNPay:** đăng nhập merchant portal của đúng môi trường (sandbox/production); cập nhật IPN/Callback URL thành `https://<backend-host-đã-xác-minh>/vnpay-api/webhook/vnpay` và Return URL thành `https://manln.ap.vn/return`. Cập nhật cùng URL trong Admin → Provider Catalog → VNPay runtime nếu cấu hình runtime đang được lưu trong database; env không nhất thiết là nguồn đang được dùng. Chạy kiểm thử theo quy trình VNPay sau khi backend nhận request được.
- **PayPal, nếu đang bật:** Admin → Provider Catalog → PayPal runtime, rà Return, Cancel và Webhook URL; webhook endpoint trong source là `/api/payments/webhook/paypal`. Cập nhật webhook tương ứng ở PayPal Developer Dashboard → My Apps & Credentials → ứng dụng/môi trường đang dùng → Webhooks. Không thay Return/Cancel domain trước khi storefront mới sẵn sàng.
- **R2/CDN:** trong Cloudflare R2 mở bucket đang phục vụ media, xác minh custom domain public đang gắn. Chỉ khi đổi CDN hostname mới sửa DNS/domain tại Cloudflare và các `R2_PUBLIC_BASE_URL*`/`NEXT_PUBLIC_R2_PUBLIC_BASE_URL` liên quan; không đoán hostname CDN mới.

Không dán secret, token, password, Merchant Secret hoặc toàn bộ dòng `.env` vào chat hay Markdown. Callback phải được kiểm tra exact scheme/host/path ở cả ứng dụng và dashboard đối tác.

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
- CORS backend cho phép storefront theo `siteUrl`. REST API qua rewrite `/api` cùng origin không cần ngoại lệ CORS Builder. Nếu cần cho phép một deployment preview Vercel, đặt `ADDITIONAL_BROWSER_ORIGINS` thành danh sách origin HTTPS chính xác, phân cách bằng dấu phẩy; không dùng wildcard hoặc suffix `.vercel.app`. `BUILDER_PREVIEW_ORIGIN_SUFFIXES` vẫn dành cho Builder preview suffix đã duyệt. Next.js image hosts lấy từ URL R2 public; `NEXT_PUBLIC_*` cần đặt trước build/deploy.
- Kiểm tra OAuth callback, cookie domain/refresh token, API proxy, ảnh, upload và websocket. Người dùng sẽ cần đăng nhập lại sau khi domain đổi.

### Env key đã tìm thấy trong source

Danh sách dưới đây là tên key được quét từ source, không khẳng định key nào đang có giá trị trong từng môi trường. Chỉ cập nhật key có liên quan tới hostname thực sự thay đổi:

| Nhóm | Key | Khi nào rà soát |
| --- | --- | --- |
| Domain storefront | `FRONTEND_URL` | Fallback khi `siteUrl` trong admin trống. |
| Backend/API | `BACKEND_URL` | HTTPS origin backend/API tùy chọn để ghi đè quy ước `https://backend.<hostname của FRONTEND_URL>`; dùng bởi backend và frontend build cho rewrite, SSR, Socket.IO, docs/tooling và backend-generated links. Nếu thay đổi, frontend cần restart/rebuild/redeploy. |
| Frontend build | `NEXT_PUBLIC_SITE_URL` | Storefront origin cho SEO/fallback khi thiếu `branding.siteUrl`; không điều khiển backend/API origin. Cần đồng bộ nếu storefront domain đổi. |
| Backend CORS | `ADDITIONAL_BROWSER_ORIGINS` | Danh sách origin HTTPS chính xác, phân cách bằng dấu phẩy, để cho phép deployment cụ thể gọi REST/Socket.IO cross-origin. Tránh wildcard hoặc suffix `.vercel.app`. |
| Backend CORS | `BUILDER_PREVIEW_ORIGIN_SUFFIXES` | Cho phép Builder preview gọi trực tiếp REST/Socket.IO cross-origin. Chỉ cấu hình suffix đã duyệt; mỗi suffix cho phép mọi origin HTTPS kết thúc bằng suffix đó. |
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
