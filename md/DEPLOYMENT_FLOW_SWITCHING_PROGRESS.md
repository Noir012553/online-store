# Tiến độ triển khai chuyển luồng deploy

## Cutover production sang `manln.io.vn` — 2026-12-18

### Domain và Worker routing

- Production chuyển từ `manln.online` (hết hạn, NXDOMAIN) sang `manln.io.vn`. Cặp hostname công khai: `https://www.manln.io.vn` (storefront) và `https://backend.manln.io.vn` (backend API).
- Worker `online-store` (`online-store.noir012553.workers.dev`) gắn route tường minh `www.manln.io.vn/*` và `backend.manln.io.vn/*` trong zone `manln.io.vn`; không dùng wildcard `*.manln.io.vn/*` vì sẽ bắt nhầm host `tunnel-*`. DNS hai hostname để Proxied (mây cam) cho route kích hoạt; apex `manln.io.vn` trả 308 về `www`.
- `cloudflare/deployment-router/wrangler.toml`: đổi `name` thành `online-store` để build từ GitHub deploy đúng Worker đang chạy, thêm `DEPLOYMENT_PUBLIC_FRONTEND_HOST=www.manln.io.vn` và `DEPLOYMENT_PUBLIC_BACKEND_HOST=backend.manln.io.vn`; `DEPLOYMENT_INITIAL_MODE` giữ `tunnel`.

### Lỗi 503 / 530 / 403

- **503** "Worker đã nhận request nhưng thiếu cấu hình an toàn": thiếu binding `DEPLOYMENT_PUBLIC_FRONTEND_HOST`/`DEPLOYMENT_PUBLIC_BACKEND_HOST`. Đã thêm 2 var trên Worker dashboard và trong `wrangler.toml`; nếu chỉ thêm trên dashboard, lần build từ GitHub sẽ ghi đè và xóa lại.
- **530** "Origin DNS error | tunnel-backend.manln.online": hai secret `TUNNEL_FRONTEND_ORIGIN`/`TUNNEL_BACKEND_ORIGIN` còn trỏ host `.online`, đã ghi đè sang `https://tunnel-frontend.manln.io.vn`/`https://tunnel-backend.manln.io.vn`.
- **403** mọi public host: Worker gửi Cloudflare Access Service Token cũ không khớp policy. Đã tạo Service Token mới và trỏ policy Service Auth `allow-online-store-tunnel-origin-worker-v2` (Include → token mới). Client Secret chỉ hiện một lần, refresh token không xem lại được nên phải tạo token mới; giá trị mới nạp vào `TUNNEL_ACCESS_CLIENT_ID`/`TUNNEL_ACCESS_CLIENT_SECRET` của backend `.env` (không git track).

### Login 500 qua `tunnel-frontend`

- `POST /api/users/login` và `/api/users/logout` qua `https://tunnel-frontend.manln.io.vn` trả 500: CORS allowlist backend (dựa trên `StoreSettings.branding.siteUrl` + www/apex) không cho origin `tunnel-frontend`; lỗi `Not allowed by CORS` không có `statusCode` nên errorMiddleware trả 500. Đã chọn dùng `https://www.manln.io.vn` làm origin chính, không mở rộng CORS cho host tunnel; login qua `www` hoạt động, sai mật khẩu trả 400.
- `tunnel-frontend.manln.io.vn`/`tunnel-backend.manln.io.vn` trả 403 là đúng thiết kế Cloudflare Access (chỉ Worker kèm Service Token đi qua).

### Tunnel và `.env`

- `online-store-backend/.cloudflared/config.windows.yml`: tunnel ID đổi sang `f2ecd693-22cf-4528-896e-d61fdaf8e825`, `credentials-file` trỏ `C:\Users\noir0\.cloudflared\...`, bỏ ingress `www`/`backend` (Worker đã xử lý), giữ `tunnel-frontend`/`tunnel-backend` và `http_status:404`. Tunnel chạy bằng token nên `credentials-file` chỉ dùng khi chạy tay với `--config`.
- Backend `.env`: `BACKEND_URL`/`FRONTEND_URL` và callback Google/VNPay/GitHub OAuth đã đổi sang `.io.vn`; thêm cặp `TUNNEL_ACCESS_CLIENT_ID`/`TUNNEL_ACCESS_CLIENT_SECRET`. `.env*` nằm trong `.gitignore`.
- `DEPLOYMENT_SWITCH_ENABLED=true` chỉ là cờ phía backend; Worker không đọc biến này.

### Kết quả kiểm chứng

- `www.manln.io.vn/`, `/login`, `/api/settings/public` → 200; `backend.manln.io.vn/readyz` → 200; apex → 308; login sai mật khẩu → 400; `tunnel-frontend`/`tunnel-backend` → 403.
- Không có header `x-vercel` trên `www` và `x-render-origin-server` trên `backend` ⇒ traffic đi Worker → Tunnel → local; `cloudflared` 1 process, `127.0.0.1:3000`/`:5000` reachable.

## Preview Vercel CORS và logout 500 — 2026-12-15

