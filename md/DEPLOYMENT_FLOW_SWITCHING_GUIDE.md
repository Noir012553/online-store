# Hướng dẫn chuyển luồng triển khai

## Mục tiêu

Tài liệu này mô tả các mô hình triển khai của cửa hàng và cách chuẩn bị chuyển đổi an toàn:

1. **Luồng Cloudflare Tunnel**: frontend và backend chạy trên máy chủ hiện tại, được công khai qua Cloudflare Tunnel.
2. **Luồng Vercel + Render**: frontend chạy trên Vercel, backend chạy trên Render.
3. **Luồng Netlify + Railway**: frontend chạy trên Netlify, backend chạy trên Railway; đây là một cặp nền tảng thay thế cần được kiểm thử riêng.

Mục tiêu vận hành là giữ hostname công khai ổn định và chuyển đồng bộ cả frontend lẫn API giữa các luồng. Chỉ đổi biến môi trường ở frontend hoặc thêm hostname riêng lẻ không tạo ra cơ chế chuyển toàn bộ traffic.

## Trạng thái hiện tại

- Frontend Next.js nằm trong `online-store-frontend`.
- `online-store-frontend/next.config.ts` resolve backend origin một lần khi build: `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` → `BACKEND_URL` → suy từ `FRONTEND_URL` theo quy ước `https://backend.<hostname storefront>` → localhost development. Origin này được dùng chung cho `/api/*` rewrite, SSR và Socket.IO.
- `NEXT_PUBLIC_SITE_URL` là storefront origin cho SEO/fallback, không quyết định backend/API origin. Frontend suy API hostname từ `FRONTEND_URL`; chỉ đặt `BACKEND_URL` trước build/deploy khi API dùng hostname khác. Builder có thể dùng override riêng.
- Một Cloudflare Tunnel tên `online-store` hiện có hai route ứng dụng: `manln.online` → `http://127.0.0.1:3000` (frontend) và `backend.manln.online` → `http://127.0.0.1:5000` (backend); DNS `cdn.manln.online` dùng R2. Không thay đổi DNS, Tunnel ingress, hostname hoặc port trong quá trình chuẩn bị các nền tảng khác.
- Provider Catalog có metadata cho Vercel, Render và Cloudflare Tunnel nhưng chưa tự deploy ứng dụng hay quản lý routing.
- Cloudflare Worker production `online-store.noir012553.workers.dev` đã được gắn routes `manln.online/*` và `backend.manln.online/*` trong zone `manln.online`. Tunnel origins vẫn phải là hostname riêng `tunnel-frontend.manln.online` và `tunnel-backend.manln.online`; không dùng public hostname làm origin vì có thể tạo vòng lặp.
- Source có API/UI Super Admin và Worker control plane cho `tunnel` ↔ `vercel-render`. WinSW XML Backend/Frontend và Tunnel backend root đã chuyển sang `E:\dev-camp\24-9-27`. Production mode gần nhất là `vercel-render`, `activeJob` rỗng; Runner offline. Cả bốn local services dừng có chủ đích vì production tiếp tục chạy trên Vercel + Render. Vercel, Render readiness, Worker preflight và hai public URLs đều đã trả 200 trong lần kiểm tra gần nhất.
- Source có bước **Quản lý đổi tên miền** riêng tại `/admin/domain` sau bước 3 **Chuyển luồng deploy**. Đây là domain canonical/SEO, không phải Tunnel origin. Preview hiện ghi nhận `GET /api/settings/admin` trả `400 INVALID_SETTINGS_FIELDS`; backend source hiện tại không trả mã này từ GET, nên phải đồng bộ/xác minh backend runtime trước khi tin rằng form đã tải hoặc lưu được.

## Sự cố TLS Cloudflare 525 trên `manln.ap.vn` — 2026-12-11

Đã được báo cáo: `GET https://manln.ap.vn/` và `/favicon.ico` trả Cloudflare `525 SSL handshake failed` lúc `2026-12-11 13:14:25 UTC`, Ray ID `a684c08c1a80b42d`. Đây là lỗi bắt tay TLS giữa Cloudflare và origin được DNS/routing chọn; chưa xác định được origin thực tế hoặc cấu hình nào đang gây lỗi. Báo cáo từ trình duyệt chưa được tái kiểm tra độc lập.

Các route Worker được ghi nhận trước đây thuộc `manln.online` và `backend.manln.online`; chưa xác nhận `manln.ap.vn` đã có DNS record, Worker route, binding hostname production hay origin TLS hợp lệ. Worker code hiện trả 502 khi upstream fetch thất bại, nên 525 có thể gợi ý request đi theo đường origin khác hoặc chưa vào Worker như dự kiến; cần xác nhận bằng log theo Ray ID, không coi đây là kết luận.

Trước khi chỉnh cấu hình, kiểm tra theo thứ tự:

1. Cloudflare DNS: record apex `manln.ap.vn`, loại record, target thực tế và proxy status.
2. Workers & Pages → Domains & Routes: route `manln.ap.vn/*` có gắn đúng Worker không; đối chiếu với `DEPLOYMENT_PUBLIC_FRONTEND_HOST` production.
3. Production Worker variables/secrets và Durable Object status: public hostnames, upstream origins, mode hiện tại. Không ghi token hoặc secret vào log/tài liệu.
4. Worker Logs/Analytics tìm Ray ID `a684c08c1a80b42d` để xác định request có vào Worker hay không.
5. Nếu DNS trỏ trực tiếp Vercel, kiểm tra `manln.ap.vn` đã được thêm vào đúng project và certificate ở trạng thái active; lấy đúng origin/target từ dashboard, không đoán URL.
6. Kiểm tra Cloudflare SSL/TLS mode và chứng chỉ/SNI/cổng 443 trên origin đã xác định. Không đổi sang chế độ kém nghiêm ngặt hoặc sửa DNS trước khi biết request đang đi tới đâu.

Không thay DNS, Worker routes, origin hay TLS mode chỉ từ thông báo 525. Sau khi cấu hình đúng được xác nhận, kiểm tra lại storefront và favicon; sau đó mới tiếp tục các bài test ứng dụng. Super Admin sẽ tự kiểm thử cutover/rollback vào thời điểm sau; chưa có kết quả end-to-end mới.

