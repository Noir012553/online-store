# Kiểm kê luồng domain động và chuyển domain

## Mục đích và phạm vi

Tài liệu này tổng hợp các nguồn domain/URL động trong frontend và backend, các đầu vào/đầu ra phụ thuộc chúng, hành vi cập nhật khi đổi domain và thông tin cần chuẩn bị trước khi cutover. Đây là kiểm kê theo code hiện tại, không có nghĩa tất cả URL nên được gộp vào một biến hoặc tự động thay cùng lúc.

Domain cửa hàng, origin backend/API, origin của nền tảng triển khai và callback của nhà cung cấp là các khái niệm khác nhau. Callback OAuth/thanh toán, URL CDN, SMTP, GHN và control plane cần giữ cấu hình riêng khi hợp đồng của dịch vụ yêu cầu.

## Tóm tắt nhanh

- `branding.siteUrl` trong Store Settings là giá trị runtime của domain storefront, được lưu trong MongoDB.
- `NEXT_PUBLIC_SITE_URL` là storefront origin cho SEO/fallback; `FRONTEND_URL` là storefront origin dùng để suy API host theo quy ước `https://backend.<hostname>`. `BACKEND_URL` chỉ là override khi API host khác quy ước; Builder có thể ghi đè cao nhất bằng `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN`.
- Frontend resolve một origin theo thứ tự `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` → `BACKEND_URL` → suy từ `FRONTEND_URL` → localhost khi development, rồi dùng cùng giá trị cho rewrite, SSR và Socket.IO. Giá trị được đưa vào bundle dưới tên `APP_BACKEND_ORIGIN`; đây là URL công khai, không được chứa credential/path.
- Backend ưu tiên `BACKEND_URL`, sau đó suy backend host từ storefront runtime hoặc `FRONTEND_URL`, rồi localhost cho storefront local khi development.
- Lưu `siteUrl` không tự đổi DNS, TLS, custom domain hosting, Cloudflare Tunnel/Worker, env build-time, OAuth/payment callback, URL đã lưu trong provider, hay CDN.
- Tại thời điểm audit ban đầu, `manln.ap.vn` được ghi là storefront production và `manln.io.vn` là staging. Cập nhật quyết định ngày 2026-12-13: storefront production mục tiêu là `https://www.manln.io.vn`, còn backend production hiện tại vẫn là `https://backend.manln.ap.vn`; cấu hình frontend production cần đặt `BACKEND_URL` tường minh vì khác quy ước `backend.<hostname storefront>`. Xem `DOMAIN_CHANGE_OPERATIONS_GUIDE.md` để biết cấu hình mục tiêu và lưu ý OAuth/cookie.
- Backend cập nhật cache ngay ở instance xử lý thao tác lưu; instance khác có thể giữ cache tối đa 10 giây. Trang admin Deployment chỉ đọc domain khi mount, nên để thấy gợi ý mới cần tải lại/mở lại trang.

## 1. Nguồn đầu vào domain và URL

