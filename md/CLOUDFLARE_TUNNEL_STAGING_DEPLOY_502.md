# Sự cố HTTP 502 khi yêu cầu deploy staging

## Tóm tắt

Yêu cầu deploy preview cho `Noir012553/online-store` lên staging thất bại ở giao diện admin với HTTP 502. Chưa xác định được thành phần tạo ra 502 và chưa có bằng chứng đủ để kết luận tunnel đã chết, Cloudflare Access từ chối, hay Worker/backend có lỗi. Không coi các phép thử trước đó là xác nhận luồng deploy thật đã hoạt động ổn định.

## Triệu chứng đã quan sát

- Giao diện báo: `Không gửi được yêu cầu deploy staging`.
- DevTools ghi nhận `POST https://www.manln.io.vn/api/admin/deployment/source-control/deploy-preview` trả `502 (Bad Gateway)`.
- Thao tác được xác nhận trong UI là deploy revision `97ea988d9322e75f078ff2bfc615695b405cb7d1` của `Noir012553/online-store` lên staging; production không nằm trong mục tiêu thay đổi.
- Chưa có thời điểm chính xác kèm múi giờ, response body/headers, `CF-Ray`, Worker logs hoặc tunnel/backend logs tương ứng với request lỗi.

## Bằng chứng trước đó và giới hạn

Trong trao đổi trước, có báo cáo rằng gọi trực tiếp hostname backend bị Cloudflare Access trả 403, còn request đi qua hostname website với token giả có lúc nhận 401 từ backend. Những kết quả này chỉ cho thấy từng request ở các thời điểm đó đã đi tới các lớp khác nhau; chúng không chứng minh request deploy có xác thực thật thành công, Worker luôn gắn đúng service token, hay tunnel ổn định tại thời điểm lỗi.

Giả thuyết kiến trúc là browser gọi Worker công khai, sau đó Worker gắn `CF-Access-Client-Id` và `CF-Access-Client-Secret` khi chuyển tiếp đến origin được Access bảo vệ. Cần xác minh cấu hình và log thực tế trước khi dựa vào giả thuyết này. Không đưa giá trị token, secret, JWT, cookie hoặc nội dung `.env` vào tài liệu/log chia sẻ.

## Trạng thái cloudflared

Việc cài `cloudflared` thành Windows Service và cấu hình tự khởi động lại chưa được xác nhận trong thông tin hiện có. Không được mô tả service là đã cài hoặc tunnel là đã được sửa cho đến khi kiểm tra trạng thái service và xác minh kết nối thực tế.

## Điều tra tiếp theo

1. Ghi lại thời điểm tái hiện chính xác kèm múi giờ, status, response body/headers và `CF-Ray` (nếu có). Không chia sẻ thông tin xác thực.
2. Đối chiếu cùng khoảng thời gian giữa Cloudflare Worker logs, trạng thái/kết nối cloudflared, Access logs và backend request logs để xác định request dừng ở chặng nào.
3. Kiểm tra cấu hình Worker có gắn service token khi gọi origin Access-protected hay không; chỉ xác nhận sự hiện diện của secret, không đọc/in giá trị secret.
4. Xác minh trạng thái deploy tại Vercel và Render trước khi thử lại. 502 không chứng minh backend chưa bắt đầu xử lý; tránh gửi lại nhiều lần nếu chưa biết request trước đã tạo deployment hay chưa.
5. Sau khi tìm được chặng lỗi, sửa và xác minh bằng request staging có xác thực phù hợp; kiểm tra cả response của API lẫn trạng thái deployment thực tế. Không dùng request giả 401 làm bằng chứng deploy thành công.

## Trạng thái sự cố

**Chưa giải quyết — nguyên nhân gốc chưa xác định.** Chưa có bằng chứng xác nhận deploy đã được tạo hoặc Windows Service đã được cài. Không khuyến nghị xác nhận deploy lại cho đến khi kiểm tra trạng thái các deployment hiện có và thu thập được log liên quan đến 502.