- Production storefront `https://www.manln.io.vn` đã được chuyển sang Vercel Production. Vercel project gắn `online-store-three-chi.vercel.app` với Production nhưng `www.manln.io.vn` trước đó gắn Preview/Pre-Production branch; hai hostname vì thế có cấu hình môi trường khác nhau.
- Console fetch tới Socket.IO từ Preview trả HTTP 400 Engine.IO code 3 và trình duyệt báo thiếu `Access-Control-Allow-Origin`; cùng endpoint với Origin `https://www.manln.io.vn` trước đó trả HTTP 200 và Engine.IO handshake. Backend chỉ tự allowlist `StoreSettings.branding.siteUrl` cùng www/apex counterpart, không tự cho phép alias preview Vercel.
- Đã thêm biến backend `ADDITIONAL_BROWSER_ORIGINS` để allowlist các origin HTTPS chính xác cho Express và Socket.IO; có regression test từ chối host gần giống và bỏ input URL không hợp lệ. Kiểm tra Console trên Preview xác nhận fetch polling bị chặn do thiếu `Access-Control-Allow-Origin`, với request trả `400`; WebSocket thất bại cùng nguyên nhân CORS.
- Cú pháp service backend qua `node --check`. Test tự động chưa chạy được do thiếu dependency `express`; `npm ci` bị chặn vì package.json và lockfile không đồng bộ, lock thiếu `gcp-metadata@7.0.1`. Chưa đặt biến trên Render hoặc deploy thay đổi này nên hiện chưa ảnh hưởng backend đang chạy.
- Để Preview hoạt động, đặt `ADDITIONAL_BROWSER_ORIGINS=https://online-store-three-chi.vercel.app` trên đúng Render service rồi deploy backend. Không mở rộng CORS cho toàn bộ `.vercel.app`; có thể dùng backend staging nếu không muốn Preview gọi production backend.
- `POST /api/users/logout` trả HTTP 500 vẫn chưa được chẩn đoán; cần Response body của request và log Render cùng thời điểm. CORS/WebSocket không giải thích được lỗi server-side 500.

## Cập nhật R2/CDN migration — 2026-12-14

### Triệu chứng và nguyên nhân

- Storefront báo `GET https://cdn.manln.online/... net::ERR_CONNECTION_REFUSED`. Các object vẫn tồn tại trong R2; cùng ba object path kiểm tra trực tiếp qua `https://cdn.manln.io.vn` đều trả HTTP 200.
- Backend production `/readyz` trả HTTP 200, `databaseConnected:true`, `startupReady:true`; `assetStorage` báo bucket `online-store` và `publicBaseUrl:https://cdn.manln.io.vn`. Provider runtime `cloudflare_r2` cũng được lưu với `R2_PUBLIC_BASE_URL=https://cdn.manln.io.vn` (configuration version 1).
- Chỉ đổi R2 runtime base URL không viết lại những URL đầy đủ đã lưu trong MongoDB. Browser vẫn yêu cầu host cũ cho đến khi các trường tham chiếu được cập nhật; không cần chuyển hay upload lại object R2 nếu object path giữ nguyên.

### Cập nhật banner và lỗi trong quá trình kiểm tra

- Ba banner dùng `.online` được cập nhật qua API Super Admin, giữ nguyên object key và metadata R2; API xác minh URL mới. Banner IDs: `6ad0c9195627778ca389f997`, `6ad0c91a5627778ca389f998`, `6ad0c91b5627778ca389f999`. Không có object R2 nào bị xóa hay di chuyển.
- Một lần kiểm tra banner trả 503; output `Found: 0` sau đó không hợp lệ vì truy vấn thất bại và mảng kết quả rỗng. Đã xử lý bằng cách kiểm tra `/readyz` và gọi lại `/api/banners`; cả hai sau đó trả 200.
- PowerShell command bị chạy nhầm trong `mongosh`, nơi PowerShell/JSON không cùng cú pháp; giải pháp là dùng đúng PowerShell prompt hoặc cú pháp JavaScript `db.collection(...).find(...)` trong `mongosh`.
- Các lần gọi login/count đầu thất bại do chạy tiếp các dòng sau lỗi, biến đầu vào/token rỗng, hoặc quoting giữa PowerShell và `node -e`. Kết quả chỉ được coi hợp lệ khi lệnh thoát thành công và có marker số đếm; lỗi không được diễn giải thành `0`.

### Toàn bộ URL ảnh đã lưu — kết quả migration

- Kiểm kê MongoDB `online-store` trên asset-bearing fields tìm thấy `57,697` chuỗi chứa `cdn.manln.online` và `0` chuỗi chứa `cdn.manln.ap.vn`. Con số là số lần xuất hiện trong fields/cache, không phải số file riêng.
- Phân bổ occurrences `.online`: `products` 12,848; `reviews` 1,208; `aboutmedias` 18; `orders` 633; `product_catalog_translation_cache` 42,990. Có 5,664 documents bị cập nhật. Các collection khác trong allowlist không có match.
- Migration MongoDB thay host `.online`/`.ap.vn` bằng `cdn.manln.io.vn`, giữ nguyên object paths, không copy/xóa object. Kết quả sau migration: `57,697` occurrences được cập nhật và `0` hostname cũ còn lại trong các fields đã quét. Migration trước đó đã cập nhật riêng 3 banner nên chúng không nằm trong batch tổng thể.
- Sau migration cần hard-refresh storefront và kiểm tra ảnh sản phẩm/banner. Kết quả xác minh cuối từ trình duyệt chưa được cung cấp; các hostnames ngoài allowlist/fields đã rà soát không được tuyên bố là đã migrate.

### Việc còn theo dõi riêng