| Nguồn | Phạm vi / ý nghĩa | Validation và hành vi |
| --- | --- | --- |
| Admin Domain Management: `branding.siteUrl` | Domain chính của storefront; lưu runtime trong DB ở bước riêng sau cấu hình deployment. | `online-store-frontend/src/pages/admin/domain.tsx`; backend chuẩn hóa thành HTTPS origin, cho phép nhập có/không `https://`: `online-store-backend/src/controllers/storeSettingsController.js:62–76, 85–110`. |
| `NEXT_PUBLIC_SITE_URL` | Storefront origin cho SEO/fallback, không phải backend/API origin. | Được đọc ở `online-store-frontend/src/lib/seo.ts:4–17`; đổi giá trị cần rebuild khi dùng làm SEO fallback. |
| `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` | Override backend origin cho Builder, có ưu tiên cao hơn `BACKEND_URL`. | Được resolve trong `online-store-frontend/next.config.ts`; origin công khai được dùng chung cho rewrite, SSR và Socket.IO. |
| `BACKEND_URL` | HTTPS origin backend/API tùy chọn, không phụ thuộc `branding.siteUrl`. | Next config và backend runtime dùng làm override trước khi suy `https://backend.<hostname storefront>`; frontend restart/rebuild/redeploy nếu đổi giá trị. |
| `FRONTEND_URL` | Fallback storefront phía backend khi `branding.siteUrl` trống/không hợp lệ; nguồn suy API host cho frontend lúc build. | `online-store-backend/src/services/storefrontOriginService.js:58–62, 86–99` và `online-store-frontend/next.config.ts`; một số consumer như sitemap cũng đọc trực tiếp. |
| Hostname hiện tại trong browser | Không được dùng để tự suy backend/API origin. | Frontend suy backend từ `FRONTEND_URL` lúc build; `BACKEND_URL` chỉ là override nếu API dùng hostname khác. Không dùng hostname preview làm endpoint production. |
| URL lưu trong cấu hình provider/admin | Callback, API URL, worker origin, router URL hoặc URL dịch vụ ngoài. | Có thể được lưu riêng trong DB/provider config và không tự đổi theo `branding.siteUrl`; ví dụ `src/services/deploymentRouterConfigService.js:27–58, 89–128` và các runtime config của payment/shipping. |
| URL do dịch vụ ngoài trả về | Ví dụ OAuth authorization URL, PayPal/VNPay redirect hoặc ảnh profile của OAuth provider. | Frontend/backend tiêu thụ URL response; không phải domain storefront và cần validation theo provider/contract riêng. |

## 2. Frontend: domain được dùng ở đâu

### 2.1. API, SSR và routing

- Browser REST thường gọi cùng origin `/api`; Next rewrite chuyển `/api/:path*` tới backend. Rewrite sitemap cũng dùng backend origin: `online-store-frontend/next.config.ts:53–85`.
- SSR/ISR dùng `BACKEND_URL` từ `src/config.ts`, ví dụ homepage banners tại `src/pages/index.tsx:15–30` và dữ liệu sản phẩm/settings tại `src/pages/product/[id].tsx:88–159`.
- Socket.IO dùng backend origin trực tiếp, không đi qua rewrite REST: `online-store-frontend/src/lib/socket.ts:15–45`.
- Upload R2 gọi `/api/assets/upload`; frontend nhận `asset.publicUrl` từ backend: `src/hooks/useR2Upload.tsx:37–71`, `src/lib/api.ts:58–103`.

### 2.2. SEO, branding và link

- `src/lib/seo.ts:4–20` chuẩn hóa `NEXT_PUBLIC_SITE_URL` thành HTTPS origin; dùng làm fallback cho canonical metadata.
- Trang sản phẩm dựng canonical, hreflang, Open Graph và structured data từ `siteUrl` nhận qua SSR: `src/pages/product/[id].tsx:663–713`.
- `_app.tsx:305–328` tải `/api/settings/public` sau khi trang mount để cập nhật OG image; title/description và favicon ban đầu vẫn có phần hardcode.
- Header tải public settings sau khi mount để cập nhật store name, logo và favicon: `src/components/Header.tsx:35–54, 73–80`.
- Banner và sản phẩm có thể chứa target URL do admin nhập, sau đó render thành link: `src/pages/admin/bannersAdmin/new/edit.tsx:202–226, 471–479`, `src/components/BannerSlot.tsx:80–82, 127–135`, `src/components/admin/products/ProductForm.tsx:673–683`, `src/components/product/ProductInformationTabs.tsx:132–141`.
- `src/pages/site-map.tsx:14–40` là danh sách route tương đối; `/sitemap.xml` lại được rewrite sang sitemap backend.

### 2.3. Admin hướng dẫn và cấu hình deployment

