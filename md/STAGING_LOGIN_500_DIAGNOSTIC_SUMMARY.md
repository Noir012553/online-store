# Tóm tắt điều tra lỗi 500 khi đăng nhập trên staging

## Hiện trạng

Chưa xác định được nguyên nhân gốc của lỗi HTTP 500. Dữ liệu Render hiện có cho thấy service được truy vấn đã khởi động, nhưng chưa tìm được log request đăng nhập tương ứng.

Người dùng xác nhận đang truy vấn service staging. Chưa xác minh độc lập `serviceId` hoặc frontend có thực sự gửi request đến đúng backend staging hay không.

## Những gì đã kiểm tra

- Khoảng thời gian được truy vấn: **17/12/2026, 18:30–18:50 giờ Việt Nam** (`2026-12-17T11:30:00Z`–`11:50:00Z`).
- Render trả về `totalLogs=27`, `hasMore=False`. Các log mẫu đều là log khởi động; tiến trình chạy `npm start` lúc `11:30:18Z` và log ứng dụng cuối trong kết quả là lúc `11:30:50Z`.
- Truy vấn lọc `type=request`, `method=POST`, `path=/api/users/login` trả về 0 log.
- Đã thử truy vấn khung giờ 15 phút gần nhất ở một bước trước đó nhưng cũng nhận 0 log. Truy vấn theo khung giờ cụ thể mới là kết quả có 27 log khởi động.

## Hành vi logging trong backend

Theo mã nguồn đã kiểm tra:

- `online-store-backend/src/middleware/errorMiddleware.js`: log `[AUTH_REQUEST_FAILED]` chỉ được ghi cho POST vào đúng `/api/users/login` hoặc `/api/users/logout` khi status cuối cùng từ 500 trở lên. Log chứa `requestId`, `stage`, `errorName` và `errorCode`; response có thể có `X-Request-ID`.
- `online-store-backend/src/controllers/userController.js`: lỗi ở luồng đăng nhập được gắn stage, gồm `user_lookup`, `password_verification`, `token_generation`, `session_update` và `refresh_cookie`.
- Đăng nhập sai thông tin hoặc không tìm thấy user trả về 401, không tạo log `[AUTH_REQUEST_FAILED]`.

Vì chưa có log request tương ứng, hiện chưa thể kết luận lỗi đã đi qua route/controller nói trên. Cũng chưa thể kết luận là frontend gọi nhầm production hay staging.

## Việc cần làm tiếp

1. Tái hiện lỗi từ đúng frontend staging và ghi lại giờ chính xác, kèm múi giờ.
2. Trong tab Network, mở request đăng nhập bị lỗi và xác nhận `Request URL` dùng đúng domain backend staging; ghi lại method, path, status và response body. Không chia sẻ mật khẩu, cookie, token hoặc API key.
3. Nếu response có `X-Request-ID`, lưu lại giá trị này để đối chiếu. Không có header này có thể có nghĩa lỗi không đi qua nhánh auth 5xx trong phiên bản backend đang chạy.
4. Trong Render, xác nhận service đang truy vấn là backend staging đang nhận request và xem deployment/commit đang chạy. Truy vấn log ứng dụng (`type=app`) quanh đúng thời điểm, tìm `AUTH_REQUEST_FAILED`; tạo lại query string sau mỗi lần thay đổi bộ lọc.
5. Nếu request URL đúng staging nhưng không có log ứng dụng, kiểm tra status/response thực tế và xem request có tới được Express hay bị chặn trước middleware/route.

## Giả thuyết chưa xác nhận

Tài khoản OAuth không có mật khẩu có thể làm phát sinh lỗi trong bước so khớp mật khẩu; cần đối chiếu log `stage=password_verification` hoặc tái hiện an toàn trước khi xem đây là nguyên nhân. Hiện không có bằng chứng log xác nhận giả thuyết này.
