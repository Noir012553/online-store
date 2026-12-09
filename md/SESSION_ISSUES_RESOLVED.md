# Nhật ký sự cố và thao tác đã xác minh

Đây là nhật ký lịch sử theo thời điểm trên Laptop Store, không phải runbook hiện hành. Dùng tài liệu chuyên đề làm nguồn chuẩn cho thao tác; các trạng thái môi trường và số liệu trong nhật ký không phải trạng thái live.

## Tài liệu chuẩn theo chủ đề

- Dịch sản phẩm, validator, assistant draft, approval và readiness: [TRANSLATION_RETRANSLATE_QUALITY_INCIDENT_AND_FIX_PLAN.md](TRANSLATION_RETRANSLATE_QUALITY_INCIDENT_AND_FIX_PLAN.md).
- Dịch và duyệt thủ công qua tải lên bản dịch (assistant batch): [MANUAL_TRANSLATION_ASSISTANT_BATCH_RUNBOOK.md](MANUAL_TRANSLATION_ASSISTANT_BATCH_RUNBOOK.md).
- Tổng hợp vấn đề và tiến độ phiên 2026-10-21: [TRANSLATION_SESSION_ISSUES_2026-10-21.md](TRANSLATION_SESSION_ISSUES_2026-10-21.md).
- Backup/restore MongoDB: [MONGODB_BACKUP_RESTORE_INCIDENT_LOG.md](MONGODB_BACKUP_RESTORE_INCIDENT_LOG.md).
- Contract ảnh sản phẩm khi import/storefront: [PRODUCT_IMAGE_REQUIREMENTS.md](PRODUCT_IMAGE_REQUIREMENTS.md).
- Kết quả rà soát tĩnh CRUD trang quản trị, gồm lỗi API, đồng bộ giao diện và toast: phần “Rà soát bổ sung CRUD admin” trong [ONLINE_STORE_REQUIREMENTS_AUDIT.md](ONLINE_STORE_REQUIREMENTS_AUDIT.md).

## Nhật ký frontend và giao diện

### Logo và favicon

- Cắt bỏ phần lề trắng thừa của logo, tạo asset `online-store-frontend/public/assets/branding/logo-cropped.png` để logo hiển thị lớn và rõ hơn.
- Cập nhật logo ở header, footer và trang đăng nhập sang asset đã cắt; giữ cách co giãn theo kích thước màn hình.
- Thay favicon của website bằng logo Laptop Store. Favicon của website khác biểu tượng trong giao diện Builder Visual Editor.

### Responsive trang About

- Điều chỉnh hero của trang About từ chiều cao cố định theo viewport sang chiều cao tối thiểu có padding, phù hợp hơn với nội dung và màn hình khác nhau.

### Chuẩn hóa một số Tailwind utility

- Thay các giá trị tùy ý bằng utility chuẩn khi có giá trị tương đương, ví dụ `min-w-[900px]` thành `min-w-225`.
- Giữ lại các biểu thức `calc()`, selector hoặc giá trị đặc thù khi không có utility chuẩn tương đương.
- Typecheck frontend đã chạy thành công ở lần kiểm tra trước. Không chạy `npm run build`.

### Hoàn tác thay đổi ngoài ý muốn ở hero trang chủ

- Chiều cao hero trang chủ từng bị thay đổi do hiểu nhầm nhận xét “dài quá” là nói về giao diện.
- Thay đổi đó đã được hoàn tác; class ban đầu tại `online-store-frontend/src/components/HomeContent.tsx` được kiểm tra lại.

## Nhật ký backend và vận hành đã chẩn đoán

### Cloudflare Workers AI và bản dịch