- Help text của domain trong bước Quản lý đổi tên miền là bản dịch tĩnh, giải thích domain dùng cho SEO/link/CORS/Socket.IO chứ không phải Tunnel origin: `online-store-backend/src/locales/vi/admin-store-settings.json` (khóa `site_domain_help`) và `online-store-frontend/src/pages/admin/domain.tsx`.
- Trang Admin Deployment tải `branding.siteUrl` một lần khi mount: `online-store-frontend/src/pages/admin/deployment.tsx`.
- Trang tạo gợi ý `https://tunnel-frontend.<store-domain>` và `https://tunnel-backend.<store-domain>` từ domain đó: `deployment.tsx` (các helper `getTunnelDomain`, `getTunnelOriginHost` và `originSuggestions`). Với storefront production `https://manln.ap.vn`, gợi ý tương ứng là `https://tunnel-frontend.manln.ap.vn` và `https://tunnel-backend.manln.ap.vn`; staging dùng domain đang được cấu hình trong môi trường staging.
- Gợi ý chỉ có hiệu lực trong UI sau khi `branding.siteUrl` đã được lưu và trang Deployment được tải lại. Các origin Tunnel/Vercel/Render và router URL trong trang là cấu hình upstream tham chiếu; lưu trang này không tự sửa DNS, Worker routes/bindings, Tunnel ingress hay dashboard hosting. Cần provision riêng trước khi lưu/chạy preflight.
- OAuth login redirect dùng `/api/users/auth/google` qua same-origin proxy; return path và callback phụ thuộc luồng auth riêng: `online-store-frontend/src/pages/login.tsx:287–295`.
- Payment redirect là URL từ backend/provider; PayPal có host validation ở frontend, VNPay redirect được điều hướng trực tiếp: `online-store-frontend/src/components/checkout/Step3Payment.tsx:229–260, 294–337`.

## 3. Backend: domain được dùng ở đâu

### 3.1. Runtime storefront origin, backend origin, CORS và cookie

- `storefrontOriginService.js:12–23, 25–56` chuẩn hóa origin và cache giá trị từ DB; TTL là 10 giây.
- `getStorefrontOrigin()` chọn DB `branding.siteUrl`, rồi `FRONTEND_URL`, sau cùng localhost ngoài production: `storefrontOriginService.js:58–62`.
- `getBackendOrigin()` ưu tiên `BACKEND_URL`, sau đó mới suy `https://backend.<store-host>` và localhost cho storefront local: `storefrontOriginService.js:73–83`.
- CORS và Socket.IO allowlist dựa trên storefront origin, biến thể `www`/apex và localhost ngoài production: `storefrontOriginService.js:86–99`, `online-store-backend/src/app.js:117–147, 603–620`.
- Refresh-token cookie đặt `Domain` theo hostname storefront, bỏ `www` trong production: `online-store-backend/src/controllers/userController.js:59–70`. Domain mới có thể khiến cookie cũ không còn được gửi; người dùng cần đăng nhập lại.

### 3.2. URL được backend tạo hoặc trả về

- Verification/password-reset links và redirect sau Google OAuth lấy storefront origin runtime: `online-store-backend/src/controllers/userController.js` (các handler đăng ký, xác minh, reset mật khẩu và OAuth); email gửi link tại `src/services/emailService.js:104–145, 168–194`.
- Unsubscribe dùng cả backend origin và storefront origin: `src/services/emailService.js:297–316`, `src/controllers/newsletterController.js:111–122`.
- Sitemap dùng `branding.siteUrl` hoặc `FRONTEND_URL` để tạo product URLs, hreflang và x-default: `src/controllers/productController.js:755–808`.
- Provider config đề xuất PayPal return/cancel URL từ storefront và ưu tiên `BACKEND_URL` cho webhook URL, sau đó mới suy backend host: `src/controllers/providerConfigurationController.js:118–145`.
- Google OAuth callback dùng `GOOGLE_CALLBACK_URL_PROD`/`GOOGLE_CALLBACK_URL_DEV`: `src/controllers/userController.js:878–920`; domain callback phải khớp OAuth Console.
- VNPay return/callback và endpoint được lấy từ runtime provider config/env: `src/services/vnpayRuntimeConfigService.js:26–66`, `src/adapters/payment/VnpayAdapter.js:76–83, 191–204`. PayPal return/cancel/webhook lấy từ provider config: `src/services/paypalRuntimeConfigService.js:21–33`, `src/adapters/payment/PayPalAdapter.js:42–50, 89–126`.
- Public media URL được tạo từ R2 public base URL và storage key: `src/services/r2AssetService.js:151–196, 284–332, 477–526`; branding/logo có thể trả URL tuyệt đối hoặc asset path: `src/controllers/storeSettingsController.js:52–60, 141–148`.
- Các URL dịch vụ ngoài gồm GHN API URL, deployment router/worker origins, repository/authorization links; một số được admin lưu riêng. Ví dụ GHN: `src/controllers/shippingProviderController.js:102–152`, deployment router: `src/services/deploymentRouterConfigService.js:10–25, 89–128`.

