# Kiểm kê luồng domain động và chuyển domain

## Mục đích và phạm vi

Tài liệu này tổng hợp các nguồn domain/URL động trong frontend và backend, các đầu vào/đầu ra phụ thuộc chúng, hành vi cập nhật khi đổi domain và thông tin cần chuẩn bị trước khi cutover. Đây là kiểm kê theo code hiện tại, không có nghĩa tất cả URL nên được gộp vào một biến hoặc tự động thay cùng lúc.

Domain cửa hàng, origin backend/API, origin của nền tảng triển khai và callback của nhà cung cấp là các khái niệm khác nhau. Callback OAuth/thanh toán, URL CDN, SMTP, GHN và control plane cần giữ cấu hình riêng khi hợp đồng của dịch vụ yêu cầu.

## Tóm tắt nhanh

- `branding.siteUrl` trong Store Settings là giá trị runtime của domain storefront, được lưu trong MongoDB.
- Frontend còn có `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` và các suy luận từ hostname hiện tại. Các giá trị `NEXT_PUBLIC_*` được chốt trong build bundle/runtime frontend; đổi chúng thường cần rebuild/redeploy.
- Backend dùng `FRONTEND_URL` làm fallback storefront, và suy backend host từ storefront trước khi xét `BACKEND_URL`.
- Next.js rewrite hiện chọn backend theo thứ tự `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` → `BACKEND_URL` → backend suy từ `NEXT_PUBLIC_SITE_URL` → localhost khi development. Tuy nhiên `src/config.ts` không đọc `BACKEND_URL`, nên SSR/Socket.IO có thể chọn khác rewrite.
- Lưu `siteUrl` không tự đổi DNS, TLS, custom domain hosting, Cloudflare Tunnel/Worker, env build-time, OAuth/payment callback, URL đã lưu trong provider, hay CDN.
- Backend cập nhật cache ngay ở instance xử lý thao tác lưu; instance khác có thể giữ cache tối đa 10 giây. Trang admin Deployment chỉ đọc domain khi mount, nên để thấy gợi ý mới cần tải lại/mở lại trang.

## 1. Nguồn đầu vào domain và URL

| Nguồn | Phạm vi / ý nghĩa | Validation và hành vi |
| --- | --- | --- |
| Admin Store Settings: `branding.siteUrl` | Domain chính của storefront; lưu runtime trong DB. | `online-store-frontend/src/pages/admin/settings.tsx:191–197`; backend chuẩn hóa thành HTTPS origin, cho phép nhập có/không `https://`: `online-store-backend/src/controllers/storeSettingsController.js:62–76, 85–110`. |
| `NEXT_PUBLIC_SITE_URL` | Storefront origin cho SEO/build và một phần suy luận backend frontend. | Được đọc ở `online-store-frontend/src/lib/seo.ts:4–17`, `src/config.ts:19–33`, `next.config.ts:55–70`. Phải đúng trước build nếu cần URL đó trong bundle/rewrite. |
| `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` | Override backend origin cho Builder khi backend không theo `backend.<store-domain>`. | Được dùng bởi `src/config.ts:19–21` và `next.config.ts:55, 69`; không phải domain storefront. |
| `BACKEND_URL` | Backend/API origin độc lập trong môi trường triển khai/backend. | Next rewrite hiện dùng như fallback ưu tiên trước origin suy từ `NEXT_PUBLIC_SITE_URL`: `next.config.ts:55–70`. Backend runtime dùng sau khi không suy được backend từ storefront: `storefrontOriginService.js:73–83`. |
| `FRONTEND_URL` | Fallback storefront phía backend khi `branding.siteUrl` trống/không hợp lệ. | `online-store-backend/src/services/storefrontOriginService.js:58–62, 86–99`; cũng được một số consumer như sitemap đọc trực tiếp. |
| Hostname hiện tại trong browser | Fallback suy backend thành `backend.<hostname>` nếu env storefront thiếu. | `online-store-frontend/src/config.ts:26–33`. Không nên xem hostname preview là domain production. |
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

- Help text của domain trong Settings là bản dịch tĩnh, giải thích domain dùng cho SEO/link/CORS/Socket.IO chứ không phải Tunnel origin: `online-store-backend/src/locales/vi/admin-store-settings.json` (khóa `site_domain_help`) và `src/pages/admin/settings.tsx:191–197`.
- Trang Admin Deployment tải `branding.siteUrl` một lần khi mount: `online-store-frontend/src/pages/admin/deployment.tsx:433–439`.
- Trang tạo gợi ý `https://tunnel-frontend.<store-domain>` và `https://tunnel-backend.<store-domain>` từ domain đó: `deployment.tsx:41–62, 735–795`.
- Các origin Tunnel/Vercel/Render và router URL trong trang là cấu hình upstream tham chiếu; lưu trang này không tự sửa DNS, Worker routes/bindings, Tunnel ingress hay dashboard của hosting. Bản dịch hướng dẫn cũng nói rõ gợi ý cần provision riêng: `online-store-frontend/src/locales/uiFallbacks.json` (khóa `deployment_config_description`, `deployment_origin_suggestion`).
- OAuth login redirect dùng `/api/users/auth/google` qua same-origin proxy; return path và callback phụ thuộc luồng auth riêng: `online-store-frontend/src/pages/login.tsx:287–295`.
- Payment redirect là URL từ backend/provider; PayPal có host validation ở frontend, VNPay redirect được điều hướng trực tiếp: `online-store-frontend/src/components/checkout/Step3Payment.tsx:229–260, 294–337`.