- Xác định HTTP `429` là giới hạn từ Workers AI tại thời điểm gọi; token còn hoạt động và có quyền đọc danh sách model không chứng minh quota Neurons còn lại.
- Kiểm tra 13 cấu hình: cả 13 token đều hoạt động và đọc được danh sách model; có 12 Account ID khác nhau vì slot 10 và 11 dùng cùng một account.
- Endpoint đã kiểm tra không cung cấp số Neurons còn lại. Cần xem usage/quota trong Cloudflare Dashboard; không có quota chính xác nào được xác nhận qua lệnh kiểm tra token.
- Log có nhiều lỗi rate limit và có cả lỗi phản hồi AI không hợp lệ (`CLOUDFLARE_RESPONSE_INVALID`, thiếu `result.response`); không phải mọi lỗi đều là 429.
- Các bản dịch hết retry được ghi nhận là `failed_rate_limit` hoặc `failed_error`, không tự động được chạy lại ngay. Có luồng retry riêng.
- Con số khoảng 4.367/4.704 bản ghi cần chú ý là trạng thái được báo trong log, không tự nó chứng minh có bản ghi trùng hoặc xác nhận số sản phẩm duy nhất còn thiếu.
- Ước tính 0,5–1 triệu Neurons cho khoảng 600 sản phẩm chỉ là khoảng dự trù sơ bộ cho phần dịch sản phẩm. Với 8 ngôn ngữ đích, có khoảng 4.800 cặp sản phẩm-ngôn ngữ trước khi tính độ dài và số trường. Đây không phải số đo quota thực tế và chưa bao gồm review, category hay nội dung khác.

### Đối soát bản dịch và kiểm tra định dạng phản hồi (2026-10-11)