## 4. Hành vi khi thay domain và độ trễ

### Lưu `branding.siteUrl`

1. Bước Quản lý đổi tên miền gửi update qua API; backend validate và ghi DB/version/audit.
2. Nếu `branding.siteUrl` thay đổi, controller gọi `setStorefrontOrigin()` ngay sau update: `online-store-backend/src/controllers/storeSettingsController.js:155–203`.
3. Instance nhận request dùng giá trị mới trong memory ngay. Instance khác tự refresh theo cache TTL khoảng 10 giây. Thời gian này không đổi DNS hay hạ tầng.
4. Trang Quản lý đổi tên miền cập nhật state từ response ngay sau khi lưu: `online-store-frontend/src/pages/admin/domain.tsx`.
5. Trang Deployment không tự subscribe sự kiện thay đổi domain; nó lấy domain khi mount. Nếu đang mở trong tab khi domain vừa đổi, tải lại/mở lại trang để thấy domain và gợi ý mới: `online-store-frontend/src/pages/admin/deployment.tsx:433–439`.
6. Header và metadata lấy public settings sau khi ứng dụng mount. Tab đang mở không có cơ chế broadcast/real-time cho mọi branding; tải lại trang để xác nhận nội dung mới: `src/components/Header.tsx:37–54`, `src/pages/_app.tsx:305–314`.

### Thay biến môi trường hoặc domain ở nhà cung cấp

- `NEXT_PUBLIC_*` ảnh hưởng build frontend và không tự được thay bởi thao tác lưu trong Admin; cập nhật env cần rebuild/redeploy theo môi trường.
- Thay domain trong Admin không tự thêm custom domain, DNS record, chứng chỉ TLS, Tunnel ingress/Worker route, hosting domain, OAuth redirect URI, payment webhook, SPF/DKIM/DMARC hay public CDN hostname.
- Đổi `branding.siteUrl` trong Admin cập nhật các consumer runtime đã nối với DB setting, nhưng không đổi API origin đã đóng gói trong frontend. Đổi `FRONTEND_URL` làm thay đổi backend hostname suy ra và cần rebuild/redeploy frontend; đổi `BACKEND_URL` hoặc Builder override cũng cần rebuild/redeploy.

## 5. Điểm còn cần lưu ý sau chuẩn hóa

1. **Frontend backend origin đã thống nhất:** Next config resolve `APP_BACKEND_ORIGIN` một lần lúc build; rewrite, SSR và Socket.IO dùng cùng origin. Frontend suy backend host từ `FRONTEND_URL`; `BACKEND_URL` ghi đè khi API dùng host khác, Builder override được ưu tiên cao nhất.
2. **Backend ưu tiên origin deploy:** backend dùng `BACKEND_URL` trước backend host suy từ storefront. Nếu override `BACKEND_URL` trỏ sai hoặc chưa provision, request/link backend có thể lỗi dù `branding.siteUrl` đúng.
3. **Storefront URL vẫn có fallback theo vai trò:** Admin DB là nguồn storefront runtime; `FRONTEND_URL` là fallback backend và đầu vào suy API host cho frontend build; `NEXT_PUBLIC_SITE_URL` là frontend SEO fallback. Một số consumer như sitemap vẫn đọc trực tiếp DB/env.
4. **Help text Admin không đồng nghĩa cấu hình đã đổi:** text hướng dẫn chủ yếu tĩnh; chỉ domain được nội suy vào gợi ý Deployment thay đổi theo `branding.siteUrl` khi trang lấy lại dữ liệu.
5. **`/admin/deployment` là upstream config chứ không phải DNS manager:** các giá trị Tunnel/Vercel/Render/Worker không tự provision domain hoặc chuyển traffic nếu nhà cung cấp/Worker chưa được cập nhật riêng.
6. **Callback/provider URLs là nguồn riêng:** callback đã lưu không tự cập nhật khi đổi site domain. Cần xác nhận URL ở cả ứng dụng và dashboard đối tác.
7. **Quy tắc validation không đồng nhất:** domain storefront trong admin chỉ nhận HTTPS origin; sitemap backend có nhánh chấp nhận HTTP/HTTPS; provider URL có validation khác nhau tùy loại.
8. **Callback/provider URLs vẫn độc lập:** domain storefront hoặc `BACKEND_URL` không tự cập nhật URL đã lưu trong provider hay callback tại dashboard đối tác. Chỉ đổi callback sau khi endpoint mới đã provision và được xác minh.