## 3. Backend: domain được dùng ở đâu

### 3.1. Runtime storefront origin, backend origin, CORS và cookie

- `storefrontOriginService.js:12–23, 25–56` chuẩn hóa origin và cache giá trị từ DB; TTL là 10 giây.
- `getStorefrontOrigin()` chọn DB `branding.siteUrl`, rồi `FRONTEND_URL`, sau cùng localhost ngoài production: `storefrontOriginService.js:58–62`.
- `getBackendOrigin()` suy `https://backend.<store-host>` trước; chỉ khi không suy được mới dùng `BACKEND_URL`, rồi localhost cho storefront local: `storefrontOriginService.js:64–83`.
- CORS và Socket.IO allowlist dựa trên storefront origin, biến thể `www`/apex và localhost ngoài production: `storefrontOriginService.js:86–99`, `online-store-backend/src/app.js:117–147, 603–620`.
- Refresh-token cookie đặt `Domain` theo hostname storefront, bỏ `www` trong production: `online-store-backend/src/controllers/userController.js:59–70`. Domain mới có thể khiến cookie cũ không còn được gửi; người dùng cần đăng nhập lại.

### 3.2. URL được backend tạo hoặc trả về

- Verification/password-reset links và redirect sau Google OAuth lấy storefront origin runtime: `online-store-backend/src/controllers/userController.js` (các handler đăng ký, xác minh, reset mật khẩu và OAuth); email gửi link tại `src/services/emailService.js:104–145, 168–194`.
- Unsubscribe dùng cả backend origin và storefront origin: `src/services/emailService.js:297–316`, `src/controllers/newsletterController.js:111–122`.
- Sitemap dùng `branding.siteUrl` hoặc `FRONTEND_URL` để tạo product URLs, hreflang và x-default: `src/controllers/productController.js:755–808`.
- Provider config có thể đề xuất URL PayPal từ storefront/backend origin: `src/controllers/providerConfigurationController.js:118–145`.
- Google OAuth callback dùng `GOOGLE_CALLBACK_URL_PROD`/`GOOGLE_CALLBACK_URL_DEV`: `src/controllers/userController.js:878–920`; domain callback phải khớp OAuth Console.
- VNPay return/callback và endpoint được lấy từ runtime provider config/env: `src/services/vnpayRuntimeConfigService.js:26–66`, `src/adapters/payment/VnpayAdapter.js:76–83, 191–204`. PayPal return/cancel/webhook lấy từ provider config: `src/services/paypalRuntimeConfigService.js:21–33`, `src/adapters/payment/PayPalAdapter.js:42–50, 89–126`.
- Public media URL được tạo từ R2 public base URL và storage key: `src/services/r2AssetService.js:151–196, 284–332, 477–526`; branding/logo có thể trả URL tuyệt đối hoặc asset path: `src/controllers/storeSettingsController.js:52–60, 141–148`.
- Các URL dịch vụ ngoài gồm GHN API URL, deployment router/worker origins, repository/authorization links; một số được admin lưu riêng. Ví dụ GHN: `src/controllers/shippingProviderController.js:102–152`, deployment router: `src/services/deploymentRouterConfigService.js:10–25, 89–128`.

## 4. Hành vi khi thay domain và độ trễ

### Lưu `branding.siteUrl`

1. Admin Settings gửi update qua API; backend validate và ghi DB/version/audit.
2. Nếu `branding.siteUrl` thay đổi, controller gọi `setStorefrontOrigin()` ngay sau update: `online-store-backend/src/controllers/storeSettingsController.js:155–203`.
3. Instance nhận request dùng giá trị mới trong memory ngay. Instance khác tự refresh theo cache TTL khoảng 10 giây. Thời gian này không đổi DNS hay hạ tầng.
4. Trang Settings cập nhật state từ response ngay sau khi lưu: `online-store-frontend/src/pages/admin/settings.tsx:87–105`.
5. Trang Deployment không tự subscribe sự kiện thay đổi domain; nó lấy domain khi mount. Nếu đang mở trong tab khi domain vừa đổi, tải lại/mở lại trang để thấy domain và gợi ý mới: `online-store-frontend/src/pages/admin/deployment.tsx:433–439`.
6. Header và metadata lấy public settings sau khi ứng dụng mount. Tab đang mở không có cơ chế broadcast/real-time cho mọi branding; tải lại trang để xác nhận nội dung mới: `src/components/Header.tsx:37–54`, `src/pages/_app.tsx:305–314`.

### Thay biến môi trường hoặc domain ở nhà cung cấp

