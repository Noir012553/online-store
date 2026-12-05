# Vấn đề trạng thái danh mục nhà cung cấp và liên kết deployment

## Tóm tắt

Các nhãn ở `/admin/providerCatalog` từng trộn lẫn ba trạng thái khác nhau: cấu hình hồ sơ provider đã lưu, capability của adapter trực tiếp và trạng thái luồng production do control plane điều phối. Vì vậy, trang có thể đồng thời báo cấu hình Vercel đã lưu, mode production là `Vercel + Render`, runner đang trực tuyến, nhưng capability lại là “Chưa tích hợp” và phần chi tiết báo “Chưa có cấu hình hệ thống được liên kết”. Đây là vấn đề mô hình hóa và hiển thị trạng thái, không tự nó chứng minh cutover production bị lỗi.

## Các trạng thái cần phân biệt

- **Cấu hình provider đã lưu, ví dụ v1/v10:** phiên bản của hồ sơ `ProviderConfiguration` gắn với provider. Nó không chứng minh credentials hợp lệ, provider đã được gọi thành công, deployment đã chạy hay traffic đã chuyển.
- **Mode `Vercel + Render`:** trạng thái trong Durable Object của deployment router. Worker dùng mode này để định tuyến frontend tới Vercel và API/backend tới Render. Đây là luồng cutover production hiện có, dùng health preflight và Windows runner để dừng/khởi động các service local; không phải thao tác lưu hồ sơ provider.
- **Runner online:** heartbeat của runner gần đây. Nó không xác nhận hostname công khai đang đi qua Worker, cũng không tự chứng minh upstream hoặc toàn bộ luồng nghiệp vụ khỏe.
- **Origin 1/1:** chỉ cho biết origin đã khai báo trong cấu hình router. Không chứng minh Worker đang chạy với giá trị đó.
- **“Chưa có cấu hình hệ thống được liên kết”:** xuất phát từ runtime-provider API chung. Vercel/Render không có runtime mapping theo kiểu payment/email nên trạng thái `not-managed` bị diễn giải nhầm thành không liên kết, dù cấu hình router được lưu riêng dưới `deployment_router`.
- **“Chưa tích hợp”:** trước đây được suy ra từ trường `adapter: 'not-implemented'` tĩnh trong provider manifest. Trường này chỉ mô tả adapter triển khai trực tiếp của từng provider, không đại diện cho luồng production control plane.

## Nguyên nhân

1. Capability của provider được khai báo cùng metadata provider và UI ánh xạ trực tiếp `not-implemented` thành “Chưa tích hợp”. API này không biết Vercel/Render đang được dùng làm target của router.
2. UI chi tiết dùng runtime-provider mapping chung để tìm cấu hình hiện tại. Do Vercel/Render không được quản lý bằng runtime config tương ứng, trang hiện “Chưa có cấu hình hệ thống được liên kết” thay vì đọc cấu hình router.
3. Cấu hình hồ sơ provider, cấu hình router/Worker origins và mode trong Durable Object là các nguồn dữ liệu khác nhau. Chúng không có foreign key liên kết một hồ sơ provider cụ thể với một lần cutover.
4. Nhãn cũ “Cấu hình deployment (bước 3)” và “Origins đã khai báo trong bước 3” chỉ nhầm vị trí cấu hình: origins thuộc bước 1 Cloudflare Worker; bước 3 là Windows runner.

## Điều chỉnh trong source

- Capability được nạp từ các đăng ký trong `online-store-backend/src/services/providerCatalogAdapters/`; provider manifest chỉ giữ metadata và schema cấu hình. Vercel, Render và Cloudflare Tunnel được đăng ký là tích hợp qua control plane.
- Catalog đọc mode, runner và job từ deployment status riêng; khi API status trả dữ liệu, UI ưu tiên capability control-plane cho các provider có origin router tương ứng. Đây là fallback hiển thị cho trường hợp backend catalog cũ còn trả nhãn `not-implemented`; nó không thay đổi cutover.
- Phần chi tiết Vercel/Render/Tunnel đọc cấu hình router, mode, version và origin tương ứng thay vì dùng runtime mapping chung. Nếu chưa tải được router config, UI báo không đọc được; nếu origin trống, UI báo chưa cấu hình.
- Phần mô tả nói rõ credentials trong provider profile tách biệt với origin control plane, và origin được khai báo không đồng nghĩa Worker hiện đang dùng nó.
- Nhãn/copy được cập nhật để phân biệt capability control-plane với adapter provider-specific; các bản dịch catalog được đồng bộ. Nhãn version/origins cũng được sửa đúng bước.

## Giới hạn vận hành cần giữ rõ

- Lưu provider configuration không tự deploy và không tự cutover traffic.
- Control-plane mode và runner heartbeat không thay thế xác minh Worker routes, upstream health, cookies, upload, payment callback, websocket hoặc smoke test nghiệp vụ.
- Luồng production hiện tại điều phối traffic và service local qua Worker/Windows runner. Việc thay runner bằng API deploy trực tiếp Vercel/Render là hướng riêng; runbook ghi đó là phần chưa triển khai. Không suy ra rằng đã có API triển khai Production chỉ từ capability `control-plane`.
- Runbook vận hành có thể chứa snapshot theo thời điểm; cần đối chiếu status thực tế trước khi khẳng định môi trường production đang ở trạng thái nào.

## Kiểm tra đã chạy và giới hạn xác minh

- Test registry `node --test src/test/providerCatalogRegistry.test.js` đạt sau khi tách đăng ký capability.
- `npm run typecheck` của frontend đạt; JSON locale đã được parse/kiểm tra.
- Không xác minh trực quan được trang catalog trong phiên preview vì điều hướng tới `/admin/providerCatalog` bị yêu cầu đăng nhập. Trong cùng lần kiểm tra có phản hồi API `/api/orders` `401 SESSION_REVOKED`; đây là vấn đề phiên đăng nhập riêng, không phải bằng chứng lỗi deployment router.

## Tài liệu và mã nguồn liên quan

- [Luồng chuyển deployment](DEPLOYMENT_FLOW_SWITCHING_GUIDE.md): mode, Worker, runner, preflight, rollback và giới hạn API provider.
- [Tiến độ vận hành deployment](DEPLOYMENT_FLOW_SWITCHING_PROGRESS.md): các snapshot và kiểm tra production theo thời điểm.
- `online-store-backend/src/services/providerCatalogRegistry.js`
- `online-store-backend/src/services/providerCatalogAdapters/deployment.js`
- `online-store-backend/src/controllers/providerCatalogController.js`
- `online-store-frontend/src/pages/admin/providerCatalog.tsx`