- Console trước migration còn ghi WebSocket trỏ tới `backend.manln.ap.vn` và `POST /api/users/logout` trả 500; đây là vấn đề frontend/backend cutover riêng, không phải lỗi object R2. Cần kiểm tra lại production build/env, deploy đúng backend origin `.io.vn`, rồi test logout và Socket.IO/WebSocket.
- `www.manln.io.vn` trước đó từng chuyển hướng tới Vercel SSO (HTTP 302), nên xác nhận domain đang gắn deployment Production và public access sau migration. Đây chưa được giải quyết bởi thao tác Mongo/R2.

## Quyết định domain storefront production — 2026-12-13

- Super Admin muốn chuyển storefront production sang `https://www.manln.io.vn/`, thay cho `https://manln.ap.vn/`; đây là domain production mục tiêu, không phải chỉ dùng cho staging.
- `manln.io.vn` ban đầu được cấu hình và xác minh như domain Preview/staging trên Vercel. Cần chuyển domain `www.manln.io.vn` sang deployment production trong Vercel và cập nhật cấu hình production tương ứng; cấu hình staging hiện có không đồng nghĩa cutover đã xảy ra.
- Backend production mục tiêu đổi sang `https://backend.manln.io.vn` để cùng domain gốc với storefront. Backend production hiện vẫn đang dùng `https://backend.manln.ap.vn`; giữ host này cho tới khi Render gắn custom domain mới, TLS hoạt động và `/readyz` trả 200. Sau đó đặt `BACKEND_URL=https://backend.manln.io.vn` tường minh cùng `FRONTEND_URL`/`NEXT_PUBLIC_SITE_URL=https://www.manln.io.vn` trong Vercel Production rồi redeploy.
- Trước/sau cutover cần cập nhật domain website trong `/admin/domain` thành `https://www.manln.io.vn`, kiểm tra DNS/TLS cả hai hostname, CORS/Socket.IO, canonical/sitemap, Google OAuth callback (`https://backend.manln.io.vn/api/users/auth/google/callback`), VNPay Return URL (`https://www.manln.io.vn/return`) và IPN (`https://backend.manln.io.vn/vnpay-api/webhook/vnpay`). Chỉ đổi callback sau khi backend host mới sẵn sàng và đối tác cập nhật URI.
- Chưa ghi nhận việc chuyển Vercel domain sang Production, provision `backend.manln.io.vn` trên Render, thay cấu hình runtime/callback hay hoàn tất smoke test production. Hai hostname mục tiêu cùng domain gốc `manln.io.vn`, nhưng vẫn cần kiểm thử Google OAuth/refresh-cookie và CORS thực tế; không coi cutover hoàn tất trước khi các luồng này đạt.

## Mục tiêu

Một thao tác Super Admin có preflight và xác nhận, dùng runner độc lập dừng hai service WinSW cũ rồi chuyển mode đồng bộ sang Vercel + Render. Nếu stop hoặc health check target thất bại, Worker xếp job start để phục hồi Tunnel.

## Mở rộng nhiều deployment lane — bước nền tảng trong source

- Mục tiêu vận hành là cho Super Admin chủ động chuyển lane production giữa Tunnel, Vercel + Render và các cặp nền tảng khác trong tương lai; không phải bật/tắt luân phiên các connector của cùng một Tunnel. Các replica `cloudflared` cùng Tunnel đều phục vụ một cấu hình origin/lane.
- Giao diện `/admin/deployment` hiện chỉ điều phối hai mode `tunnel` và `vercel-render`; chọn Vercel, Render hoặc cả hai ở source-control chỉ deploy staging, không tạo lựa chọn production lane mới. Worker, backend và Windows runner cũng đang hard-code hai mode cùng các action `startTunnelApps`/`stopTunnelApps`.
- Worker đã có registry cố định cho hai lane hiện hữu, ghép frontend/backend, health path và yêu cầu Cloudflare Access; routing và preflight cùng tra cứu registry này. Các mode không nằm trong allowlist bị từ chối. Đây chỉ là nền tảng trong source, chưa deploy hay xác minh trên Cloudflare runtime.
- Để hỗ trợ lane thứ ba vẫn cần registry và orchestration đồng bộ qua UI, backend, Worker/Durable Object và runner. Mỗi lane cần origin, health path, revision, preflight/smoke test, hành động chuyển/rollback và audit riêng; không chỉ thêm một mục vào registry Worker.
- Điều kiện chặn trước khi cho phép nhiều lane có backend production: fencing/lease ở tầng database để chỉ lane active được phép ghi, bao gồm API, worker/scheduler và tác vụ nền. Lease của job trong Worker chỉ bảo vệ job chuyển luồng, không fencing quyền ghi MongoDB. Chưa có cơ chế này thì chuyển tuần tự trong maintenance window, dừng và làm quiescent backend nguồn trước khi cấp quyền ghi cho backend đích; không để hai backend cùng ghi.
- Cần kiểm thử mọi cặp chuyển đổi, lỗi một phần, timeout, runner/provider offline, rollback và hoạt động sau cutover; health check không thay thế kiểm thử chức năng. Deploy staging và cutover production phải tiếp tục là hai thao tác tách biệt.
- Không tự động chuyển lane theo timer hoặc health signal ở giai đoạn đầu; chỉ cân nhắc sau khi định nghĩa rõ tiêu chí, thời gian ổn định, chống dao động, fencing và quy trình rollback.
- Trạng thái hiện tại: mới có guard source-side bắt buộc candidate dùng `MONGO_READ_ONLY_URI` qua helper `connectMongo()`; không có UI chọn lane tổng quát, hỗ trợ lane thứ ba hoặc database write fencing. Guard này không xác minh MongoDB user thật sự chỉ có quyền đọc và không bao phủ script gọi thẳng `mongoose.connect()`/raw driver. Không bật thêm lane production chỉ bằng cách sửa mode Worker.