- Người dùng chạy `translation:revalidate-source-changed -- --apply --all` trên production. Kết quả cuối: đã đọc 50.166 bản dịch; 38.885 bản khớp nguồn và đạt validator được cập nhật; phần còn lại không tự duyệt. Lệnh này không gọi Cloudflare AI.
- Storefront report tại thời điểm đó ghi nhận 588 sản phẩm active, 2 ready và 586 not ready; các lý do gồm thiếu mô tả (3.753 slot), thiếu specs (2.310 slot), quality chưa approved/validation errors (4.189 slot mỗi nhóm; các nhóm có thể chồng nhau). Đây là snapshot theo rule readiness lúc báo cáo, trước khi description được xác định là tùy chọn nếu source trống. Vì vậy số slot thiếu mô tả không còn thể hiện chính xác blocker storefront hiện tại nếu source description vắng; cần chạy lại report. Sản phẩm vẫn phải đạt yêu cầu trên cả 8 locale `en, pt, fr, de, it, es, nl, sv`.
- Audit chỉ đọc ghi nhận 106.408 LiveTranslationCache: 59.685 `needs_retranslate`, 43.129 `approved`, 3.575 `pending`, 19 `retranslated`; có 59.592 lỗi `source_content_changed` và 2.872 lỗi `translation_failed`. Catalog cache có 4.189 `pending`, 515 `approved`. Audit không sửa dữ liệu.
- Dry-run `retranslate -- --dry-run --filter=translation_failed --limit=100` tìm thấy 662 nhóm sản phẩm-ngôn ngữ, gom từ 2.860 bản ghi field cache. Theo locale: `en` 92 nhóm/541 field; `pt` 91/530; `fr` 89/518; `de` 92/549; `it` 86/222; `es` 72/155; `nl` 72/181; `sv` 68/164. Dry-run không gọi AI và không ghi DB.
- Người dùng kiểm tra Cloudflare trực tiếp bằng PowerShell inline, không tạo file `.ps1`. Lệnh dùng Node `dotenv` để đọc `.env` trong backend, gửi một yêu cầu thử với nội dung `100` tới cấu hình đầu tiên, rồi chỉ in metadata, không in token hoặc nội dung trả về. Đây là một yêu cầu AI thật, độc lập với DB và lệnh retranslate.
- Kết quả PowerShell: HTTP 200, `success: true`; `result.response` là `Int32`, nhưng `result.choices[0].message.content` là chuỗi dài 3 ký tự. Như vậy API có trả văn bản, nhưng khác cấu trúc mà parser cũ của ứng dụng mong đợi.
- Lượt retranslate thử `--filter=translation_failed --lang=en --limit=1` trước khi cập nhật parser đã thất bại: 0 bản dịch được sửa, 1 tác vụ lỗi `CLOUDFLARE_RESPONSE_INVALID` sau các lần thử lại. Không tiếp tục chạy backlog bằng phiên bản parser cũ.
- Đã cập nhật `online-store-backend/src/services/cloudflareAiService.js` để ưu tiên `result.response` khi đó là chuỗi không rỗng, nếu không thì đọc `result.choices[].message.content` dạng chuỗi. Thêm kiểm tra hồi quy vào `online-store-backend/src/test/cloudflare-ai-service.test.js` cho trường hợp `response` là số nhưng `choices` chứa văn bản.
- `node --check` cho service và test, cùng `git diff --check`, đã đạt. Chưa chạy được test runtime trong môi trường trợ lý vì thiếu package `axios`; không gọi Cloudflare thật trong bước kiểm tra code.
- Sau khi lấy code mới, người dùng chạy lại một nhóm tiếng Anh: Cloudflare trả thành công và validator chấp nhận 1 nhóm, còn 91 nhóm chưa xử lý. Storefront report vẫn 2/588 ready; số translation records tiếng Anh approved tăng 73→74, còn pending giảm 515→514.
- Đợt tiếp theo với `--lang=en --limit=10` hoàn tất 10 nhóm: 1 được chấp nhận, 9 còn lỗi validator (`missing_technical_token`, `unexpected_technical_token`, `too_long` trong các ví dụ log); tổng còn lại là 90 nhóm. Đây không còn là lỗi định dạng phản hồi Cloudflare.
- Storefront report chạy sau đợt 10 vẫn giữ nguyên 2/588 ready, 74 bản dịch tiếng Anh approved, 4.188 quality/validation blockers và 2.309 slot thiếu specs so với report sau pilot.
- Đối chiếu chỉ đọc sau đó cho thấy catalog tiếng Anh mới cập nhật nhất là `approved`, không có validation errors và source hash khớp Product. Sản phẩm đó vẫn chưa ready: `en` và `sv` đạt; `pt`, `fr`, `de`, `it`, `es`, `nl` còn pending với lỗi/incomplete specs. Các khóa spec bị thiếu gồm `pollRate`, `sensor`, `maxDPI`, `weight`, `connection`, `color` tùy locale; French còn thiếu name/description/technical description. Điều này giải thích readiness vẫn bị chặn dù bản tiếng Anh đạt.
- Số `Fixed successfully: 1` của retranslate không đảm bảo tổng số catalog approved tăng: một catalog đã approved có thể được đồng bộ/ghi lại từ các trường đã đạt sẵn, trong khi vấn đề storefront nằm ở locale khác. Chưa chạy thêm retranslate diện rộng.
- Đã thêm `--product-id=<24-char-id>` vào `npm run retranslate` để giới hạn truy vấn theo đúng sản phẩm. `--retry-unresolved` có thể kết hợp với `--product-id`, `--lang` và `--limit` để chỉ mở lại checkpoint chưa đạt trong đúng phạm vi đó; không xóa checkpoint của sản phẩm khác.
- Người dùng xác nhận bằng PowerShell trên local mới rằng `--product-id` cùng `--lang` lọc đúng: dry-run cho sản phẩm `6ac654f40069aece85a13500` tìm thấy đúng 1 job cho `pt` và đúng 1 cho `fr`; mỗi lần có 1 catalog record và 9 field-cache records. Dry-run không dịch hoặc cập nhật cache, nhưng tiến trình vẫn kết nối MongoDB và dùng distributed run lock.
- Người dùng chạy thật job `pt` giới hạn đúng sản phẩm: `Fixed successfully: 1`, không có lỗi; log Cloudflare ghi nhận 1 request thành công. Đây là kết quả validator tự chấp nhận, không phải admin duyệt thủ công. Locale `fr` mới chỉ dry-run, chưa chạy dịch thật.
- Bài học về thời gian thao tác: phải gọi dry-run và lệnh thật riêng cho từng locale khá vụn. Đã triển khai `--langs=<locale,...>` để chạy tuần tự nhiều locale, bắt buộc kèm `--product-id`; chỉ nhận locale đang active và từ chối locale lặp hoặc kết hợp đồng thời với `--lang`. `--retry-unresolved` áp dụng lần lượt cho từng locale đã chọn. `--limit` được áp dụng riêng cho mỗi locale; chạy thật vẫn có thể phát sinh nhiều request AI cho mỗi nhóm sản phẩm-ngôn ngữ.
- `--limit=1` giới hạn một nhóm sản phẩm-ngôn ngữ, không đảm bảo chỉ có một lần gọi AI; một job có thể phát sinh nhiều request theo các trường cần dịch. Không ghi token hoặc nội dung response vào tài liệu.
- Các lượt trước đó gồm PowerShell gọi AI trực tiếp và retranslate tiếng Anh; kết quả chi tiết được ghi ở trên. Không coi dry-run là lệnh chỉ đọc hoàn toàn vì nó vẫn kết nối MongoDB và lấy run lock.