## Tên miền website và Tunnel origins

**Cập nhật quyết định:** storefront production mục tiêu là `https://www.manln.io.vn` và backend/API mục tiêu là `https://backend.manln.io.vn`. Backend production hiện vẫn dùng `https://backend.manln.ap.vn`; chỉ chuyển sau khi Render custom domain có TLS và `/readyz` trả 200. Các hostname `manln.ap.vn` trong ghi chú storefront bên dưới là lịch sử, không phải domain storefront mục tiêu hiện tại.

Admin Deployment suy gợi ý Tunnel từ `branding.siteUrl`: với storefront `https://www.manln.io.vn`, hostname gợi ý lần lượt là `https://tunnel-frontend.manln.io.vn` và `https://tunnel-backend.manln.io.vn`. Đây chỉ là hostname gợi ý, không tự tạo DNS, Tunnel ingress, Access policy hay Worker upstream; không lưu/dùng các hostname này cho tới khi chúng được provision và kiểm tra.

### Bảo vệ Tunnel origins bằng Cloudflare Access

- Tạo riêng hai hostname Tunnel trỏ trực tiếp tới frontend và backend; thêm DNS/ingress tới đúng service. Không dùng public hostname đang đi qua Worker làm Tunnel origin vì có thể tạo vòng lặp.
- Bảo vệ cả hai hostname bằng Cloudflare Access policy chỉ chấp nhận Service Auth của một Service Token chuyên dụng; không mở public access cho origin.
- Lưu Client ID và Client Secret của Service Token vào Worker Secrets `TUNNEL_ACCESS_CLIENT_ID` và `TUNNEL_ACCESS_CLIENT_SECRET`. Đây là cặp secret riêng, không phải `DEPLOYMENT_CONTROL_TOKEN` hoặc `DEPLOYMENT_RUNNER_TOKEN`; không đưa chúng vào form backend, vars thường, Git hoặc chat.
- Worker chỉ gửi hai header `CF-Access-Client-Id`/`CF-Access-Client-Secret` tới Tunnel origins cho proxy và health checks; nó xóa các header cùng tên do client gửi. Vercel/Render upstream không nhận các secret này.
- Khi một hoặc cả hai Worker Secrets chưa được cấu hình, routing tới mode `tunnel` và preflight Tunnel sẽ fail closed. Sau khi provision Access policy, Tunnel ingress/DNS và secrets, chạy preflight để xác nhận cả frontend `/` lẫn backend `/readyz` trả 2xx.

### Cấu hình domain website

- Nhập domain storefront tại bước 4 **Quản lý đổi tên miền** (`/admin/domain`) thành `https://www.manln.io.vn` sau khi deployment production đã sẵn sàng. Backend chuẩn hóa về HTTPS origin và public settings cung cấp giá trị này cho storefront; chỉ sửa setting không tự cutover hosting/DNS.
- Domain website là nguồn runtime cho canonical, hreflang, link SEO/share và backend CORS/cookie. Mục tiêu sau khi Render host mới sẵn sàng: đặt `FRONTEND_URL=https://www.manln.io.vn`, `NEXT_PUBLIC_SITE_URL=https://www.manln.io.vn` và `BACKEND_URL=https://backend.manln.io.vn`; giữ `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` trống hoặc đồng bộ cùng backend origin. Cho tới khi `/readyz` trên host mới trả 200, giữ `BACKEND_URL=https://backend.manln.ap.vn`. Frontend build dùng backend origin cho rewrite, SSR và Socket.IO; cập nhật env cần build/redeploy, còn lưu domain website không tự đổi bundle.
- Gợi ý URL quay lại/hủy PayPal lấy từ domain website; gợi ý webhook chỉ lấy từ `BACKEND_URL`. Các URL đã lưu và cấu hình trên dashboard nhà cung cấp không tự thay đổi.
- Không tự dùng domain website làm Tunnel origin. Worker origin phải là hostname riêng trỏ trực tiếp tới từng dịch vụ Tunnel; forward về hostname đã đi qua Worker có thể tạo vòng lặp.
- Trước khi coi cấu hình này hoạt động, triển khai backend có schema/API `branding.siteUrl`, xác nhận `GET /api/settings/admin` và `GET /api/settings/public`, lưu thử domain hợp lệ rồi kiểm tra canonical/hreflang/OG trên trang sản phẩm. Không lưu khi form chưa tải được cấu hình.

## Quy ước cấu hình khi thay domain

Các quy tắc cấu hình hiện hành sau khi tách riêng storefront và API/backend:

- Không hard-code hostname thay đổi giữa local, staging và production. `NEXT_PUBLIC_SITE_URL` cung cấp storefront origin cho SEO/fallback. `FRONTEND_URL` cung cấp storefront origin; frontend suy API origin theo quy ước `https://backend.<hostname storefront>` và resolve một lần thành `APP_BACKEND_ORIGIN` khi build/start. `BACKEND_URL` là override tùy chọn cho backend/API HTTPS host khác; Builder override bằng `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` có ưu tiên cao nhất. `FRONTEND_URL`, `DEPLOYMENT_PUBLIC_FRONTEND_HOST` và `DEPLOYMENT_PUBLIC_BACKEND_HOST` lấy giá trị từ cấu hình môi trường theo vai trò. Backend origin được đưa vào bundle frontend và là URL công khai; không được chứa credential/path. Không đưa secret vào frontend.
- Callback OAuth là cấu hình backend riêng: `GITHUB_OAUTH_CALLBACK_URL`, `GITLAB_OAUTH_CALLBACK_URL` và `GOOGLE_CALLBACK_URL_PROD`. Sau khi backend host mới sẵn sàng, dùng Google callback `https://backend.manln.io.vn/api/users/auth/google/callback` ở cả Google OAuth Console và backend env. Storefront/backend cùng nằm dưới `manln.io.vn`; vẫn phải kiểm thử đăng nhập và refresh-cookie. Client ID/secret không tự cần đổi chỉ vì đổi domain; secret chỉ lưu trong secret store/env backend.
- Domain canonical của cửa hàng (`branding.siteUrl`) là thiết lập runtime ở bước 4 `/admin/domain`, không phải Tunnel origin hay API host. Frontend rewrite, SSR và Socket.IO dùng chung origin được resolve khi build/start theo thứ tự Builder override → `BACKEND_URL` → `FRONTEND_URL` theo quy ước hostname. Đổi `FRONTEND_URL` cần build lại frontend để đổi backend origin; trang Deployment dùng `branding.siteUrl` mới để sinh gợi ý Tunnel sau khi tải lại.
- Hostname do Vercel, Render, Cloudflare/Tunnel hoặc nhà cung cấp khác cấp phải lấy từ dashboard của đúng dịch vụ; không đoán URL. Người có quyền quản trị domain/nhà cung cấp cần đăng nhập dashboard để thêm custom domain, DNS, route và TLS, hoặc cấp thông tin endpoint cần thiết. Chỉ tạo API token khi luồng tự động thật sự cần gọi API nhà cung cấp; token cần giới hạn quyền tối thiểu và lưu phía server, không gửi mật khẩu/secret qua chat hoặc ghi vào Markdown.
- Mua domain mới tự nó không đòi hỏi API key mới. Nếu API token bị giới hạn theo zone/tài nguyên, người quản trị nhà cung cấp cần xác nhận quyền trên zone mới và điều chỉnh hoặc cấp token phù hợp. Nếu backend/Frontend giữ nguyên domain, OAuth callback và các URL tích hợp không đổi.
- Checklist đổi domain: xác nhận domain mới và DNS/HTTPS; cập nhật custom domain/routing ở dashboard hosting/CDN/Tunnel; đặt `FRONTEND_URL`, `BACKEND_URL` và `NEXT_PUBLIC_SITE_URL` theo môi trường; chỉ đặt `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` cho Builder khi backend khác quy ước `backend.<hostname storefront>`; cập nhật `branding.siteUrl`; cập nhật Worker public host bindings/routes nếu hostname public đổi; rà soát OAuth redirect URI, CORS/cookie origin, webhook và callback thanh toán; deploy/restart dịch vụ cần thiết rồi kiểm tra đăng nhập, API, ảnh, SEO URL và webhook. `/admin/deployment` chỉ điều phối traffic giữa upstream đã cấu hình, không tự sửa DNS, Worker bindings/routes hay cấu hình dashboard nhà cung cấp.

## Mô hình đích

| Chế độ | Frontend | Backend/API | DNS và hostname production |
| --- | --- | --- | --- |
| Cloudflare Tunnel | Frontend hiện tại trên máy chủ | Backend hiện tại qua Tunnel | Giữ tuyến hiện hành |
| Vercel + Render | Dự án Vercel, Root Directory `online-store-frontend` | Dịch vụ Render | Giữ hostname công khai; lớp điều phối chuyển traffic sang frontend Vercel |
| Netlify + Railway | Site Netlify, thư mục publish/build theo cấu hình Next.js đã kiểm chứng | Dịch vụ Railway | Giữ hostname công khai; lớp điều phối chuyển traffic sang frontend Netlify |

Trong chế độ Vercel + Render, nếu Render backend được provision dưới `backend.<hostname storefront>`, frontend tự suy origin từ `FRONTEND_URL`; nếu dùng hostname do Render cấp hoặc hostname khác, đặt `BACKEND_URL` theo origin đã xác minh rồi build/deploy frontend. `NEXT_PUBLIC_SITE_URL` vẫn cấu hình storefront origin cho SEO. Frontend không đọc `NEXT_PUBLIC_API_BASE_URL`.

Trong chế độ Netlify + Railway, nếu Railway backend được provision dưới `backend.<hostname storefront>`, frontend tự suy origin từ `FRONTEND_URL`; nếu dùng hostname do Railway cấp hoặc hostname khác, đặt `BACKEND_URL` theo origin đã xác minh rồi build/deploy frontend. `NEXT_PUBLIC_SITE_URL` vẫn cấu hình storefront origin cho SEO. Trước khi xem đây là phương án deploy được, xác nhận Netlify build adapter/runtime hỗ trợ các tính năng Next.js đang dùng và proxy/rewrite `/api/*` hoạt động đúng; không giả định hai nền tảng xử lý Next.js giống Vercel.

## Quy trình deploy ít thao tác và ít lỗi

### Mục tiêu đề xuất — chưa được cấu hình hoặc xác minh end-to-end

Tách riêng ba việc: kiểm tra code, deploy phiên bản ứng dụng và chuyển traffic. Tunnel đang chạy checkout trên máy chủ nên có thể nhận thay đổi nhanh sau khi reload/restart phù hợp; Vercel/Render chạy artifact đã build, không tự lấy thay đổi ở máy dev. Nút chuyển mode chỉ đổi nơi nhận traffic, không build hay deploy code mới.

Quy trình khuyến nghị:

1. **Nhánh tính năng:** tạo commit trên nhánh làm việc và mở PR vào nhánh staging; không sửa trực tiếp nhánh production. Nút Push chỉ đẩy nhánh hiện đang checkout, không tự đẩy cùng commit sang nhánh staging hoặc production. Đưa code vào staging bằng PR/merge theo quy trình bảo vệ nhánh; sau khi merge, xác nhận `staging` chứa commit dự kiến. Không dùng `curl` thay cho Git push/PR hoặc để vượt qua branch protection. CI chạy typecheck, test liên quan và build cho cả frontend/backend trước khi cho merge.
2. **Preview theo PR:** Vercel tạo Preview để xem frontend. Backend Preview/Staging chỉ được kết nối dữ liệu sau khi đã xác minh candidate read-only, credential chỉ đọc và không có side effect ghi từ GET/background task. Các điều kiện đó hiện chưa hoàn tất; tới khi được xác minh, không dùng candidate để thao tác trên MongoDB production.
3. **Tự deploy staging sau merge:** cấu hình Vercel Preview/Staging và Render Staging theo cùng nhánh staging, bật auto-deploy khi có commit mới. Kiểm tra commit SHA trên cả hai dịch vụ trùng nhau và tương ứng với commit đã merge vào `staging`; không coi trạng thái “deploy thành công” riêng lẻ là bằng chứng frontend gọi đúng backend.
4. **Smoke test staging:** kiểm tra frontend tải được, backend `/readyz` khỏe, rewrite `/api/*` trỏ đúng URL staging, đăng nhập admin và các API cần thiết trả đúng trạng thái. Với thay đổi review, xác nhận menu “Quản lý đánh giá” xuất hiện và `/api/reviews/admin` không còn `ROUTE_NOT_FOUND`. Chỉ chạy thao tác ghi khi staging có dữ liệu/credential được phê duyệt riêng.
5. **Promote production:** tạo PR đã kiểm thử vào nhánh production. Triển khai backend tương thích trước frontend khi thay đổi thêm API; sau khi cả hai deployment khỏe và cùng phiên bản mong đợi mới chạy preflight rồi mới chuyển Worker traffic. Với thay đổi breaking API, cần giữ tương thích ngược hoặc triển khai theo hai bước backend/frontend.
6. **Rollback:** nếu deploy lỗi, rollback deployment frontend và backend tới phiên bản tốt gần nhất, xác nhận health lại, rồi mới đổi traffic. Không dùng đổi mode Tunnel ↔ Vercel/Render để thay cho rollback code; không cho hai backend cùng có quyền ghi vào cùng MongoDB.

