# Sự cố API 500 trong Builder Preview

## Tóm tắt

Homepage trên Builder Preview hiển thị được nhưng nhiều request API cùng trả HTTP 500. Production và staging được người vận hành xác nhận đã hết lỗi; sự cố còn lại được báo cáo ở luồng Builder Preview. Bằng chứng hiện có nghiêng về origin backend cũ hoặc không thể kết nối trong cấu hình/build của preview, chưa đủ để kết luận backend production hay staging đang lỗi.

## Triệu chứng quan sát được

Trong Console của preview host `c23058c665534bf3baa6-burgundy-molecule-1ot2tmyy.builderio.dev`, nhiều request cùng trả 500, bao gồm:

- `/api/translations?lang=vi&ns=common`, `products`, `components`, `categories`, `banner`, `home`, `footer`, `cart`, `newsletter`, `pagination`
- `/api/translations/fallback?lang=vi`
- `/api/settings/public`
- `/api/banners?...`
- `/api/brands?lang=vi`
- `/api/categories?lang=vi&withProducts=true&pageSize=500`
- `/api/currencies?isActive=true&lang=vi`
- `/api/languages/active-config`
- `POST /api/users/logout`

Console cũng ghi nhận Socket.IO thử kết nối tới `wss://backend.manln.online/socket.io/` nhưng thất bại. Có các cảnh báo CSP `frame-ancestors`, script trả MIME `application/json`, và Next HMR WebSocket thất bại; chưa có bằng chứng cho thấy các cảnh báo này là nguyên nhân của nhóm lỗi API 500.

## Bằng chứng từ môi trường preview

- DevServerLogs ghi nhận nhiều lần `Failed to proxy https://backend.manln.online/api/...` kèm `connect ECONNREFUSED 127.0.0.1:443`.
- Console của trình duyệt cho thấy API đi qua đường dẫn cùng origin của Builder Preview (`https://<preview-host>/api/...`) và nhận 500.
- Người vận hành cung cấp cấu hình frontend có `BACKEND_URL=https://backend.manln.io.vn` và `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN=https://backend.manln.io.vn`; đây không khớp với origin `.online` trong log và Socket.IO. Chưa xác minh các biến này đã được áp dụng vào đúng Builder Preview build đang mở hay chưa.
- Khi chạy lệnh từ host editor `*.projects.builder.my`, các URL `/api/...` trả 404 HTML. Đây là host khác với iframe app `*.builderio.dev`, nên kết quả đó không xác nhận trạng thái API trong iframe.

## Nhận định

`online-store-frontend/next.config.ts` chọn backend origin theo thứ tự `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN`, `BACKEND_URL`, rồi suy ra từ `FRONTEND_URL`; giá trị được dùng cho rewrite `/api/:path*` và được nhúng vào lúc build. Nếu preview vẫn gửi request tới `backend.manln.online`, nhiều khả năng preview đang dùng build/config cũ hoặc biến mới chưa được áp dụng cho scope/build đang chạy. Log `ECONNREFUSED` cho biết proxy preview không thiết lập được kết nối tới đích đó; chưa xác định được vì sao kết nối bị chuyển thành `127.0.0.1:443` trong runtime.

Backend có allowlist `BUILDER_PREVIEW_ORIGIN_SUFFIXES` cho REST/Socket.IO (`online-store-backend/src/app.js`). Khi browser gọi `/api` cùng origin qua Next rewrite, request vẫn có thể mang header `Origin` của Builder Preview tới backend; vì vậy allowlist cũng có thể quyết định request qua proxy có bị từ chối CORS hay không. Allowlist không sửa được trường hợp Next rewrite đang nhắm tới backend sai hoặc không kết nối được.

## Cấu hình được đề xuất kiểm tra

1. Xác minh backend staging dự định dùng bằng cách gọi `/readyz` và chỉ dùng origin trả HTTP 200.
2. Trong đúng scope/build frontend của Builder Preview, đặt `NEXT_PUBLIC_BUILDER_BACKEND_ORIGIN` bằng origin staging đã xác minh, dạng `https://<backend-staging-host>`; không thêm `/api`, path hoặc secret. Nếu mục đích là dùng backend production thì chỉ chọn sau khi xác nhận rõ.
3. Rebuild/restart Builder Preview để Next.js nhận giá trị lúc build. Không thay đổi `FRONTEND_URL`, `BACKEND_URL` hoặc database production chỉ để sửa preview.
4. Nếu Socket.IO tiếp tục gọi backend trực tiếp từ `*.builderio.dev`, kiểm tra backend tương ứng đã cấu hình `BUILDER_PREVIEW_ORIGIN_SUFFIXES=.builderio.dev` hay chưa.
5. Sau rebuild, xác minh request API trả 2xx, Socket.IO nhắm đúng backend host, và không còn request tới `backend.manln.online` ngoài ý muốn.

## Trạng thái

Chưa có xác nhận rằng biến đã được cập nhật trong Builder Preview, preview đã rebuild, hoặc các endpoint đã trả 2xx. Chưa thu được response body/mã lỗi JSON của API 500 và log backend cùng thời điểm. Vì vậy nguyên nhân gốc ở phía dịch vụ chưa được xác nhận; không coi các thay đổi cấu hình đề xuất là đã thực hiện.