### Giới hạn upload R2

- Phân biệt được giới hạn do cấu hình ứng dụng (`R2_MAX_UPLOAD_COUNT`, `R2_MAX_UPLOAD_BYTES`) với usage/quota hiển thị trong Cloudflare Dashboard.
- Giá trị được người dùng cung cấp là 5.000 lượt upload và 8 GiB; không có bằng chứng trong phiên rằng giới hạn đã được tăng hoặc các logo thương hiệu đã được upload lên R2.

### Seeder, crawler và bảo vệ dữ liệu

- Xác định `npm run seed` chạy chế độ đầy đủ, nhưng product pipeline chỉ bỏ qua crawler khi có điều kiện phù hợp như `--skip-scrape`, dữ liệu đầu vào chỉ định hoặc file sản phẩm hiện có hợp lệ; có thể gọi crawler khi không tìm được file phù hợp.
- Lượt chạy được xem trong log đã thực sự bắt đầu `scrape:all`. Để chạy seed mà không scrape lại, đã xác định tùy chọn `npm run seed -- --skip-scrape`.
- Product import dùng kiểu upsert nên không đồng nghĩa với xóa toàn bộ sản phẩm. Tuy nhiên, review seeder có gọi `Review.deleteMany({})` trước khi tạo lại review.
- Kiểm tra `npm run clear` cho thấy lệnh này xóa dữ liệu các collection MongoDB, index, tài nguyên R2 của dự án và file upload cục bộ. Đã khuyến nghị không chạy lệnh này để xử lý lỗi dịch hoặc rate limit.
- `npm run seed -- --only-module=__product-pipeline__ --skip-scrape --skip-translate --file="..."` chỉ chạy product pipeline trên đúng file chỉ định. File `Razer_Headphone.json` có 13 sản phẩm nên output `updated: 13`, `inserted: 0` là hoàn tất đúng phạm vi, không phải seed bị treo. `inserted: 0` cho biết các sản phẩm đã tồn tại và được upsert.
- Muốn import tất cả file hiện có trong `data/scraped-products/current` mà không cào/dịch, bỏ `--file=...` nhưng giữ `--only-module=__product-pipeline__ --skip-scrape --skip-translate`. Bỏ thêm `--only-module` sẽ chạy các seed module khác, không chỉ sản phẩm; cần xác nhận `MONGO_URI` trước khi chạy.
- Lỗi HTTP 404 ở ảnh mô tả Razer là URL nguồn đã mất. Pipeline bỏ từng ảnh mô tả lỗi nhưng vẫn import sản phẩm nếu ảnh chính/gallery hợp lệ; không tự suy đoán URL thay thế. Nếu ảnh chính/gallery không chuẩn bị được, sản phẩm vẫn có thể bị từ chối.
- Dòng `Storefront readiness: 4 ready, 584 not ready` là kết quả refresh trên 588 sản phẩm trong database, không phải số sản phẩm của riêng file Razer. `--skip-translate` không dịch hoặc duyệt bản dịch; các file locale được load là dữ liệu giao diện, không phải bản dịch sản phẩm.
- Báo cáo seed người dùng gửi ngày 2026-10-15 kết thúc `COMPLETED` sau 6.147,40 giây. Crawler đã tạo/đọc 33 file tại `E:/dev-camp/24-9-26 copy 83/online-store-backend/data/scraped-products/current`; pipeline nhận và insert 604/604 sản phẩm, không có dòng bị từ chối, lỗi validation, trùng hoặc bỏ qua do ảnh. `translations: {}` và readiness `0 ready / 604 not ready` phù hợp với chế độ bỏ dịch; chưa xác nhận database trong report có phải database mà preview dùng hay không.
- Lượt seed này chạy FULL MODE, nên ngoài sản phẩm còn chạy baseline và post-products; report ghi nhận 604 review, 410 order, 12 coupon cùng các dữ liệu nền. Module `specTranslations` gặp `optionalFieldWarnings is not defined` nhưng được đánh dấu `non-critical`; toàn lượt vẫn kết thúc `COMPLETED`. Không chạy seed lại chỉ để xử lý lỗi phụ này nếu chưa xác định phạm vi cần khôi phục.
- HTTP 530 / Cloudflare 1033 khi gọi Categories/API storefront là lỗi kết nối upstream backend, khác với lỗi category slug và lỗi ảnh mô tả. Frontend đã đổi trạng thái category để không báo nhầm “không tìm thấy danh mục” khi API lỗi, đồng thời có nút thử lại; danh sách sản phẩm vẫn cần API backend hoạt động.