### Cấu hình cần có để giảm thao tác thủ công

- Chọn rõ một nhánh staging và một nhánh production; cấu hình Vercel/Render chỉ theo dõi đúng nhánh tương ứng. Nút Push trong workspace chỉ cập nhật nhánh checkout hiện tại; để cập nhật staging, tạo/merge PR vào `staging` theo branch protection rồi xác minh commit SHA ở GitHub và dashboard provider. Tên branch, Root Directory, build/start command và environment variables phải lấy từ dashboard thật, không suy đoán.
- Bật deploy tự động cho staging sau merge; giữ production sau merge vào nhánh production, có CI checks bắt buộc và approval phù hợp. Không bật auto-deploy production từ mọi nhánh hoặc từ commit chưa qua PR.
- Lưu commit SHA đang chạy ở cả frontend và backend (deployment dashboard hoặc health metadata) để phát hiện hai dịch vụ lệch phiên bản.
- Gắn health check cho frontend và backend; giữ preflight Worker như một cổng kiểm tra routing. Health check phải kiểm tra URL backend đúng môi trường, không chỉ kiểm tra frontend trả HTTP 200.
- Không lưu secret trong Git, Markdown hoặc build log. Staging dùng environment riêng và không được nhận credential ghi production.

**Giới hạn hiện tại:** auto-deploy, CI gates, kiểm tra commit SHA đồng bộ và smoke test end-to-end staging chưa được xác minh. Backend candidate read-only chưa được triển khai/kiểm thử với MongoDB quyền đọc thực tế và chưa audit hết side effect của GET; vì vậy chưa an toàn để bật staging test trên database production. Tới khi các điều kiện này hoàn tất, tiếp tục dùng quy trình deploy/kiểm tra thủ công hiện hành và không cutover production chỉ dựa trên việc deployment báo thành công.

## Các bước chuẩn bị an toàn

### 1. Giữ nguyên production hiện tại

- Không xóa, sửa hoặc thay thế DNS record đang phục vụ `manln.online`, `www.manln.online` hay `backend.manln.online`.
- Không đổi nameserver, Tunnel ingress, origin service hoặc port.
- Có thể dùng domain mặc định `*.vercel.app` để kiểm tra frontend Vercel hoặc domain `*.netlify.app` do Netlify cấp để kiểm tra frontend Netlify; các domain này chưa chuyển traffic production từ Cloudflare.
- Có thể dùng URL staging do Render cấp (thường có dạng `https://<tên-dịch-vụ>.onrender.com`) hoặc URL public do Railway cấp để kiểm tra riêng backend; dùng chính URL hiện trong dashboard nhà cung cấp, không cần đổi DNS production.
- Ghi nhận cấu hình hiện tại và người có quyền rollback trước khi thay đổi routing.

### 2. Chuẩn bị candidate Vercel + Render

- Theo yêu cầu vận hành, không tạo database khác. Candidate chỉ được dùng MongoDB credential có quyền đọc, cùng namespace production; không cấp credential ghi.
- Backend có gate `DEPLOYMENT_CANDIDATE_READ_ONLY=true`: từ chối HTTP method ghi, chặn mọi đường dẫn webhook ở mọi method, không chạy worker/scheduler ghi dữ liệu và từ chối Socket.IO. Candidate phải đồng thời dùng `MONGO_READ_ONLY_URI`; helper `src/config/mongoConnection.js` fail closed khi thiếu URI này hoặc caller truyền URI khác, không fallback sang `MONGO_URI`. Guard chưa xác minh quyền MongoDB user và không bao phủ script gọi trực tiếp `mongoose.connect()`/raw driver. Analytics cache-clear chỉ nhận POST. Policy có test offline nhưng chưa được triển khai trên Render, kiểm thử với MongoDB quyền đọc thực tế hoặc audit hết side effect của mọi GET endpoint; không kết nối candidate cho tới khi các kiểm tra này hoàn tất.
- Tạo candidate backend Render và frontend Vercel Preview từ nhánh phù hợp; frontend dùng Root Directory `online-store-frontend`. Lấy URL do từng dashboard cấp.
- Khi đã có read-only gate, gắn candidate Render với backend custom domain theo quy ước `backend.<hostname storefront>` trước khi build Vercel Preview; không cho candidate thực hiện mutation trên dữ liệu production.
- Kiểm thử riêng cách Vercel xử lý SSR, image optimization, rewrites/proxy `/api/*`, cookies và websocket; nếu tính năng nào không tương thích thì dừng trước khi gắn hostname production.
- Không đưa token, secret, connection string hoặc giá trị biến môi trường nhạy cảm vào tài liệu, Git, log hay ảnh chụp.

### 3. Kiểm thử candidate có quyền production tối thiểu

Chỉ sau khi read-only gate và giới hạn truy cập được xác minh, kiểm tra trên URL Preview/candidate:

- Các trang đọc dữ liệu, ảnh, nội dung đa ngôn ngữ, health endpoint và API GET cần thiết.
- Xác thực/cookie chỉ trong phạm vi đã phê duyệt; không tạo người dùng hoặc thay đổi trạng thái dữ liệu thật.
- Không chạy checkout, tạo đơn, thay tồn kho, upload ghi dữ liệu, seed, migration, gửi email hoặc thanh toán trên Preview.
- Kiểm tra Socket.IO, sitemap và URL trực tiếp backend ở chế độ không ghi.
- Theo dõi log của Vercel/Render; nếu có request mutation tới database production, dừng candidate và thu hồi quyền truy cập cho tới khi nguyên nhân được khắc phục.
- Chỉ chạy kiểm thử ghi có kiểm soát sau khi luồng production đã được chuyển và có xác nhận rõ ràng về tác động.

Frontend dùng backend origin suy từ `NEXT_PUBLIC_SITE_URL` (hoặc Builder override) cho SSR và Socket.IO; vì vậy chỉ đổi rewrite chưa đủ để xác nhận toàn bộ ứng dụng hoạt động trên backend Render hoặc Railway. Cần kiểm thử từng luồng và xác nhận custom domain backend trỏ đúng dịch vụ.

## Cơ chế chuyển toàn bộ

Worker đặt trước hostname production và Durable Object state/queue đã được triển khai. Production routes `manln.online/*` và `backend.manln.online/*` đã gắn vào Worker `online-store`; Worker Secrets và Tunnel origins riêng đã được cấu hình. Source hiện chỉ hỗ trợ hai mode:

- **`tunnel`**: chuyển website tới frontend hiện tại; API và các dịch vụ liên quan tiếp tục dùng backend/Tunnel hiện tại.
- **`vercel-render`**: chuyển website tới frontend Vercel; API `/api/*` của frontend Vercel được rewrite tới backend Render.

Worker yêu cầu hostname website và API được cấu hình riêng bằng `DEPLOYMENT_PUBLIC_FRONTEND_HOST` và `DEPLOYMENT_PUBLIC_BACKEND_HOST`; không có hostname public mặc định trong code. Hai hostname phải khác nhau, khớp DNS/Worker routes và không được dùng làm upstream origin để tránh vòng lặp. Worker chuyển traffic của cả hai hostname theo một mode duy nhất; `/admin/deployment` chỉ đổi upstream mode và không thay các hostname public. Worker khóa job đồng thời, ghi sự kiện Durable Object, kiểm tra health trước/sau và chỉ đổi mode sau khi thao tác service hoàn tất. Khi stop thất bại hoặc health check candidate thất bại, Worker xếp job `startTunnelApps` để phục hồi. Nếu runner offline, cần xử lý thủ công trên Windows; không coi recovery tự động là bảo đảm khi runner/control plane mất kết nối. `netlify-railway` chưa được Worker hỗ trợ. Cấu hình hostname linh hoạt không tự thêm mode VPS hoặc runner Linux.

### Mục tiêu mở rộng: chuyển đổi giữa nhiều deployment lane (đề xuất, chưa triển khai)

Ý tưởng khả thi: giữ nguyên cặp hostname public và cho Super Admin chủ động chọn lane đang nhận traffic, ví dụ `tunnel`, `vercel-render`, sau đó có thể thêm `netlify-railway` hoặc VPS. Đây là chuyển đổi giữa các cặp frontend/backend hoàn chỉnh, không phải luân phiên các replica `cloudflared`; hai connector của cùng Tunnel vẫn phục vụ cùng một lane. Không tự động đảo lane theo timer nếu chưa có yêu cầu và chính sách riêng.

Hiện UI `/admin/deployment`, backend và Worker chỉ hỗ trợ hai mode production `tunnel` ↔ `vercel-render`. Các lựa chọn Vercel/Render trong phần source-control là target deploy staging riêng, không phải danh sách lane production. Worker trong source đã có registry cố định ghép hai cặp origins, health path và yêu cầu Tunnel Access cho hai lane hiện hữu. Registry chưa tạo thêm lane production hay thay đổi workflow; thêm lane mới vẫn cần mở rộng đồng bộ UI, API/backend, Worker/Durable Object và runner, trong khi runner hiện chỉ cho phép hai action bật/tắt service Tunnel. Thay đổi registry này chưa được xác minh trên Cloudflare runtime.

Trước khi triển khai nhiều lane, cần thiết kế tối thiểu:

- Registry lane có ID ổn định, frontend/backend origin đã provision, health path, revision/deployment ID, readiness checks và hành động chuyển/khôi phục được allowlist. Không nhận shell command, service name hay URL tùy ý từ request Admin.
- UI hiển thị lane hiện tại, lane đích, revision và kết quả preflight/smoke test; yêu cầu Super Admin xác nhận, khóa job đồng thời, ghi audit và chỉ đổi cả frontend/API cùng một lần. Deploy candidate và chuyển traffic production vẫn là hai thao tác riêng.
- Fencing quyền ghi ở tầng database: mọi API mutation, worker/scheduler và tiến trình nền phải kiểm tra lease/epoch của lane đang active; chỉ một lane được quyền ghi tại một thời điểm. Job lease của Durable Object chỉ khóa thao tác chuyển đổi, không ngăn backend cũ tiếp tục ghi MongoDB. Chưa có fencing này thì phải chuyển tuần tự trong maintenance window, dừng/đợi backend nguồn quiescent trước khi cấp quyền ghi cho lane đích; không bật hai backend có quyền ghi cùng MongoDB.
- Kiểm tra target trước cutover và kiểm tra lại sau khi chuyển; bổ sung giám sát liên tục, tiêu chí tự/manual rollback và phục hồi khi runner, Worker hoặc provider mất kết nối. Health endpoint đơn thuần không thay smoke test login, cookie, API, upload, WebSocket và callback.
- Kiểm thử mọi cặp source → target, lỗi từng bước, timeout, stale job, mất runner, rollback và bảo đảm fencing; xác minh riêng DNS, TLS, callbacks và cấu hình provider. Worker chỉ đổi upstream đã cấu hình, không provision lane hay sửa dashboard/DNS nhà cung cấp.

Chỉ xem đây là khả năng mở rộng sau khi thiết kế và kiểm thử fencing/rollback. Hiện chưa có UI chọn lane tổng quát, chưa hỗ trợ lane thứ ba và chưa an toàn để bật nhiều backend ghi luân phiên chỉ bằng cách đổi mode routing.