## Bước bảo vệ candidate đã triển khai trong source

- `online-store-backend/src/config/mongoConnection.js` từ chối candidate mode nếu thiếu `MONGO_READ_ONLY_URI`, kể cả khi `MONGO_URI` có giá trị; nếu caller truyền URI khác URI read-only cũng bị từ chối.
- `online-store-backend/src/test/mongo-connection.test.js` kiểm tra fallback bị chặn, URI sai bị từ chối và hành vi production hiện tại không đổi.
- Chưa triển khai lên Render và chưa xác minh credential/role thực tế trong MongoDB Atlas. Đây chưa phải fencing giữa các deployment lane; các script gọi trực tiếp `mongoose.connect()` hoặc raw MongoDB driver vẫn cần được audit/giới hạn.
- Bước tiếp theo trước multi-lane write: tạo credential/role per-lane tại Atlas, audit mọi write path và tiến trình nền, xác minh candidate bằng user chỉ đọc thật, sau đó thiết kế quy trình cấp/thu hồi writer quyền theo lease/fencing.

## Sự cố domain `manln.ap.vn` — Cloudflare 525 (2026-12-11)

- Super Admin báo `GET https://manln.ap.vn/` và `/favicon.ico` trả trang Cloudflare `525 SSL handshake failed` lúc `2026-12-11 13:14:25 UTC`; Ray ID `a684c08c1a80b42d`. Nội dung trang cho biết Browser và Cloudflare tại Hong Kong hoạt động, nhưng TLS handshake tới origin thất bại. Đây là báo cáo từ trình duyệt người dùng, chưa được tái kiểm tra độc lập.
- `manln.ap.vn` là domain storefront mục tiêu mới. Tài liệu trước đó chỉ xác nhận Worker routes `manln.online/*` và `backend.manln.online/*`; chưa có bằng chứng route/DNS/SSL cho `manln.ap.vn` đã được provision. Không tự đổi DNS, route, SSL mode hoặc origin khi chưa xem cấu hình thật.
- Worker source hiện trả 502 JSON khi upstream `fetch()` lỗi; vì vậy trang 525 làm tăng khả năng request đang đi tới origin qua đường Cloudflare khác thay vì Worker route dự kiến. Đây chỉ là giả thuyết cho tới khi đối chiếu Worker logs/Ray ID và DNS target.
- Việc Super Admin kiểm thử chuyển đổi Tunnel ↔ Vercel + Render được hoãn theo yêu cầu; chưa ghi nhận cutover hoặc rollback end-to-end đã chạy.
- Checklist điều tra: (1) Cloudflare DNS của apex `manln.ap.vn`, record type/target/proxy status; (2) Workers & Pages → Domains & Routes xác nhận route `manln.ap.vn/*` gắn đúng Worker; (3) production Worker variables `DEPLOYMENT_PUBLIC_FRONTEND_HOST`/`DEPLOYMENT_PUBLIC_BACKEND_HOST`, các upstream origins và Durable Object mode; (4) Worker logs/Analytics theo Ray ID; (5) nếu DNS trỏ trực tiếp Vercel, kiểm tra domain trong dashboard Vercel và trạng thái certificate; (6) kiểm tra Cloudflare SSL/TLS mode cùng certificate, SNI và cổng 443 của origin thực tế. Chỉ thay cấu hình sau khi xác định đường request và origin đang được dùng.

## Cập nhật tiếp theo — 2026-12-12

### Domain `manln.ap.vn` và Vercel

- Domain đã được thêm vào project Vercel `online-store`, nhưng vẫn ở trạng thái `Verification Required`. Vercel diagnostic báo `DEPLOYMENT_NOT_FOUND`; kiểm tra HTTPS trực tiếp từ môi trường phát triển thất bại ở TLS handshake. Production alias `online-store-three-chi.vercel.app` trả HTTP 200.
- Cloudflare zone `manln.ap.vn` được delegate tới `raquel.ns.cloudflare.com` và `zod.ns.cloudflare.com`; zone cha `ap.vn` dùng nameserver `a.dns-servers.vn` đến `h.dns-servers.vn`. Nhân Hòa xác nhận họ và khách hàng không thể tạo record trong zone cha `ap.vn`.
- Vercel challenge của project yêu cầu TXT tại `_vercel.ap.vn`, trong khi DNS table chỉ ghi Name `_vercel`. TXT ở zone con `_vercel.manln.ap.vn` được truy vấn công khai xác nhận; `_vercel.ap.vn` trả NXDOMAIN. Vercel `Add Existing` cũng đưa challenge tại `_vercel.ap.vn`; chưa có phương án claim khác được xác nhận. Giá trị challenge đã thay đổi qua các lần thử; không dùng token cũ. Không thay DNS zone con để cố đáp ứng hostname ở zone cha.
- Danh sách PSL chính thức hiện tại có rule `ap.vn`; tuy vậy Vercel project record xác định `ap.vn` là `apexName`. Nguyên nhân khác biệt trong cách Vercel xử lý chưa được xác nhận. Đã tìm thấy thread Vercel Community về cùng lỗi `.ap.vn`; cần theo dõi phản hồi hoặc dùng `Move` nếu có quyền vào account/team Vercel đang giữ domain.
- Nhân Hòa xác nhận hồ sơ chủ thể có ảnh CCCD hết hạn/chưa xác thực; cập nhật trên cổng khách hàng Nhân Hòa để tránh rủi ro hạn chế domain. Đây là việc riêng, không giải quyết Vercel challenge.

