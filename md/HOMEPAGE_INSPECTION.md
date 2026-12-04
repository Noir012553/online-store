# Khảo sát trang chủ `/`

## Phạm vi

Chỉ tìm và đối chiếu mã nguồn của header, ô tìm kiếm và hero carousel. Chưa chỉnh sửa mã ứng dụng; chờ yêu cầu cụ thể trước khi triển khai.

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