- `NEXT_PUBLIC_*` ảnh hưởng build frontend và không tự được thay bởi thao tác lưu trong Admin; cập nhật env cần rebuild/redeploy theo môi trường.
- Thay domain trong Admin không tự thêm custom domain, DNS record, chứng chỉ TLS, Tunnel ingress/Worker route, hosting domain, OAuth redirect URI, payment webhook, SPF/DKIM/DMARC hay public CDN hostname.
- Đổi domain storefront ở runtime có thể đổi canonical/links/CORS/cookie consumers đã nối với DB setting, nhưng không đồng nghĩa browser API rewrite/SSR/Socket.IO đều đổi đồng bộ nếu build env và backend origin không cùng cấu hình.

## 5. Các điểm lệch/không nhất quán cần lưu ý

1. **Frontend có hai cách chọn backend:** `next.config.ts` đọc `BACKEND_URL`, nhưng `src/config.ts` hiện không đọc biến này. Rewrite browser API có thể dùng backend khác SSR/Socket.IO.
2. **Thứ tự ưu tiên khác nhau giữa frontend và backend:** frontend rewrite ưu tiên Builder override rồi `BACKEND_URL`; backend suy `backend.<store-host>` trước `BACKEND_URL`. Khi có nhiều giá trị, chúng có thể trỏ đến hai nơi khác nhau.
3. **Storefront URL có nhiều fallback:** frontend dùng `NEXT_PUBLIC_SITE_URL`; backend dùng DB `branding.siteUrl` rồi `FRONTEND_URL`; một số consumer như sitemap đọc trực tiếp DB/env thay vì dùng chung origin service.
4. **Help text Admin không đồng nghĩa cấu hình đã đổi:** text hướng dẫn chủ yếu tĩnh; chỉ domain được nội suy vào gợi ý Deployment thay đổi theo `branding.siteUrl` khi trang lấy lại dữ liệu.
5. **`/admin/deployment` là upstream config chứ không phải DNS manager:** các giá trị Tunnel/Vercel/Render/Worker không tự provision domain hoặc chuyển traffic nếu nhà cung cấp/Worker chưa được cập nhật riêng.
6. **Callback/provider URLs là nguồn riêng:** callback đã lưu không tự cập nhật khi đổi site domain. Cần xác nhận URL ở cả ứng dụng và dashboard đối tác.
7. **Quy tắc validation không đồng nhất:** domain storefront trong admin chỉ nhận HTTPS origin; sitemap backend có nhánh chấp nhận HTTP/HTTPS; provider URL có validation khác nhau tùy loại.
8. **Tài liệu vận hành hiện có thể cũ so với rewrite hiện tại:** `md/DOMAIN_CHANGE_OPERATIONS_GUIDE.md` mô tả rewrite suy backend từ `NEXT_PUBLIC_SITE_URL`/Builder override, nhưng code `next.config.ts` hiện đã có thêm `BACKEND_URL` trong thứ tự ưu tiên. Cần đồng bộ tài liệu trước khi dùng checklist đó làm chuẩn duy nhất.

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

- [ ] Cập nhật `branding.siteUrl` qua Admin Settings.
- [ ] Tải lại trang Deployment để kiểm tra domain gợi ý; xác minh DNS/Tunnel/Worker riêng, không coi gợi ý là đã provision.
- [ ] Kiểm tra homepage, product SSR, API translation/currency, sitemap, canonical/hreflang và ảnh.
- [ ] Kiểm tra login, refresh cookie, Google OAuth, Socket.IO, email xác minh/reset/unsubscribe và callback payment trong quy trình an toàn của provider.
- [ ] Theo dõi log backend/frontend và xác nhận request không còn đi về origin cũ.
- [ ] Yêu cầu người dùng đăng nhập lại nếu domain cookie thay đổi.
- [ ] Chỉ đóng cutover khi đã xác nhận rollback có thể thực hiện và domain cũ được giữ/xử lý theo kế hoạch.

## 8. Hướng chuẩn hóa đề xuất (chưa triển khai)

- Tách rõ ba khái niệm: **storefront origin**, **backend/API origin**, và **provider callback/service URLs**.
- Chọn một nguồn runtime chính cho storefront trong Admin DB; mọi backend consumer runtime (CORS, cookie, email, sitemap, redirects) nên gọi chung một service thay vì đọc DB/env theo cách riêng.
- Chọn một thứ tự ưu tiên backend nhất quán giữa Next rewrite, SSR, Socket.IO và backend-generated links; log/debug UI chỉ hiển thị origin đã resolve, không hiển thị secret.
- Giữ các biến build/deploy làm fallback/override có mục đích, ghi rõ khi nào cần rebuild; không cho Admin sửa tùy ý `process.env`.
- Giữ OAuth, payment, email-provider, CDN, GHN và deployment control-plane URLs riêng; chỉ cập nhật khi endpoint cụ thể của dịch vụ thay đổi.
- Cập nhật đồng bộ help text trong mọi ngôn ngữ và tài liệu vận hành sau khi chốt thứ tự ưu tiên; thêm kiểm thử cho các trường hợp DB setting, env fallback, Builder override, nhiều instance/cache và domain mới.