### Backend Render

- Kiểm tra trực tiếp ngày `2026-12-12`: `GET https://online-store-dmj4.onrender.com/` trả HTTP 200. Lần `/readyz` đầu trả HTTP 503 với `databaseConnected:true`, `startupReady:false`, `storage.mode:local`, `storage.configured:true` và `assetStorage.configured:true`; lần kiểm tra sau trả HTTP 200 với `databaseConnected:true`, `startupReady:true`, storage và asset storage đều configured. Trạng thái 503 là tạm thời trong lần khởi động/warm-up; hiện backend Render sẵn sàng. Render logs cũ ngoài retention period.
- Lúc `2026-12-12 12:02:56 UTC`, `backend.manln.ap.vn` từng trả Cloudflare Error 1000 (`DNS points to prohibited IP`), Ray ID `a68c953dce1d0856`, khi CNAME còn proxied. Sau khi đặt CNAME `backend` → `online-store-dmj4.onrender.com` ở chế độ DNS-only, kiểm tra trực tiếp ngày `2026-12-13` cho `GET https://backend.manln.ap.vn/readyz` trả HTTP 200 với `status:ready`, `databaseConnected:true`, `startupReady:true`, storage và asset storage configured. Backend production hostname hiện sẵn sàng.
- Frontend build trên Vercel hiện cần `FRONTEND_URL` hoặc backend-origin override trước khi build. Chỉ đặt `FRONTEND_URL=https://manln.ap.vn` sau khi backend origin suy ra (`https://backend.manln.ap.vn`) đã hoạt động; nếu Render cấp origin khác thì dùng origin đó sau khi kiểm tra `/readyz`.
- Readiness trong `online-store-backend/src/app.js` yêu cầu `startupReady`, MongoDB kết nối, storage và asset storage được cấu hình. Trong Render, kiểm tra startup logs và biến môi trường/Atlas access; không ghi giá trị secret vào tài liệu.

## Cập nhật vận hành — 2026-11-28

- Production đang ở Worker mode `vercel-render`; Worker status gần nhất báo `activeJob: null`, `runnerOnline: false`. Cả bốn WinSW service local đang dừng có chủ đích.
- Worker production `online-store.noir012553.workers.dev` có hai route trong zone `manln.online`: `manln.online/*` và `backend.manln.online/*`; failure mode mặc định là fail closed.
- Vercel `https://online-store-three-chi.vercel.app/` trả HTTP 200. Render `https://online-store-dmj4.onrender.com/readyz` từng trả 503 khi Render Free đang ngủ (`startupReady:false`), sau đó trả 200 (`startupReady:true`). Worker preflight `vercel-render` gần nhất trả `passed:true`.
- Sau khi thêm hai Worker routes, `https://manln.online/` và `https://backend.manln.online/readyz` đều trả HTTP 200, có `CF-Ray`. Đây là xác nhận routing/readiness cơ bản, chưa thay thế smoke test auth, checkout, upload, payment callback, Socket.IO/WebSocket.
- WinSW XML Backend/Frontend đã đổi working directory sang `E:\dev-camp\24-9-27\online-store-backend` và `E:\dev-camp\24-9-27\online-store-frontend`; Tunnel env `LAPTOP_STORE_BACKEND_ROOT` cũng trỏ tới Backend trong `24-9-27`. ACL service accounts trên source, thư mục ghi cần thiết và Backend `.env` đã được áp dụng. XML/ACL backup: `C:\Users\noir0\AppData\Local\Temp\LaptopStore-switch-24-9-27-20261128-170924`.
- Process Node thủ công PID 19376 (Frontend) và PID 4924 (Backend) đã được dừng; kiểm tra sau đó không còn listener trên cổng 3000/5000. Local services vẫn dừng, nên hiện máy `24-9-27` chưa phục vụ traffic production.
- Worker route trước khi được gắn, public URLs trả 502 dù upstream Vercel/Render có thể khỏe. Sau khi gắn route, public URLs trả 200. `/api/admin/deployment/status` từng trả 502; chưa xác minh lại sau khi gắn route.
- Probe PowerShell dùng `System.Net.Http.HttpClient` thất bại vì type không khả dụng trong phiên PowerShell đó; các kết quả lỗi từ probe ấy không phải lỗi của upstream.

## Đã xác minh