### Flash Sale và dữ liệu giảm giá

- Phân biệt ba khái niệm: scraper lấy `price` (giá bán) và `originalPrice` (giá gốc); phần trăm giảm hiển thị có thể được suy ra từ chênh lệch hai giá; `Product.deal.discount` là trường riêng dùng cho deal/campaign có hạn. `deal.endTime` không bắt buộc, thiếu hoặc `null` được xem là chưa hết hạn nếu discount dương.
- `scraper_paths.py` trích sale/regular price; `BaseImportAdapter.js` map sang `price`/`originalPrice` và promotions, không map phần trăm đó sang `deal.discount`. Nội dung promotion dạng chữ không phải trường discount số. Form admin `ProductForm.tsx` sửa được giá bán/giá gốc nhưng không có input `deal.discount`; backend API/import vẫn có đường ghi trường deal.
- **Đã sửa Flash Sale homepage**: chỉ tìm trong category slug `gaming-laptop` và `office-laptop`, tiếp tục giữ điều kiện homepage, tồn kho và specs, nhưng thêm filter API riêng `hasPriceReduction=true` để yêu cầu `originalPrice > price` trước pagination/count; request vẫn dùng `minDiscount=1`. Frontend tính phần trăm từ hai giá, sắp xếp theo mức giảm rồi bỏ sản phẩm không còn điều kiện. Không còn yêu cầu `deal.discount` hoặc `deal.endTime` cho sale giá sản phẩm; đồng hồ đếm ngược đã bỏ vì nguồn giá cào không cung cấp thời hạn campaign. Deal riêng ở các luồng khác không đổi.
- Snapshot API công khai trước khi sửa: hai category có nhiều sản phẩm nhưng đa số thiếu object `deal`; filter `hasDeal=true` trả rỗng. Kiểm tra theo giá `minDiscount=1`, tồn kho và specs trả về 6 sản phẩm giảm giá mỗi category trong response được lấy. Các số liệu này là snapshot, không phải số liệu live.
- Bài học: không đồng nhất promotion text, phần trăm suy ra từ `originalPrice`/`price`, và `Product.deal.discount`. Chọn một nguồn dữ liệu cho từng storefront; filter phải áp dụng ở backend trước pagination/count, rồi frontend hiển thị cùng phần trăm được suy ra từ giá. Không bỏ expiry của deal riêng để làm storefront hiện sản phẩm.
- Checkout vẫn tính tiền từ `product.price` rồi mới áp coupon; thay đổi Flash Sale không tự sửa giá sản phẩm hay phép tính checkout. Cần đảm bảo crawler/import đã ghi `price` là giá bán thực tế nếu đó là giá khách phải trả.
- Frontend `npm run typecheck`, `git diff --check` và `node --check` backend/test đạt. Backend product test chưa chạy được vì môi trường thiếu `dotenv`; không cài dependency và không chạy `npm run build`.

### Thiết lập môi trường và phạm vi quyền thao tác

- Backend local nạp cấu hình từ `.env`; seed log xác nhận biến môi trường đã được nạp. Frontend có thể cần `NEXT_PUBLIC_API_BASE_URL` để trỏ API tới backend đang chạy thay vì URL mặc định.
- Trước lệnh đọc/ghi MongoDB, xác nhận `MONGO_URI` trỏ đúng database local/dev. Không chép URI, password, token, API key hoặc giá trị của biến môi trường vào Markdown, log chia sẻ hay lệnh minh họa; chỉ ghi tên biến hoặc dùng placeholder.
- Người dùng đã cho phép dùng cấu hình môi trường, MongoDB, terminal và PowerShell cho các bước kiểm tra/sửa dữ liệu trong phạm vi công việc này. Do dữ liệu và `.env` nằm trên máy Windows local, một số thao tác không truy cập được từ môi trường assistant; khi đó người dùng chạy lệnh PowerShell cục bộ và gửi lại output.
- Quyền này không bao gồm xóa database, chạy `npm run clear`, thay đổi dữ liệu rộng ngoài mục tiêu, hoặc vượt qua giới hạn ACL. Xác nhận riêng trước thao tác phá hủy hoặc có phạm vi lớn; quyền truy cập thực tế phụ thuộc ACL của môi trường.