### Nút dừng dịch vụ Tunnel

- API `online-store-backend/src/routes/deploymentRoutes.js` chỉ cho Super Admin gọi status, preflight, cutover, rollback, job status và cập nhật router connection. Form `/admin/deployment` tải/lưu Worker origins, runner identity/path, checklist và backend router connection; control token và runner token được mã hóa trong backend và lưu yêu cầu xác thực lại mật khẩu. API cấu hình thông thường không trả plaintext; riêng runner token đã lưu có thể được Super Admin xem lại sau khi xác thực mật khẩu, thao tác được ghi audit. Các giá trị Worker/runner trong form chỉ là cấu hình tham chiếu, chưa tự cập nhật Cloudflare hoặc WinSW; phải đồng bộ thủ công. Nếu không dùng form, backend có thể dùng `DEPLOYMENT_ROUTER_URL` và `DEPLOYMENT_CONTROL_TOKEN` từ environment. `DEPLOYMENT_SWITCH_ENABLED` phải được cấu hình `true` mới nhận cutover/rollback; mặc định thao tác bị khóa.
- UI `/admin/deployment` yêu cầu preflight Vercel + Render đạt, runner heartbeat còn mới và xác nhận trên trình duyệt trước cutover. UI có theo dõi job và hiển thị audit phía backend/Worker.
- Worker nhận action allowlist `stopTunnelApps`/`startTunnelApps`; runner `online-store-backend/scripts/deployment-runner.js` chỉ gọi hai thao tác Node cố định trong `deployment-windows.js`. Không nhận command, script path, service name hoặc port từ request.
- Runner điều khiển đúng hai service `LaptopStoreBackend` và `LaptopStoreFrontend`; không dừng `LaptopStoreTunnel`. Bốn WinSW service trên host là `LaptopStoreBackend`, `LaptopStoreFrontend`, `LaptopStoreTunnel`, `LaptopStoreDeploymentRunner`; service account `NT SERVICE\<service-id>`, SID type `UNRESTRICTED`, startup `Manual`. Cả bốn service hiện `Stopped`; Worker status gần nhất báo Runner offline.
- Installer không chuyển toàn bộ ứng dụng sang thư mục dùng chung. WinSW XML hiện đặt working directory Backend/Frontend trong `E:\dev-camp\24-9-27`; dependencies lấy từ `node_modules` của checkout đó. WinSW executable/XML, log, secrets DPAPI và helper Tunnel/Runner vẫn nằm dưới `C:\ProgramData\LaptopStore`; `tunnel.js`/`deployment-runner.js` là bản copy riêng và không tự cập nhật theo source.
- Windows Service Control Manager giữ service registration machine-wide trên host, nhưng service vẫn phụ thuộc đường dẫn checkout đã cài. Tải code vào thư mục khác không tự chuyển service sang checkout mới. Tải đè đúng thư mục cũ cập nhật source Backend/Frontend nhưng không tự restart service; helper trong `ProgramData` vẫn là bản copy cũ cho tới khi được cập nhật riêng.
- Installer cũng thay ACL trên cây thư mục Backend/Frontend để cấp quyền đọc cho service accounts và giới hạn ACL các file `.env`; nó lưu ACL cũ trong thư mục temp do installer in ra. Không xóa bản backup ACL. Installer hiện từ chối ghi đè service hoặc `C:\ProgramData\LaptopStore`; không chạy lại installer như một lệnh cập nhật. Cần quy trình update riêng để thay đường dẫn/helper an toàn.
- Preflight Worker mặc định dùng `/readyz` cho backend. Job queue/trạng thái nằm trong Durable Object độc lập với backend Tunnel; heartbeat stale chặn tạo job mới. Không để backend API tự chạy shell/npm rồi tự dừng.
- Với mỗi lần chuyển mode trong tương lai, chỉ thực hiện sau khi URL/origin, Worker routes, secrets, DO binding, Runner và rollback đã được xác minh trên staging. Health check đơn thuần không xác minh cookies, websocket, upload, callback hay tương thích Next.js.

### Hướng mục tiêu dài hạn (chưa triển khai): điều phối qua API nhà cung cấp, không duy trì máy runner

- Đây là hướng mục tiêu dài hạn, chưa phải trạng thái triển khai hiện tại: thay Windows runner bằng API Vercel/Render từ backend; không dùng file `.ps1` trong code. Render được chọn làm backend đích; tích hợp API chưa triển khai. Hiện luồng control plane vẫn dùng Windows runner đã đăng ký qua WinSW trên host.
- Bước đầu dùng Render Free cho staging và preflight. Render Free ngủ sau 15 phút không có traffic, có thể mất khoảng một phút để khởi động lại và không được Render khuyến nghị cho production; health check không giữ service thức. Không cấp quyền ghi production hoặc cutover production khi backend đích vẫn chạy gói Free.
- Backend cần dùng credential API riêng, quyền tối thiểu, lưu trong secret store phía server; không gửi credential xuống frontend, không ghi vào response/log. Tác vụ phải có allowlist, audit, timeout, retry có giới hạn và chống tạo job trùng.
- API Vercel/Render chỉ điều khiển tài nguyên tương ứng trên nhà cung cấp; chúng không dừng các tiến trình Node đang chạy cục bộ qua Cloudflare Tunnel. Máy Windows có bốn WinSW services đã đăng ký; lần kiểm tra gần nhất vẫn có Node processes nghe cổng `3000` và `5000`, Tunnel đang forward tới hai cổng này. Cần thiết kế chuyển tiếp/fencing rõ ràng để backend Tunnel không tiếp tục ghi vào cùng MongoDB khi Render được cấp quyền ghi.
- Không tạo tài khoản Windows runner, file token DPAPI hoặc cài runner service cho hướng này. Runner và Worker actions hiện có vẫn còn trong source; cần thay đổi UI/backend/Worker đồng bộ trước khi bật đường đi mới.
- Candidate Render dùng cùng MongoDB production với credential chỉ đọc trong kiểm thử; không tạo database mới. Cần xác minh quy trình chuyển quyền ghi trong maintenance window và rollback để tại mọi thời điểm chỉ một backend được phép ghi.
- Giữ `DEPLOYMENT_SWITCH_ENABLED=false` và không cutover cho tới khi tích hợp API, quyền truy cập, fencing, preflight và rollback được kiểm thử trên staging. Chỉ xem xét cutover production sau khi chọn cấu hình Render phù hợp cho production và kiểm thử được fencing/rollback.