- Cloudflare Tunnel `online-store` có hai route: `manln.online` → `http://127.0.0.1:3000` và `backend.manln.online` → `http://127.0.0.1:5000`.
- Kiểm tra PowerShell ban đầu tới `https://online-store.noir012553.workers.dev/__deployment/status` trả HTTP 200 với control token nhập ẩn; snapshot ban đầu là `mode: tunnel`, Runner offline, `activeJob: null`. Trạng thái mới nhất được ghi ở phần cập nhật vận hành đầu tài liệu.
- WinSW service IDs đã xác nhận: `LaptopStoreFrontend` và `LaptopStoreBackend`; `LaptopStoreTunnel` phải được giữ để rollback.
- Backend Node.js đọc cổng từ `PORT` và bind `0.0.0.0`.
- Snapshot cấu hình tại thời điểm ghi tài liệu dùng hostname `https://backend.manln.online`. Source hiện tại resolve frontend backend origin từ `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` → `BACKEND_URL` → suy từ `FRONTEND_URL` theo quy ước `https://backend.<hostname storefront>` → localhost development. Chỉ cần đặt `BACKEND_URL` trước build/deploy nếu backend dùng hostname khác quy ước.
- Backend khởi chạy worker/scheduler có ghi dữ liệu khi startup; không được chạy song song với Render trên cùng database production trong cutover.
- Backend candidate có `DEPLOYMENT_CANDIDATE_READ_ONLY=true`: yêu cầu `MONGO_READ_ONLY_URI`, từ chối HTTP method ghi và mọi đường dẫn webhook, không khởi chạy worker/scheduler ghi dữ liệu và từ chối Socket.IO. Policy middleware có test offline; chưa được kiểm thử với MongoDB quyền đọc thực tế và chưa hoàn tất rà soát side effect của mọi GET endpoint.

## Đã triển khai trong source

- `online-store-backend/scripts/deployment-windows.js`: điều khiển hai Windows Service theo allowlist, chờ trạng thái chuyển đổi và khôi phục thao tác một phần thất bại. Token DPAPI được đọc qua Windows PowerShell inline vì Node.js core không cung cấp DPAPI; không cần file PowerShell runtime.
- `online-store-backend/package.json`: npm scripts `deployment:stop-tunnel-apps` và `deployment:start-tunnel-apps` gọi trực tiếp module Node với cờ xác nhận tương ứng.
- `cloudflare/deployment-router/worker.js`: Worker fail-closed, Durable Object mode/job queue, hai mode allowlist, proxy hai hostname, health preflight, runner heartbeat gate, audit event độc lập, rollback bằng action `startTunnelApps` và tự xếp recovery job khi cutover lỗi. Hostname public có thể cấu hình qua Wrangler; mặc định giữ `manln.online` và `backend.manln.online`. Tunnel origin proxy/preflight hỗ trợ Cloudflare Access Service Token qua Worker Secrets `TUNNEL_ACCESS_CLIENT_ID` và `TUNNEL_ACCESS_CLIENT_SECRET`; thiếu một trong hai secret thì cấu hình fail closed, credential không được gửi tới Vercel/Render. Mode chỉ đổi sau khi runner action và health check thành công.
- `cloudflare/deployment-router/wrangler.toml`: khai báo Durable Object, initial mode `tunnel`, hostname public mặc định, runner identity và backend health path `/readyz`; cần provision origins/secrets/hostname thật. Khối `previews` dùng Durable Object namespace riêng cho mỗi Preview, hostname `.invalid` và runner identity riêng; không khai báo origins hoặc secrets production. Previews Base trên Cloudflare có thể cấp secrets cho Preview mới, vì vậy phải kiểm tra và không dùng lại secrets hoặc origins production ở đó. Nếu không có cấu hình bổ sung, Preview fail closed cho tới khi có hostname Preview thực tế, bốn origins staging an toàn và control/runner secrets riêng; Tunnel mode còn cần Access Service Token riêng. Không dùng runner hoặc origins production để kiểm thử Preview. Chưa xác minh deploy Preview thực tế trên Cloudflare.
- `cloudflare/deployment-router/worker.test.js`: test offline cho auth, heartbeat, preflight, job concurrency/lease, rollback/recovery, routing, hostname cấu hình được, Tunnel Access credential isolation và chuyển tiếp header WebSocket upgrade; bổ sung kiểm tra origin/health path của từng lane và từ chối lane không được hỗ trợ.
- Backend: `src/routes/deploymentRoutes.js`, controller/service và `DeploymentAudit` cho status, preflight, cutover, rollback, job/audit. Tất cả route yêu cầu `protect` + `superAdmin`; `GET/PUT /api/admin/deployment/config` tải/lưu backend Worker URL, Worker origins, runner identity/path và checklist trong `ProviderRuntimeConfiguration`; control/runner tokens được mã hóa, yêu cầu xác thực lại mật khẩu và ghi audit field names. API cấu hình thông thường không trả plaintext; endpoint riêng cho phép Super Admin xác thực mật khẩu để xem lại runner token và ghi audit. Form chỉ quản lý cấu hình tham chiếu; chưa tự cập nhật Cloudflare/WinSW. `DEPLOYMENT_SWITCH_ENABLED` vẫn mặc định tắt.
- Sửa lỗi đăng xuất nhầm khi Worker từ chối control token: backend chuyển upstream HTTP 401/403 thành HTTP 502 với mã `DEPLOYMENT_ROUTER_AUTH_FAILED`; giao diện deployment hiển thị hướng dẫn đối chiếu control token thay vì để frontend hiểu nhầm là phiên người dùng hết hạn. Thay đổi được push ở commit `a7c25d2`; cần deploy backend và frontend để runtime nhận bản sửa.
- `src/middleware/deploymentCandidateReadOnly.js` chặn webhook payment ở mọi method; analytics cache-clear dùng POST. `src/test/deployment-candidate-readonly.test.js` kiểm thử policy candidate offline.
- Frontend: `/admin/deployment` có form tải/sửa/lưu Worker origins, backend router URL/control token, runner identity/token file path và checklist; có nút tạo token runner ngẫu nhiên và xem lại token đã lưu sau xác thực mật khẩu. Token không tự đồng bộ ra hạ tầng. Nút cutover/rollback bị khóa nếu switch chưa bật, runner offline hoặc preflight chưa đạt.
- Store Settings: `/admin/settings` có trường domain website trong nhóm Thương hiệu; backend source chuẩn hóa về HTTPS origin và public settings cung cấp giá trị để product SSR dùng cho canonical/hreflang/OG. Sitemap và gợi ý URL quay lại/hủy PayPal cũng dùng domain này; fallback SEO/frontend phải được cấu hình riêng. Đây là cấu hình riêng, không sinh Tunnel origins hay tự đổi callback đã lưu.
- `online-store-backend/scripts/deployment-runner.js`: polling heartbeat/job và chỉ gọi hai thao tác Node allowlist trong `deployment-windows.js`; đã được copy vào `C:\ProgramData\LaptopStore\services\LaptopStoreDeploymentRunner` và đăng ký làm WinSW service trên host Windows.
- Runbook: `md/DEPLOYMENT_FLOW_SWITCHING_GUIDE.md`.