## 6. Thông tin Admin cần thu thập trước khi chuyển domain

Không nên bắt đầu cutover chỉ với một chuỗi `siteUrl`. Cần có và xác minh tối thiểu:

1. **Domain storefront mới:** hostname chính thức, có dùng `www` hay apex, domain cũ còn được kiểm soát để redirect/rollback không.
2. **Origin backend/API thực tế:** hostname public đã được cấu hình và kiểm tra health; không suy đoán `backend.<domain>` nếu hosting/DNS chưa tạo hostname đó.
3. **Nền tảng và đường mạng:** hosting frontend/backend, custom-domain verification, Cloudflare zone, DNS records, Tunnel ingress, Worker routes/upstreams và Access policy nếu có.
4. **HTTPS:** trạng thái TLS/chứng chỉ cho frontend, backend/API, CDN và callback.
5. **Môi trường build/deploy:** giá trị cần thiết cho `NEXT_PUBLIC_SITE_URL`, Builder override nếu dùng, backend env và kế hoạch restart/rebuild.
6. **Đăng nhập:** Google OAuth authorized callback URI, cookie domain và kế hoạch yêu cầu người dùng đăng nhập lại.
7. **Thanh toán/vận chuyển/email:** return/cancel/webhook/IPN URL theo provider đang bật; link email/unsubscribe; DNS SPF/DKIM/DMARC nếu đổi domain email; GHN/API URL chỉ đổi nếu endpoint dịch vụ đổi.
8. **Ảnh và SEO:** R2/CDN public hostname, Next Image host allowlist, canonical/hreflang/sitemap/Search Console.
9. **Vận hành:** cửa sổ chuyển đổi, người có quyền từng dashboard, health-check trước/sau và rollback origin/domain cũ.

Các giá trị bí mật/API token không ghi vào tài liệu này; lấy từ secret manager/hosting dashboard khi triển khai và không đưa vào frontend.

## 7. Checklist cutover đề xuất

### Trước khi chuyển

- [ ] Chốt bảng ánh xạ: storefront hostname → backend/API hostname → CDN/media hostname → callback hostname.
- [ ] Kiểm tra quyền quản lý DNS và dashboard hosting/provider; lấy URL thật từ dashboard, không đoán.
- [ ] Provision DNS, HTTPS, custom domain, Tunnel/Worker/upstream trước khi đổi canonical/domain runtime.
- [ ] Xác minh trực tiếp frontend health và các API cần thiết qua backend hostname mới.
- [ ] Đồng bộ `NEXT_PUBLIC_SITE_URL`, Builder backend override nếu cần, `BACKEND_URL`/`FRONTEND_URL` theo vai trò đã chốt; rebuild/redeploy frontend nếu env build thay đổi.
- [ ] Cập nhật callback/webhook tại ứng dụng và dashboard đối tác; kiểm tra môi trường sandbox/production.
- [ ] Kiểm tra R2/CDN host, image optimizer allowlist, CORS/Socket.IO và email links.
- [ ] Chụp lại cấu hình hiện tại để rollback; chỉ giữ secrets trong secret store.

