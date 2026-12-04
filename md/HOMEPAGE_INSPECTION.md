# Khảo sát trang chủ `/`

## Phạm vi

**Mục đích:** tìm trước khi sửa để xác định đúng file, luồng dữ liệu và phụ thuộc liên quan đến trang chủ; ghi lại phát hiện để bạn chọn phạm vi thay đổi, tránh sửa nhầm hoặc phải kiểm tra lại từ đầu. Phần đầu ghi nhận header, ô tìm kiếm và hero carousel theo yêu cầu ban đầu; mục “Rà soát toàn repository” tổng hợp lượt mở rộng để tìm thêm các luồng liên quan và rủi ro có thể ảnh hưởng khi triển khai. Đây là rà soát theo luồng, không phải kiểm tra từng dòng của mọi file. Chưa chỉnh sửa mã ứng dụng; chờ bạn chọn việc cần làm tiếp.

## Các file liên quan

- `online-store-frontend/src/pages/index.tsx:15-30` — tạo dữ liệu ban đầu cho trang chủ bằng `getStaticProps`; gọi API banner với `activeOnly=true`, `slot=homepage_hero`, timeout 1,5 giây và tái xác thực sau 60 giây. Nếu gọi API lỗi, danh sách ban đầu để trống.
- `online-store-frontend/src/components/HomeContent.tsx:248-284` — tạo ba slide dự phòng từ khóa dịch, không hard-code các tiêu đề đang thấy trong preview.
- `online-store-frontend/src/components/HomeContent.tsx:337-362` — chuyển banner cấu hình thành slide và gộp với slide dự phòng theo `sortOrder`; banner quản trị có cùng thứ tự sẽ thay thế slide dự phòng tương ứng.
- `online-store-frontend/src/components/HomeContent.tsx:511-545` — tải lại banner khi không có dữ liệu ban đầu và đăng ký sự kiện tạo/cập nhật/xóa/khôi phục banner.
- `online-store-frontend/src/components/HomeContent.tsx:726-830` — hero carousel `#homepage-hero`, ảnh nền, lớp phủ, nội dung, CTA, nút chuyển và chỉ báo slide.
- `online-store-frontend/src/components/Header.tsx:70-80` — header sticky cao 80px và logo.
- `online-store-frontend/src/components/Header.tsx:84-148` — menu desktop và dropdown danh mục.
- `online-store-frontend/src/components/Header.tsx:151-169` — tìm kiếm desktop, giỏ hàng và chuyển ngôn ngữ.
- `online-store-frontend/src/components/Header.tsx:256-274` — nút menu mobile và ô tìm kiếm trong menu.
- `online-store-frontend/src/components/SearchDropdown.tsx:118-198` — tìm gợi ý sản phẩm qua API, debounce 300ms, giới hạn 10 kết quả và hủy request cũ.
- `online-store-frontend/src/components/SearchDropdown.tsx:205-250, 289-365` — điều hướng bằng bàn phím, gửi tìm kiếm tới `/products?search=...`, trường nhập và danh sách gợi ý.
- `online-store-backend/src/seeds/bannerSeeder.js:9-45, 58-95` — định nghĩa ba banner hero seed, lấy nội dung theo ngôn ngữ và chỉ tạo khi slot chưa có banner; tùy chọn `--reset` xóa banner hero hiện tại trước khi seed lại.
- `online-store-backend/src/locales/vi/homepage-banners-seed.json:2-13` — chứa đúng ba tiêu đề đang thấy trong preview cùng nội dung phụ/CTA tiếng Việt.
- `online-store-backend/src/models/Banner.js:16-30, 45-109` — các slot banner hợp lệ, trường đa ngôn ngữ, trạng thái, thứ tự và khoảng ngày hiển thị.
- `online-store-backend/src/controllers/bannerController.js:128-158, 287-333, 407-451` — truy vấn banner công khai theo slot/thời gian/ngôn ngữ và xác thực khi tạo/cập nhật.
- `online-store-backend/src/routes/bannerRoutes.js:23-46` — danh sách banner đọc công khai; tạo/sửa banner yêu cầu middleware `protect` và `admin`.
- `online-store-frontend/src/components/admin/BannerManagementPage.tsx:58-64, 161-198` — cấu hình hướng dẫn cho slot hero và tải danh sách banner trong giao diện quản trị.
- `online-store-frontend/src/pages/admin/bannersAdmin/[bannerId]/edit.tsx:82-140, 237-330` — kiểm tra nội dung đa ngôn ngữ phía form và gửi tạo/cập nhật banner.
- `online-store-frontend/src/locales/uiFallbacks.json` — chứa bản dịch dự phòng cho placeholder tìm kiếm và nội dung các slide mặc định.