## Phạm vi cài đặt WinSW trên host Windows

- `24-9-27` có backend package `1.0.0`, frontend `0.1.0`, `node_modules`, lockfiles, backend `.env` và frontend production build. Thư mục không phải Git working tree nên không có commit hash để đối chiếu.
- WinSW XML đã chuyển Backend sang `E:\dev-camp\24-9-27\online-store-backend`, Frontend sang `E:\dev-camp\24-9-27\online-store-frontend`; Tunnel env `LAPTOP_STORE_BACKEND_ROOT` trỏ tới Backend mới. Services dùng Node từ `C:\Program Files\nodejs\node.exe`, dependencies từ `node_modules` trong từng project.
- Lần kiểm tra gần nhất xác nhận cả bốn service Backend, Frontend, Tunnel và Deployment Runner đều `Stopped`; cổng 3000/5000 không còn listener. Đây là trạng thái có chủ đích khi production ở Vercel + Render.
- `C:\ProgramData\LaptopStore` chứa WinSW executable/XML cho bốn service, helper Tunnel/Runner được copy, log và secret DPAPI (`secrets\tunnel\tunnel-token.dpapi`, `secrets\runner\runner-token.dpapi`). Không lưu plaintext token tại đây.
- Installer cấp ACL cho source Backend/Frontend và `.env` để service accounts truy cập, đồng thời tạo ACL backup trong thư mục temp đã in ở trên. Nó từ chối cài đè khi service hoặc `C:\ProgramData\LaptopStore` đã tồn tại; không dùng lại installer như quy trình update.
- Khi tải source mới đè đúng checkout, Backend/Frontend dùng source mới sau khi restart; các helper đã copy vào ProgramData không tự được cập nhật. Khi đổi checkout hoặc cập nhật helper, cần quy trình cập nhật service/path/ACL riêng. WinSW executable và Node/cloudflared nằm ngoài source; bản WinSW hiện ở `C:\Users\noir0\Downloads\WinSW-x64-v2.12.0.exe`.
- Thao tác PowerShell sửa installer đã tạo backup source tại `online-store-backend/scripts/install-winsw-services.js.20261128-124304.bak`; đây là file backup riêng, không phải thành phần do WinSW installer cài.
- Job `0a2053c0-3085-4081-bbc4-fa90852382b0` từng được tạo; Worker status mới nhất sau đó trả `activeJob: null`.

## Xác minh cài đặt trên host

- Các lần cài trước thất bại và rollback sạch: lỗi ACL 1332 xảy ra khi cấp quyền Tunnel account trước khi account được đăng ký; lỗi `sc.exe config` 1057 ban đầu chưa đủ diagnostics để kết luận nguyên nhân. Installer đã được chỉnh để cấp ACL sau khi service được cài và cấu hình virtual account không truyền password rỗng.
- Bốn service được đăng ký từ lần cài trên `copy 176`, startup `Manual`; account là `NT SERVICE\<service-id>` và SID type `UNRESTRICTED`.
- XML WinSW Backend/Frontend và Tunnel backend root đã cập nhật sang `24-9-27`; các service hiện dừng có chủ đích.
- Hai process Node thủ công PID 19376 (Frontend) và PID 4924 (Backend) đã dừng; PowerShell kiểm tra sau đó xác nhận cổng 3000/5000 không còn listener.
- Khi cài, installer đã in ACL backup directory `C:\Users\noir0\AppData\Local\Temp\LaptopStoreAcl-9cce4ef9fbb1418fa91cb7a5f1670e6c`; giữ lại để có thể khôi phục ACL source nếu cần. Không có plaintext token được ghi trong output.

## Còn cần xác minh