### Chuyển và xác minh

- [ ] Cập nhật `branding.siteUrl` qua bước Admin Quản lý đổi tên miền.
- [ ] Tải lại trang Deployment để kiểm tra domain gợi ý; xác minh DNS/Tunnel/Worker riêng, không coi gợi ý là đã provision.
- [ ] Kiểm tra homepage, product SSR, API translation/currency, sitemap, canonical/hreflang và ảnh.
- [ ] Kiểm tra login, refresh cookie, Google OAuth, Socket.IO, email xác minh/reset/unsubscribe và callback payment trong quy trình an toàn của provider.
- [ ] Theo dõi log backend/frontend và xác nhận request không còn đi về origin cũ.
- [ ] Yêu cầu người dùng đăng nhập lại nếu domain cookie thay đổi.
- [ ] Chỉ đóng cutover khi đã xác nhận rollback có thể thực hiện và domain cũ được giữ/xử lý theo kế hoạch.

## 8. Kết quả rà soát local do người vận hành cung cấp

Kết quả PowerShell được chạy trên thư mục cha chứa `cloudflare`, `md`, `online-store-backend` và `online-store-frontend`. Quét tìm hostname khớp `manln.online` trong các file văn bản được chọn, tối đa 5 MB, loại trừ `.git`, dependency và thư mục build. Đây là snapshot local, không xác nhận giá trị đang được deploy.

### Biến môi trường local còn dùng domain cũ

| File | Biến | Hostname tìm thấy | Phân loại / việc cần xác minh |
| --- | --- | --- | --- |
| `online-store-backend/.env` | `FRONTEND_URL` | `manln.online` | Storefront origin local; cập nhật theo môi trường sau khi chốt cutover. |
| `online-store-backend/.env` | `BACKEND_URL` | `backend.manln.online` | Override backend local; giữ nếu đang dùng host cũ để phát triển, đổi khi host backend mới đã hoạt động. |
| `online-store-backend/.env` | `GOOGLE_CALLBACK_URL_PROD` | `backend.manln.online` | Phải khớp callback URL chính xác trong Google OAuth Console; kiểm tra cả path và cấu hình production. |
| `online-store-backend/.env` | `VNPAY_RETURN_URL` | `manln.online` | URL quay về storefront; đối chiếu cấu hình VNPay/runtime và URL đầy đủ. |
| `online-store-backend/.env` | `VNPAY_CALLBACK_URL` | `backend.manln.online` | Callback/IPN backend; đối chiếu URL đầy đủ với cấu hình VNPay. |
| `online-store-backend/.env` | `R2_PUBLIC_BASE_URL` | `cdn.manln.online` | CDN/public media hostname; chỉ đổi nếu public domain R2/CDN mới đã được cấu hình. |
| `online-store-backend/.env` | `CLOUDFLARE_TUNNEL_HOSTNAME` | `tunnel-frontend.manln.online` | Tunnel hostname local; xác nhận Tunnel và DNS record đang dùng trước khi sửa. |
| `online-store-backend/.env` | `GITHUB_OAUTH_CALLBACK_URL` | `manln.online` | Đối chiếu callback URL đầy đủ với GitHub OAuth App; kiểm tra path và môi trường. |
| `online-store-frontend/.env.local` | `NEXT_PUBLIC_SITE_URL` | `manln.online` | SEO/storefront fallback của frontend local; cập nhật rồi rebuild/restart frontend nếu cần. |
| `online-store-frontend/.env.local` | `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` | `backend.manln.online` | Override backend origin frontend local; để trống nếu muốn suy host theo `FRONTEND_URL`, hoặc thay bằng origin mới đã xác minh. |

Không ghi giá trị đầy đủ của `.env` vào tài liệu này vì các dòng khác trong file có thể chứa secrets. Các biến trên là cấu hình local; không thể suy ra chúng trùng với production/hosting environment.

### Các file khác còn match