## Phát hiện

- Ba tiêu đề trong preview khớp chính xác với dữ liệu seed ở `online-store-backend/src/locales/vi/homepage-banners-seed.json`. `bannerSeeder.js` dùng các khóa này và bỏ qua seed nếu slot đã có banner; vì vậy dữ liệu đang chạy có thể là banner seed hoặc nội dung đã được quản trị viên chỉnh sau đó. Chưa truy vấn database để xác định bản ghi hiện tại.
- Form quản trị có vẻ xác thực lệch với API đối với banner hero: form chỉ yêu cầu ít nhất một ngôn ngữ hoàn chỉnh (`edit.tsx:82-140`), trong khi API tạo yêu cầu đủ trường ở ngôn ngữ mặc định (`bannerController.js:325-333`) và API cập nhật yêu cầu đủ trường ở mọi ngôn ngữ đang hoạt động (`bannerController.js:434-450`). Chưa tái hiện trên giao diện; đây là điểm cần xác minh nếu tiếp tục sửa luồng quản trị.
- Carousel tự chuyển sau 15 giây; tạm dừng khi hover/focus, tôn trọng `prefers-reduced-motion` và có thao tác bằng bàn phím. Trên màn hình nhỏ, carousel dùng cuộn ngang; từ breakpoint `lg`, dùng chuyển slide phủ trong cùng vùng.
- Header có hai instance tìm kiếm riêng cho desktop và mobile. Ô nhập dùng cùng bản dịch placeholder; gợi ý hiện khi có truy vấn và tìm kiếm Enter hoặc nút “xem tất cả” điều hướng sang trang danh sách sản phẩm.
- Chưa có thay đổi giao diện hay logic nào được thực hiện. Chờ chỉ định phần cần chỉnh và hành vi mong muốn.

## Rà soát toàn repository

### Phạm vi lượt rà soát

Đã rà theo luồng chính ở backend (routes, middleware, controllers, models, services và test đại diện), frontend (pages, components, hooks, contexts, API client và cấu hình locale/tiền tệ), cùng scripts vận hành và Cloudflare Worker. Đây là lượt tìm kiếm rộng và lần theo một số luồng có rủi ro; chưa phải kiểm tra từng dòng của mọi file. Không chạy test, không kết nối database/dịch vụ ngoài và không thay đổi mã ứng dụng.

### Phát hiện cần xem xét

#### Backend

1. **Coupon chưa tăng bộ đếm sử dụng trong luồng tạo đơn.** `online-store-backend/src/controllers/orderController.js:707-710` chỉ kiểm tra `currentUses >= maxUses`; tìm trong backend không thấy chỗ cập nhật bộ đếm ngoài các lần đọc/kiểm tra. Nếu không có cập nhật ngoài repo, giới hạn lượt dùng không được thực thi. Trường được khai báo tại `online-store-backend/src/models/Coupon.js:69-77`.
2. **Tạo đơn không áp dụng danh sách sản phẩm được phép của coupon.** Endpoint tính coupon kiểm tra `applicableProducts` tại `online-store-backend/src/controllers/couponController.js:517-535`, nhưng nhánh áp dụng coupon trong tạo đơn chỉ kiểm tra ngày, giới hạn lượt và số tiền tối thiểu tại `online-store-backend/src/controllers/orderController.js:690-743`. Điều kiện sản phẩm không được tái kiểm tra trong luồng tạo đơn.
3. **Khóa idempotency của đơn chưa có tính duy nhất nguyên tử.** `online-store-backend/src/controllers/orderController.js:425-443` tìm đơn theo khóa trước khi tạo; `online-store-backend/src/models/Order.js:185-190` chỉ khai báo sparse index, không phải unique. Hai request đồng thời cùng khóa có thể cùng qua bước tra cứu trước khi ghi đơn (`orderController.js:909-913`).
4. **Hủy shipment chỉ đổi trạng thái nội bộ.** `online-store-backend/src/controllers/shipmentController.js:424-427` ghi rõ API hủy GHN chưa được gọi rồi lưu trạng thái `cancelled`; trạng thái tại nhà vận chuyển có thể khác trạng thái nội bộ.
5. **Điểm đánh giá không bị giới hạn khoảng hợp lệ.** Controller ép `rating` sang số rồi lưu (`online-store-backend/src/controllers/reviewController.js:121-132`); schema chỉ yêu cầu kiểu Number (`online-store-backend/src/models/Review.js:46-50`) và route POST không gắn validator (`online-store-backend/src/routes/reviewRoutes.js:22-24`). Giá trị ngoài thang điểm có thể làm sai điểm trung bình.
6. **Khôi phục đơn đã giải phóng tồn kho không khôi phục reservation.** Xóa đơn gọi `releaseReservedOrderInventory` (`online-store-backend/src/controllers/orderController.js:1173-1184`); khôi phục chỉ bỏ cờ `isDeleted` (`:1207-1222`). Thanh toán từ chối đơn có `inventoryStatus === 'released'` (`online-store-backend/src/services/paymentService.js:341-347`).
7. **Địa chỉ shipment có thể khác địa chỉ trong đơn.** Route shipment chỉ yêu cầu đăng nhập (`online-store-backend/src/routes/shipmentRoutes.js:13-19`); controller ưu tiên các trường `to_*` từ request hơn địa chỉ lưu trong đơn (`online-store-backend/src/controllers/shipmentController.js:130-139`). Cần xác nhận chính sách có cho phép chủ đơn đổi địa chỉ sau checkout không.