- Tunnel origins riêng `tunnel-frontend.manln.online` → `http://127.0.0.1:3000` và `tunnel-backend.manln.online` → `http://127.0.0.1:5000` đã được provision; Worker Access Client ID/Secret cấu hình riêng trong Worker Secrets. Local Tunnel service hiện dừng có chủ đích.
- `/api/admin/deployment/status` và preflight UI từng trả 502 trước khi gắn Worker routes. Public routes hiện trả 200, nhưng admin API chưa được kiểm tra lại sau thay đổi; cần xác minh trong phiên Super Admin.
- Cấp `MONGO_READ_ONLY_URI` với quyền đọc cho candidate; xác minh `DEPLOYMENT_CANDIDATE_READ_ONLY` trên Render và hoàn tất audit side effect cho các GET endpoint/background tasks.
- Worker giữ header `Upgrade`/`Connection: Upgrade` khi proxy handshake WebSocket; test offline xác nhận header được chuyển tiếp nhưng chưa chứng minh kết nối WebSocket hoạt động trên Cloudflare runtime. Cần kiểm thử Socket.IO/WebSocket thực tế trên staging trước cutover.
- Kiểm thử trên Windows và integration trên staging: Host/TLS/cookie/websocket/upload/callback, stop/start partial failure, recovery và job theo dõi khi backend Tunnel đã dừng.
- URL Vercel/Render thực tế đã xác nhận và Worker preflight đạt; chưa có smoke test đầy đủ cho các luồng ứng dụng ngoài health check.
- Chưa xác minh end-to-end trường domain website bằng phiên Super Admin: preview hiện trả `GET /api/settings/admin` → `400 INVALID_SETTINGS_FIELDS`. Mã backend trong source hiện tại không validate GET request này; cần xác minh preview đang proxy tới backend nào và triển khai/đồng bộ backend tương ứng. Frontend chỉ bỏ toast `api_error` chung và hiển thị trạng thái backend không tương thích; việc đó không sửa lỗi API runtime.
- Chưa xác nhận lưu `https://manln.online`, giá trị trả về từ `/api/settings/public`, hay canonical/hreflang/OG thực tế. Preview hiện chuyển về `/login`, nên chưa kiểm tra được form với quyền Super Admin hoặc xác nhận trực quan lỗi 401 sau deploy bản sửa.
- Kiểm tra PowerShell trực tiếp qua `https://backend.manln.online/api` bằng Super Admin thành công: `GET /settings/providers` tìm thấy hồ sơ Vercel, capability trả về `not-implemented`, nhưng response catalog không có `configurationVersion`.
- `GET /settings/provider-configs/:id` trả `version: 0`, `configuredSecrets` rỗng và `storeAvailable: true`. Hai key `VERCEL_API_BASE_URL` và `VERCEL_DEPLOY_ENVIRONMENT` xuất hiện trong `values` là mặc định từ schema khi chưa có bản ghi; không chứng minh credentials đã được lưu. Kết luận: hiện chưa có cấu hình Vercel được persist trong `ProviderConfiguration`.
- `storeAvailable: true` chỉ cho biết backend có encryption key để lưu cấu hình, không phải dấu hiệu đã lưu cấu hình. Mode control plane `Vercel + Render` cũng là trạng thái deployment riêng, không thay đổi capability adapter trong catalog.
- Cần kiểm tra phiên bản backend production: việc list response thiếu `configurationVersion` không khớp với source hiện tại; sau khi cập nhật backend, kiểm tra lại list endpoint để UI có thể hiển thị rõ trạng thái cấu hình.

## Giới hạn còn lại sau khi chuyển public routes

- Vercel/Render origins đã xác minh; Worker preflight `vercel-render` đạt và public hostnames trả 200. Chưa kiểm tra các luồng sản phẩm ngoài health endpoints.
- Worker production routes đã được gắn; Tunnel Access Service Token nằm trong Worker Secrets. Form admin chỉ lưu cấu hình tham chiếu, không tự cập nhật Cloudflare hoặc WinSW.
- `/api/admin/deployment/status` từng trả 502 trước khi gắn Worker routes; chưa có kết quả kiểm tra lại sau khi public hostnames trả 200. Preview Store Settings từng trả `400 INVALID_SETTINGS_FIELDS`; cần xác minh riêng nếu cấu hình domain website còn trong phạm vi.
- Runner service hiện `Stopped`; Worker status gần nhất báo `runnerOnline:false` và `activeJob:null`. Job orchestration end-to-end qua Runner chưa được kiểm thử trong lần chuyển public route này.
- Chưa xác minh Mongo read-only user, candidate gate hoặc thứ tự chuyển credential production mà không chạy hai backend ghi cùng lúc.
- Các lỗi 502 public xuất hiện trước khi thêm Worker routes; sau khi thêm routes, hai public health URL trả 200. Chưa chạy lại test Runner end-to-end trên Windows hoặc smoke test staging.

## An toàn vận hành

- Không tạo database staging theo yêu cầu vận hành. Candidate read-only chỉ được dùng cùng database production khi có credential Mongo chỉ đọc đã xác minh; không dùng `MONGO_URI` ghi trên Preview.
- Không khởi động đồng thời Tunnel và Render có quyền ghi vào cùng database. Chưa xác định được quy trình chuyển từ read-only candidate sang write-enabled production backend; cần runbook vận hành và xác nhận trước cutover.
- Snapshot gần nhất đã ghi nhận: production mode `vercel-render`, `activeJob:null`, Runner offline; cần kiểm tra lại trước thao tác vận hành mới. Super Admin sẽ kiểm thử chuyển đổi sau; chưa xác minh vận hành end-to-end.
- Giữ service local ở trạng thái dừng khi production vẫn chạy trên Vercel + Render. Process thủ công đã dừng, ports 3000/5000 trống.