### Bảo mật env và áp dụng cấu hình

- `process.env` không phải file hay kho lưu trữ; đó là các biến môi trường mà tiến trình Node.js đang chạy đọc được. Local thường nạp `.env` bằng `dotenv` trong `online-store-backend/src/app.js`; production thường nhận biến từ cấu hình Secrets/Environment của nền tảng deploy.
- Muốn giao diện đọc cấu hình không bắt buộc phải đưa env vào DB: backend có thể đọc `process.env` rồi trả dữ liệu đã allowlist qua API Super Admin. Tuy nhiên, trả secret qua API nghĩa là plaintext đã tới trình duyệt; input `type="password"` hoặc nút mắt chỉ che hiển thị, không bảo vệ khỏi Network/DevTools. Ưu tiên API chỉ trả giá trị không nhạy cảm và trạng thái `configured` cho secret.
- Gán `process.env.KEY` chỉ thay đổi bộ nhớ tiến trình hiện tại, không lưu bền. Sửa `.env` cũng không tự cập nhật tiến trình đang chạy; cần restart và có thể cần khởi tạo lại các service/client đang giữ cấu hình cũ.
- Nếu cần chỉnh secret qua giao diện mà không đưa vào DB, cần tích hợp API quản lý biến môi trường/secrets của nền tảng deploy với quyền tối thiểu và redeploy. Nếu lưu cấu hình trong DB thì secret phải mã hóa bằng KMS/key được giữ ngoài DB; không lưu plaintext hoặc lưu key mã hóa cạnh ciphertext.
- Không gọi `npm run tunnel` như lệnh redeploy: script chỉ chạy `cloudflared tunnel run`. Không dùng `src/scripts/deploy-seed.js` cho thao tác cấu hình vì script còn dừng API và chạy seed dữ liệu.
- Nút áp dụng/restart cần job nền do orchestrator/process manager quản lý, tách adapter restart backend khỏi adapter Tunnel; không chạy command, path hay service name tùy ý từ request. Xác nhận đúng service và port, không kill tiến trình chỉ dựa vào port; health check phải nhắm đúng backend mới và Tunnel origin.
- Không ghi giá trị env, token hoặc secret vào nhật ký Markdown, log, audit trail, lỗi API hay frontend state.

### Cloudflared tunnel

- Chẩn đoán `spawn UNKNOWN` là do `cloudflared.exe` trong thư mục làm việc thực chất là Git LFS pointer dạng văn bản, không phải file thực thi.
- Người dùng đã tải binary Windows chính thức thay thế. Chưa có kết quả `--version` hoặc xác nhận `npm run tunnel` chạy thành công, nên chưa ghi nhận tunnel đã được khắc phục hoàn toàn.

### Sửa dữ liệu mô tả sản phẩm scrape

