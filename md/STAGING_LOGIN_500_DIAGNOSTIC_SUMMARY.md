# Chẩn đoán HTTP 500 khi đăng nhập trên Builder Preview

## Kết luận hiện tại

Lỗi không phải ở `GET /login`: trang đăng nhập trả 200, nhưng thao tác xác thực gửi `POST /api/users/login` và nhận 500. Người dùng xác nhận lỗi chỉ xuất hiện trên Builder Preview, không tái hiện ở dev hoặc production.

Giả thuyết dẫn đầu là backend staging từ chối `Origin` của Builder Preview qua CORS. Đây chưa phải nguyên nhân đã xác nhận: API key hiện tại không có quyền đọc env vars của Render (HTTP 403), nên chưa biết `BUILDER_PREVIEW_ORIGIN_SUFFIXES` hoặc `ADDITIONAL_BROWSER_ORIGINS` trên service đang đặt thế nào. Cũng chưa xác minh độc lập rằng request của Builder đang được rewrite tới chính service staging này.

## Bằng chứng đã thu thập

- Builder page `GET /login` trả 200; request đăng nhập riêng là `POST https://e7d5048d2da142da811c-stout-jewel-6eg381ps.builderio.dev/api/users/login`, trả 500 `REQUEST_FAILED`.
- Request gửi `Origin: https://e7d5048d2da142da811c-stout-jewel-6eg381ps.builderio.dev`. Response có `x-render-origin-server: Render` và `x-powered-by: Express`; các header này cho thấy có phản hồi từ đường đi Render/Express, nhưng không tự chứng minh backend service cụ thể.
- Render xác nhận service `srv-dc9vjpl9el5s73foaii0` thuộc workspace `tea-dc0l6tp7lnhs7390qqkg`; truy vấn deployment cho thấy bản mới nhất đang `live` trên commit `d811e1b`. Auto-Deploy của service hiện tắt.
- `26b01cb` chưa có log auth chẩn đoán. `d811e1b` có `AUTH_REQUEST_FAILED` và stage đăng nhập.
- Truy vấn đúng service quanh `12:32–12:38 UTC` trả 96 log, tất cả là `app`; không có log request, `AUTH_REQUEST_FAILED` hay `[ErrorHandler]` khớp. Truy vấn `GET /v1/services/{serviceId}/env-vars` bị từ chối HTTP 403, không thể xác minh env vars bằng API.
- Trước đó có lỗi 500 trên cả `/api/users/logout` và các API khác trong Builder Preview; điều này phù hợp với lỗi cấu hình chung của preview/backend hơn là lỗi riêng của form login, nhưng chưa chứng minh CORS là nguyên nhân.

## Vì sao CORS là giả thuyết dẫn đầu

- Frontend gọi API bằng URL cùng origin `/api` (`online-store-frontend/src/config.ts:6-10`). Next rewrite chuyển `/api/:path*` tới backend origin được chọn lúc build (`online-store-frontend/next.config.ts:32-68, 109-127`). Request cùng origin ở browser vẫn có thể mang `Origin: https://<preview-host>.builderio.dev` tới backend qua proxy.
- Backend chỉ cho phép Builder Preview khi origin khớp một suffix trong `BUILDER_PREVIEW_ORIGIN_SUFFIXES`, hoặc được khai báo chính xác trong `ADDITIONAL_BROWSER_ORIGINS` (`online-store-backend/src/app.js:117-147`, `online-store-backend/src/services/storefrontOriginService.js:86-104`).
- CORS middleware chạy trước middleware gắn `req.apiRequestId` (`online-store-backend/src/app.js:134-159`). Origin bị từ chối có thể thành 500 qua error handler mà không có `X-Request-ID` hoặc `AUTH_REQUEST_FAILED` (`online-store-backend/src/middleware/errorMiddleware.js:31-84`). Điều này giải thích được vì sao thiếu log auth không loại trừ CORS.

## Cách xác nhận và sửa an toàn

1. Từ đúng Builder Preview, gọi `GET /api/settings/public` và xác nhận dữ liệu/branding là của staging mong muốn. Nếu không phải, sửa backend origin trong cấu hình build của Builder Preview trước; thêm CORS origin sẽ không sửa được proxy trỏ nhầm backend.
2. Nếu endpoint xác nhận đúng staging, cho phép **origin Builder cụ thể** trong `ADDITIONAL_BROWSER_ORIGINS` của service staging. Không đổi cấu hình production. Chỉ dùng `BUILDER_PREVIEW_ORIGIN_SUFFIXES=.builderio.dev` nếu chủ động chấp nhận cho mọi preview dưới suffix đó gọi backend staging.
3. Vì Auto-Deploy đang tắt, áp dụng env var cần một deploy/restart staging theo quy trình Render.
4. Thử login lại một lần. Nếu CORS đã qua nhưng login vẫn 500, kiểm tra response `X-Request-ID` rồi tra `[AUTH_REQUEST_FAILED]` cùng thời điểm để lấy stage; không gửi cookie, mật khẩu hoặc token.

## Trạng thái

Chưa thay đổi env trên Render và chưa xác nhận CORS là nguyên nhân gốc. Chưa triển khai thay đổi lên service; thay đổi backend env cần được giới hạn cho staging và đúng preview origin.