#### Frontend

1. **Return path đăng nhập có thể cho phép điều hướng ra ngoài origin.** `getSafeReturnPath` chỉ kiểm tra chuỗi bắt đầu bằng `/` (`online-store-frontend/src/lib/utils.ts:70-85`) và trang login dùng giá trị này cho `router.replace` (`online-store-frontend/src/pages/login.tsx:48, 63, 81`). Chưa tái hiện hành vi điều hướng; cần xác minh và giới hạn đích về cùng origin nếu cần.
2. **Retry VNPay có thể tạo đơn mới sau khi đơn đầu đã tạo.** Checkout sinh khóa trong ref và lưu vào session (`online-store-frontend/src/components/checkout/Step3Payment.tsx:267-278`), nhưng các nhánh lỗi sau đó xóa khóa (`:304-315, 339-342`). Component không đọc khóa đã lưu qua helper `getStoredIdempotencyKey` (`online-store-frontend/src/lib/idempotencyKey.ts:24-34`). Nếu thanh toán/giao hàng lỗi sau khi tạo đơn thành công, retry có thể gửi khóa mới.
3. **Trang kết quả thanh toán không đồng bộ theo thay đổi tiền tệ.** `online-store-frontend/src/pages/return.tsx:222` gửi `currencyCode` vào `orderAPI.getOrder`, nhưng dependency của effect tại `:252` không có `currencyCode`. `CurrencyContext.tsx:33-56` cập nhật tiền tệ bất đồng bộ; cần xác minh request có thể chạy trước khi cấu hình tiền tệ hoàn tất.
4. **Thứ tự chọn tiền tệ có thể bỏ qua cấu hình theo locale.** `online-store-frontend/src/lib/context/CurrencyContext.tsx:53-56` ưu tiên tiền tệ `isDefault` trước `localeCurrencyCode`, trong khi cấu hình locale có `currencyCode` (`online-store-frontend/src/lib/services/localeConfigService.ts:1-7`). Cần xác nhận đây có phải thứ tự mong muốn của sản phẩm.

#### Vận hành và migration

1. **`npm run clear` xóa dữ liệu không có bước xác nhận trong script.** Alias nằm tại `online-store-backend/package.json:78`; `online-store-backend/src/scripts/clear-database.js:28-57` kết nối bằng `MONGO_URI`, xóa asset R2/upload cục bộ, drop index rồi xóa document mọi collection. Đây là rủi ro thao tác cao nếu chọn nhầm môi trường.
2. **Gate xóa `LiveTranslationCache` chưa xác minh nội dung/độ mới của backup.** `online-store-backend/scripts/drop-livetranslationcache.js:93-116` chỉ cần có file backup mang tên phù hợp. Cache mới rỗng được tính error rate 0% (`:119-152`), sau đó TTL index có thể làm gate schema đạt (`:156-179`) trước khi drop collection nguồn (`:205-208`). Cần đối chiếu migration thực tế trước khi chạy.
3. **Rollback ACL của bộ cài WinSW bỏ qua exit status của `icacls`.** `online-store-backend/scripts/install-winsw-services.js:359-362` gọi `spawnSync` để restore ACL nhưng không kiểm tra kết quả rồi có thể xóa thư mục ProgramData. Đây là rủi ro phục hồi chưa được kiểm thử, không phải lỗi đã tái hiện.

## Giới hạn xác minh

Các mục trên là phát hiện từ đọc mã và truy vết luồng, chưa chạy test hoặc tái hiện với dữ liệu/service thật. Các mục ghi “cần xác minh” còn phụ thuộc chính sách sản phẩm hoặc hành vi runtime. Chưa chỉnh sửa code; chờ bạn chọn mục muốn đào sâu hoặc triển khai.