- Không coi JSON scrape, document Product trong MongoDB, ProductCatalogTranslationCache và LiveTranslationCache là cùng một bản dữ liệu. Trước khi sửa, cần đối chiếu đúng sản phẩm bằng cả `sku` và `sourceProductId`, rồi đọc riêng `description`, `technicalDescription`, `specs` và bản dịch.
- Schema lưu specs có thể dùng key chuẩn hóa như `connection`, trong khi dữ liệu crawler dùng nhãn tiếng Việt như `Phương thức kết nối`; không giả định key/value giữa hai nguồn giống nhau. `description` và `technicalDescription` cũng là hai trường riêng.
- Product pipeline có thể loại sản phẩm trước upsert nếu thiếu ảnh main/gallery đã chuẩn bị, kể cả khi mục tiêu chỉ là sửa văn bản. Không bỏ qua validation ảnh hoặc chạy seed toàn bộ để ép cập nhật một bản ghi; dùng cập nhật đúng một document sau preview và giữ nguyên các field ảnh.
- Dry-run có thể kết thúc exit code 0 dù `read: 0`, `invalid: 1` hoặc `ready to import: 0`. Luôn đọc số lượng và lỗi validation trong log; không xem thông báo hoàn tất chung là bằng chứng đã import.
- Khi dùng PowerShell, kiểm tra shape ngay sau `ConvertFrom-Json`. Root JSON dạng array, property access trên array có thể trả các property từ nhiều item; khi tạo JSON tạm một sản phẩm, xác minh lại array/count và SKU trước khi đưa vào importer.
- Khi pipe JavaScript chứa tiếng Việt từ Windows PowerShell sang `node -`, code page có thể làm hỏng ký tự. Dùng escape Unicode cho literal trong script hoặc giữ nội dung UTF-8 trong file; không nới guard dữ liệu chỉ để vượt lỗi encoding.
- Sửa nguồn sản phẩm phải đồng bộ trạng thái bản dịch: đánh dấu machine-managed translations `needs_retranslate`, giữ các field dịch thủ công, và đặt storefront readiness về chưa xác nhận. Không tự đánh dấu bản dịch mới là approved.
- Trong sự cố BlackShark V2 X, seed preview bị chặn bởi lỗi asset nên không ghi Product. Người dùng sau đó chạy local transaction có preview/đối chiếu SKU, cập nhật đúng document và nhận output báo hoàn tất; phiên này không xác nhận lại document bằng một lượt đọc độc lập sau transaction. Không ghi giá trị bí mật hoặc URI vào báo cáo.

## Những việc còn chưa xác nhận tại thời điểm ghi nhật ký

- Chưa xác nhận quota Neurons còn lại của các tài khoản Cloudflare; trạng thái token/API không thay thế được kiểm tra usage.
- Report seed ngày 2026-10-15 là từ môi trường Windows local; chưa xác nhận `MONGO_URI` của lượt đó trỏ tới cùng database mà preview hiện tại sử dụng.
- Chưa khôi phục hoặc xác minh upstream backend trả API Categories/products thành công sau lỗi Cloudflare 530/1033; vì vậy chưa xác nhận lại sản phẩm trên `/products/headphones` sau seed.
- Trước lượt seed ngày 2026-10-15, storefront readiness từng được báo cáo là 2/588 ready. Report seed mới ghi 0/604 ready và 604/604 not ready do bỏ dịch; con số này thuộc database của lượt chạy local và không xác nhận readiness ở preview. Revalidation không giải quyết nội dung thiếu hoặc bản dịch cần dịch lại; chưa chạy retranslate hàng loạt.
- Các URL ảnh mô tả Razer trả 404 vẫn cần được thay bằng file/URL nguồn còn tồn tại nếu muốn hiển thị lại các ảnh đó.
- Chưa xác nhận tunnel hoạt động sau khi tải binary cloudflared.
- Chưa thực hiện upload logo thương hiệu lên R2 hoặc cập nhật dữ liệu thương hiệu.
- Chưa xác nhận giới hạn `R2_MAX_UPLOAD_COUNT` đã được thay đổi.
- Chưa có ảnh chụp xác nhận trực quan cuối cùng cho các thay đổi responsive.

## Snapshot kiểm thử import ảnh (ngày không ghi trong ghi chú nguồn)

Lần chạy `npm test` trên bản tải về ghi nhận 69 test pass; các vấn đề còn lại tập trung ở các file sau. Đây là snapshot cũ, không xác nhận toàn bộ suite đã chạy lại sau sửa đổi.

- `translation-migration-smoke.test.js` cần database test đã migrate và TTL index vật lý; test chỉ chạy khi bật `RUN_TRANSLATION_MIGRATION_SMOKE_TESTS=true` cùng `TEST_MONGO_URI`. Không dùng database shared/production.
- `export-job-service.test.js` có assertion tên file asset cũ; kỳ vọng được cập nhật theo `product-id-main-0.jpg` và `descriptionImages: []`.
- `translation-helper.test.js` dùng source hash fixture cũ sau khi đổi description/specs; fixture được đồng bộ.
- `import-file-validator.test.js` có assertion/fixture không khớp contract. Test ảnh xác nhận lỗi main/gallery là fatal, còn lỗi toàn bộ ảnh mô tả không chặn sản phẩm.
- Không chạy lại toàn bộ suite sau các cập nhật được ghi ở snapshot này. Không chạy migration, seed hoặc `npm run clear` chỉ để làm test xanh.