Trước khi bật cơ chế này, cần có URL đã xác minh cho frontend/backend Vercel + Render; hostname riêng cho frontend/backend Tunnel được bảo vệ bằng Cloudflare Access; và hostname staging cho Worker. Phải kiểm tra cách chuyển tiếp `Host`, HTTPS/TLS, header, cookie, websocket, body upload, timeout, cache và các đường dẫn callback. Với Tunnel origins, xác minh Access policy chỉ cấp Service Auth và Worker secrets chỉ được cấu hình cho đúng Worker deployment. Không tạo Worker route production hay chỉnh DNS chỉ dựa trên ví dụ trong tài liệu; cần kiểm thử trên hostname staging trước. Không gửi token/secret qua chat hoặc ghi vào Markdown.

### Runner token cho kiến trúc hiện tại

`DEPLOYMENT_RUNNER_TOKEN` là bí mật riêng của Worker runner, không phải Tunnel token hay `DEPLOYMENT_CONTROL_TOKEN`. Installer `online-store-backend/scripts/install-winsw-services.js` hỏi riêng hai token bằng prompt ẩn, bảo vệ chúng bằng Windows DPAPI `LocalMachine`, rồi lưu file dưới `C:\ProgramData\LaptopStore\secrets`; ACL cấp quyền đọc tương ứng cho service Tunnel và runner. Không đưa plaintext token vào Markdown, log hoặc chat.

Cấu hình Runner ID và Runner token trong backend/Worker phải khớp với giá trị trong service XML/DPAPI file. Form admin không tự đồng bộ Worker Secret hoặc file Windows. Khi thay token hay Runner ID, cần cập nhật hai phía theo kế hoạch vận hành và xác nhận heartbeat; không chạy lại installer hiện tại để cập nhật vì installer từ chối service/data directory đã tồn tại. Control token là bí mật riêng và không được dùng chung.

## Quy trình chuyển production sau khi đã có điều phối

1. Xác nhận stack đích khỏe mạnh, dùng đúng `MONGO_URI` production và đúng phiên bản ứng dụng; candidate chỉ được ghi dữ liệu sau khi trở thành luồng production được chọn.
2. Xem bản diff cấu hình routing: chế độ hiện tại, chế độ đích, hostname/origin bị tác động và các callback liên quan.
3. Xác nhận không có deploy/switch khác đang chạy; lưu lại phiên bản cấu hình để rollback.
4. Bắt đầu maintenance window. Admin xác nhận cutover; Worker tạo job nhưng giữ mode `tunnel` cho đến khi hoàn tất.
5. Runner WinSW độc lập gọi script cố định để dừng `LaptopStoreBackend` và `LaptopStoreFrontend`. Sau khi target Vercel + Render qua health check, Worker mới chuyển mode đồng bộ sang target. Job ID/trạng thái được UI theo dõi.
6. Xác nhận hai service cũ đã dừng. Render candidate chỉ có Mongo quyền đọc; trước khi cho phép thao tác ghi production, cần quy trình promotion riêng đã được kiểm thử để cấp credential ghi/chạy backend production mà không làm hai backend cùng ghi. Quy trình promotion này hiện chưa được tự động hóa.
7. Giữ `LaptopStoreTunnel` cùng cấu hình service cũ cho rollback. Kiểm tra health, đăng nhập và các thao tác đọc trước; chỉ tạo đơn thử hoặc thao tác ghi sau khi được phê duyệt rõ ràng, có phạm vi/đơn test đã định trước và có cách xử lý dữ liệu phát sinh.
8. Nếu routing hoặc health check thất bại, trước khi rollback phải dừng Render backend từ dashboard nhà cung cấp; UI yêu cầu admin xác nhận Render đã dừng. Runner khởi động lại cả frontend/backend cũ, Worker chỉ trả mode về Tunnel sau khi health check thành công.

Không coi việc API Cloudflare Tunnel còn kết nối là bằng chứng frontend Vercel/Render hoặc Netlify/Railway đã hoạt động, hoặc ngược lại.

## Vấn đề: deploy staging và cutover production chưa nối thành một quy trình rõ ràng

Trang `/admin/deployment` có hai nhóm thao tác dễ gây hiểu nhầm:

- Chọn target `Vercel`, `Render` hoặc cả hai để gửi một revision từ GitHub/GitLab tới môi trường **staging/preview**.
- Nút cutover/rollback đổi mode routing **production** giữa Tunnel và Vercel + Render.

Hai nhóm này có tác động khác nhau. Deploy staging không chuyển traffic production; phản hồi thành công ban đầu chỉ cho biết nhà cung cấp đã nhận yêu cầu. Backend hiện truy vấn deployment ID tại Vercel và Render, chờ trạng thái `READY`/`live`, rồi so sánh SHA trước khi cho lưu smoke-test approval. Trạng thái không nhận diện được SHA, SHA khác, deployment lỗi hoặc API provider lỗi đều không đủ điều kiện xác minh. Preflight chỉ gọi health endpoint đã cấu hình và không thay thế smoke test. Approval vẫn là xác nhận của Super Admin, không tự chứng minh toàn bộ chức năng staging.

Ngoài ra, cutover hiện dừng `LaptopStoreBackend` và `LaptopStoreFrontend` trước khi Worker đổi mode sang Vercel + Render. Thứ tự này tránh hai luồng cùng phục vụ production nhưng có thể tạo khoảng gián đoạn trong lúc runner dừng dịch vụ và Worker hoàn tất health check.

## Cách xử lý trên giao diện

Giao diện hiện thể hiện luồng staging → production theo các bước:

0. **Kết nối source control:** Super Admin bấm kết nối GitHub hoặc GitLab, đăng nhập/ủy quyền ở provider rồi được redirect về cửa hàng. OAuth client và callback URL được cấu hình một lần ở backend; không cần cài ứng dụng hoặc lưu token trên máy admin. Callback dùng state dùng một lần và PKCE; access/refresh token được mã hóa, gắn với tài khoản admin. GitHub OAuth App dùng scope `repo` để đọc private repository nhưng scope này rộng hơn read-only; GitLab dùng `read_api read_repository`. Đăng ký callback theo route `/api/admin/deployment/source-control/{provider}/callback` trên backend production/staging tương ứng. Nếu chưa cấu hình client ID/secret/callback URL, thao tác kết nối sẽ báo chưa cấu hình.
1. **Deploy staging:** sau khi OAuth hoàn tất, backend tải repository/branch/commit của tài khoản đang đăng nhập. Chọn cùng repository, branch và commit SHA; chọn cả Vercel Preview lẫn Render staging. Deploy một dịch vụ hoặc một phần thất bại không đủ điều kiện cutover.
2. **Xác minh staging:** mở thông tin deployment của Vercel và Render, xác nhận cả hai đang chạy đúng SHA đã chọn, rồi thực hiện smoke test staging. Sau đó đánh dấu xác nhận trên giao diện.
3. **Preflight và cutover:** chạy lại preflight Vercel + Render cho revision vừa xác minh. Nút cutover chỉ mở khi các bước staging trên cùng revision đã đạt, mode hiện tại là `tunnel`, switch được bật, runner online và không có job đang chạy. Cutover vẫn là thao tác production riêng, có bước xác nhận; deploy staging không tự chuyển traffic.

Nếu thay repository, branch, SHA hoặc target, giao diện xóa xác nhận smoke test và preflight cũ để tránh dùng kết quả của revision trước. Chỉ deploy cả hai dịch vụ mới tạo điều kiện tiếp tục quy trình.

## Giới hạn và yêu cầu vận hành

- Backend lưu revision staging cuối cùng mà API đã nhận yêu cầu deploy thành công cho cả Vercel và Render. Trước khi ghi nhận smoke test, backend truy vấn đúng deployment ID của từng provider, yêu cầu Vercel `READY` và Render `live`, rồi xác nhận SHA khớp revision. Không nhận diện được SHA, trạng thái chưa sẵn sàng, provider API lỗi hoặc SHA không khớp đều chặn approval. Super Admin phải xác nhận lại password; approval gắn provider/repository/branch/SHA, hết hạn sau 4 giờ và chỉ dùng một lần. Mọi deploy mới xóa deployment/approval đang lưu.
- Endpoint cutover bắt buộc approval ID và đúng revision; thiếu, sai revision hoặc hết hạn sẽ bị từ chối. Trạng thái provider được kiểm tra khi ghi nhận smoke test, chưa được kiểm tra lại nguyên tử ngay tại cutover; không deploy revision khác hoặc thay đổi staging trong khoảng này. Status API không thay thế smoke test thật, kiểm tra URL/runtime hoặc đối chiếu dashboard provider.
- Preflight UI gắn với revision đang chọn nhưng Worker chỉ kiểm tra health; Worker cũng chạy lại health trong cutover. Không coi approval hoặc health là bằng chứng về toàn bộ chức năng; đối chiếu dashboard provider, Worker status, route Cloudflare và log traffic.
- Health preflight không chứng minh đăng nhập, thanh toán, callback, upload, WebSocket hoặc quyền ghi dữ liệu hoạt động đúng. Chỉ cutover sau khi smoke test phù hợp đã được duyệt.
- Không để Tunnel và Render đồng thời có quyền ghi vào cùng MongoDB. Giữ luồng cũ sẵn sàng cho rollback không đồng nghĩa được để cả hai backend cùng ghi.
- Giao diện chưa loại bỏ deadtime của thứ tự cutover hiện tại. Muốn tránh downtime mà vẫn tránh split-brain cần một quy trình phối hợp route switch và quyền ghi có fencing/lease dùng chung; chưa được triển khai hoặc kiểm thử ở đây. Không đổi thứ tự dừng service/đổi mode chỉ để giảm deadtime nếu chưa có cơ chế bảo đảm chỉ một writer.

## DNS, callback và rollback

- DNS là sổ định tuyến theo hostname; chỉ một cấu hình routing có hiệu lực cho một hostname tại một thời điểm. Giữ Cloudflare quản lý zone không đồng nghĩa mọi hostname phải trỏ tới cùng dịch vụ.
- Không xóa record của `backend.manln.online` khi chuyển frontend. Không thay DNS apex/`www` nếu chưa có routing layer và kế hoạch rollback được kiểm thử.
- Trước khi đổi backend production, xác nhận URL webhook PayPal/VNPay và các callback bên thứ ba đang tới backend có thể xác minh chữ ký và ghi nhận giao dịch. Không đổi callback trước khi backend đích sẵn sàng.
- Rollback không tự dừng dịch vụ Render. Admin phải dừng Render backend ở dashboard trước; sau đó rollback được xếp thành job `startTunnelApps`, Worker chỉ chuyển mode về `tunnel` sau khi hai service cũ khởi động và health check Tunnel đạt. Không xóa dịch vụ hay record đang hoạt động để xử lý sự cố.
- Sau rollback, xác nhận frontend/API, đăng nhập, checkout và webhook hoạt động; giữ log/audit để điều tra nguyên nhân.

## Giới hạn phạm vi

Lỗi `GET /api/settings/admin` trả `400 INVALID_SETTINGS_FIELDS` ở preview là dấu hiệu backend runtime chưa khớp với frontend/source đang kiểm tra; backend source hiện tại chỉ áp dụng validation này cho payload cập nhật. Cần xác minh URL backend mà preview đang proxy tới và triển khai phiên bản backend tương ứng trước khi xác nhận cấu hình website domain. Lỗi này riêng với `503 DEPLOYMENT_ROUTER_NOT_CONFIGURED`: lỗi thứ hai cho biết Worker control plane chưa được cấu hình.

Provider Catalog hiện chỉ lưu metadata/cấu hình provider; metadata Vercel, Render hoặc Cloudflare Tunnel không tự tạo deployment hay đổi DNS. Control switch Vercel + Render là luồng riêng; chưa tự quản lý deployment hoặc bật quyền ghi MongoDB cho Render. `netlify-railway` vẫn chưa được hỗ trợ. Không bật production switch trước khi hoàn tất cấu hình hạ tầng, promotion credential, quyền runner và staging tests.