- `cloudflare/deployment-router/wrangler.toml`: chứa storefront và backend host cũ; xác minh Worker/route/deployment hiện tại trước khi đổi.
- `online-store-backend/.cloudflared/config.windows.yml` và `online-store-backend/.cloudflared/config.yaml`: đã thêm alias Tunnel `tunnel-frontend.manln.ap.vn`/`tunnel-backend.manln.ap.vn` phù hợp service local; giữ các ingress hostname cũ để rollback. Đây chỉ là cấu hình trong repo; xác minh Tunnel đang dùng local file hay remote-managed/token config.
- `online-store-backend/scripts/test-export-dynamic.test.js`: đã bỏ production host mặc định cũ; production test phải nhận cả hai URL tường minh qua CLI hoặc `EXPORT_FRONTEND_BASE_URL`/`EXPORT_BACKEND_BASE_URL`.
- `cloudflare/deployment-router/wrangler.toml`: production host không hard-code ở đây; Worker production public hosts được cấu hình trong Cloudflare environment variables.
- Các file `md/` có nhiều tham chiếu domain cũ; có thể là hướng dẫn, lịch sử hoặc ví dụ. Không thay hàng loạt nếu chưa phân biệt tài liệu vận hành hiện hành với ghi chú lịch sử.

### Giới hạn và việc chưa xác minh

- Không thể kết luận đã tìm thấy tất cả mọi nơi: lệnh chỉ quét các phần mở rộng văn bản đã liệt kê, bỏ qua một số thư mục và file lớn hơn 5 MB; các file nhị phân, extension chưa được liệt kê, secret store, database và cấu hình deploy từ xa có thể chưa được rà.
- Lần quét environment scopes `Process`, `User`, `Machine` không in ra biến nào chứa `manln.online`; các giá trị được tìm thấy nằm trong file `.env`/`.env.local`.
- Chưa kiểm tra Cloudflare dashboard/Worker routes/Tunnel thực tế, Google/GitHub OAuth Console, VNPay, PayPal, hosting variables, provider config trong database, DNS/TLS hay CDN đang phục vụ.
- PowerShell production check ngày 2026-11-28: `Resolve-DnsName manln.ap.vn` chỉ trả SOA (chưa có A/AAAA/CNAME trong kết quả); `backend.manln.ap.vn` trả `DNS name does not exist`; HTTPS `/readyz` lỗi không resolve được hostname. Chưa thể chuyển callbacks/API traffic sang host mới.
- Tunnel aliases mới trong source chưa tạo DNS, Published Application, Worker route, custom domain hoặc TLS. Provision và xác minh các lớp đó trước khi đổi callback/Worker public host.
- Vì vậy, kết quả hiện tại là danh sách hostname cũ đã thấy trong repo local cùng các thay đổi source mới, không phải xác nhận toàn bộ production/đối tác đã được kiểm kê hoặc cập nhật.

## 9. Trạng thái chuẩn hóa

- Đã thống nhất frontend rewrite, SSR và Socket.IO qua `APP_BACKEND_ORIGIN`, được resolve lúc build từ `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` → `BACKEND_URL` → hostname `backend.<FRONTEND_URL>` → localhost development. Backend origin phải là origin HTTPS công khai, không chứa credentials hoặc path.
- Đã đặt `BACKEND_URL` làm ưu tiên backend runtime và gợi ý PayPal webhook trước host suy từ storefront.
- Đã cập nhật `.env.example`, help text tiếng Việt/Anh cho Store Settings/Deployment và `DOMAIN_CHANGE_OPERATIONS_GUIDE.md`; UI admin có bước Quản lý đổi tên miền riêng sau bước Chuyển luồng deploy.
- OAuth/payment callback, email-provider, CDN, GHN và deployment control-plane URLs vẫn là cấu hình riêng theo nhà cung cấp; không tự chuyển theo storefront domain.
- Cần chạy regression tests và xác minh `BACKEND_URL` thực tế ở từng môi trường. Với backend khác origin storefront, phải xác minh DNS/TLS, CORS credentials, cookie, Socket.IO và callback trước cutover.