## Cập nhật phiên dịch sản phẩm — 2026-10-21

- Nhật ký chi tiết về retry/backlog, approval/toast, hai sản phẩm Razer, optional alt ảnh mô tả và tái dịch 8 locale được ghi tại [TRANSLATION_SESSION_ISSUES_2026-10-21.md](TRANSLATION_SESSION_ISSUES_2026-10-21.md).
- Đã sửa retry mixed-language để nêu phrase/token cụ thể; nút “Dịch lại” xử lý tuần tự toàn bộ locale đích, dừng an toàn khi lỗi; assistant approval vẫn tách biệt với auto-validation.
- Alt `null`, `0` và `"0"` được xem là không có nội dung ở luồng dịch/hash/import; UI không hiện mục ảnh mô tả nếu không có alt thực chất.
- Regression tests mục tiêu, frontend typecheck, JSON locale và dev compilation đã pass. Không chạy `npm run build`; chưa chạy lại dịch thật 8 locale hoặc readiness report toàn catalog.

### Phân loại review và trang quản trị review

- **Vấn đề:** 604 document trong collection `reviews` có `user` không khớp với bất kỳ document `User` nào. Vì MongoDB không tự thực thi quan hệ tham chiếu, các ID này không chứng minh review được tạo bởi khách hàng hợp lệ; đồng thời cách nhận diện testimonial dựa trên thông tin user khiến review mẫu và review khách hàng bị trộn lẫn.
- Người dùng đã kiểm tra bằng MONGOSH và đặt `user` của 604 document mồ côi thành `null`. Sau đó, theo xác nhận đã có backup, migration `online-store-backend/src/scripts/migrate-review-kinds.js` được chạy để phân loại review mẫu theo chữ ký `(name, comment)` khớp dữ liệu seeder; các legacy review không khớp được gán `customer_review`. Migration có dry-run mặc định và yêu cầu cờ xác nhận riêng khi áp dụng.
- **Cách giải quyết:** thêm discriminator `kind: 'customer_review' | 'testimonial'` trong cùng collection `reviews`. Review khách chỉ được tạo qua luồng người dùng đã đăng nhập và gắn với user/product; admin không thể tạo review thay khách, nhưng có thể kiểm duyệt nội dung review hiện có. Admin có thể tạo và CRUD testimonial mẫu.
- Thêm trang `/admin/reviews` với hai mục riêng cho review khách và testimonial mẫu; hỗ trợ tìm kiếm, lọc trạng thái, sửa, bật/tắt hiển thị, xóa mềm và khôi phục. API quản trị được bảo vệ bằng quyền admin và giao diện dùng quyền `manage:reviews`.
- Storefront chỉ lấy testimonial đang bật, chưa xóa mềm. `Product.rating`, `Product.numReviews` và `Product.reviews` chỉ được tính từ customer review đang bật, chưa xóa mềm; testimonial không làm thay đổi điểm đánh giá sản phẩm.
- Seeder testimonial được đổi sang upsert, không còn cần tạo User giả hoặc xóa toàn bộ reviews trước khi seed; các `_id` testimonial cũ được giữ lại.
- Migration đã được áp dụng và kiểm tra lại: các review legacy được phân loại là testimonial với `user: null`; tại thời điểm kiểm tra chưa có customer review đang hoạt động được liên kết với User. Vì vậy rating/count sản phẩm được tính từ customer reviews là 0 cho tới khi có khách gửi review thật.
- Frontend typecheck, test seeder, test tạo/liệt kê customer review, `node --check` backend và `git diff --check` đã đạt. Chưa kiểm thử CRUD trực tiếp trên trình duyệt với tài khoản admin: đường dẫn `/admin/reviews` chuyển về `/login` khi preview chưa có phiên đăng nhập admin.

## Phạm vi an toàn

- Không ghi token, API key hoặc giá trị bí mật vào tài liệu này.
- Không chạy `npm run clear`.
- Không chạy `npm run build`.
- Các nhận định về quota và số lượng bản dịch là snapshot theo log đã xem; không coi số liệu ước tính là kết quả đo hoặc trạng thái hiện hành.
- Với quy trình thao tác hiện hành, dùng tài liệu chuyên đề ở đầu file thay vì sao chép lệnh/quy trình vào nhật ký này.
