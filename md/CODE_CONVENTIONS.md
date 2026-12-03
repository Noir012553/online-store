# Quy ước code cho Online Store

Tài liệu này thống nhất các quy tắc comment, đặt tên và chất lượng code cho frontend Next.js/React và backend Node.js/Express. Mục tiêu là code dễ đọc, an toàn và dễ sửa; không bắt buộc mọi module dùng cùng một mô hình lập trình.

Khi làm việc với code cũ, ưu tiên quy ước nhất quán trong thư mục và module đang sửa. Áp dụng chuẩn mới cho code mới; chỉ đổi tên hoặc tái cấu trúc code cũ khi có lý do rõ ràng và có thể cập nhật, kiểm tra đầy đủ các nơi tham chiếu.

## 1. Nguyên tắc nền tảng

- Ưu tiên tính đúng đắn, bảo mật và dễ hiểu trước sự ngắn gọn hoặc tính tổng quát.
- **KISS**: chọn giải pháp đơn giản nhất đáp ứng yêu cầu hiện tại.
- **YAGNI**: không thêm abstraction, option hay cơ chế dự phòng cho nhu cầu chưa tồn tại.
- **DRY**: tránh sao chép logic nghiệp vụ; không gom các đoạn code chỉ giống hình thức nhưng khác ý nghĩa thành abstraction khó hiểu.
- Mỗi thay đổi nên tập trung vào phạm vi yêu cầu; không kết hợp chỉnh sửa không liên quan.
- Đặt tên để người đọc hiểu mục đích mà không cần comment lặp lại nội dung code.
- Tôn trọng quy ước sẵn có của framework, repository và module.

## 2. Comment và tài liệu trong code

### 2.1. Khi nào cần comment

Chỉ thêm comment khi code không tự thể hiện đầy đủ một thông tin quan trọng, ví dụ:

- Lý do của một quyết định không hiển nhiên.
- Ràng buộc nghiệp vụ hoặc invariant phải được giữ.
- Workaround cho lỗi/thư viện/môi trường cụ thể.
- Cảnh báo về thứ tự xử lý hoặc side effect có thể gây lỗi nếu thay đổi.
- Contract của hàm public mà tên và type chưa diễn đạt đủ.

```ts
// Kiểm tra quyền sở hữu trước khi lấy thông tin khách hàng liên quan.
const order = await getOrderForCustomer(orderId, customerId);
```

Comment nên giải thích **vì sao**, không chép lại **đang làm gì**:

```ts
// Không nên: Lấy khách hàng theo ID.
const customer = await getCustomerById(customerId);
```

Nếu comment chỉ tồn tại vì tên biến hoặc cấu trúc code khó hiểu, hãy cân nhắc đổi tên hoặc đơn giản hóa code trước.

### 2.2. Cách viết

- Comment trong source code viết bằng tiếng Việt; giữ nguyên identifier và thuật ngữ kỹ thuật cần thiết. Tài liệu kỹ thuật hoặc hướng dẫn người dùng có thể dùng ngôn ngữ phù hợp với đối tượng đọc.
- Viết ngắn, cụ thể, đặt sát đoạn code liên quan; cập nhật hoặc xóa comment khi hành vi code thay đổi.
- Dùng `//` cho ghi chú ngắn. Dùng `/** ... */` cho JSDoc khi hàm/type public cần mô tả contract, tham số, kết quả hoặc lỗi có thể phát sinh.
- Không bắt buộc JSDoc cho mọi hàm nội bộ có tên và type rõ nghĩa.
- Không để code cũ bị comment-out. Xóa code không dùng và dùng Git để xem lịch sử.
- Không ghi secret, token, dữ liệu cá nhân hoặc thông tin vận hành nhạy cảm vào comment.

### 2.3. TODO và workaround

- Không thêm `TODO` chung chung như `TODO: fix later`.
- TODO phải nêu việc cần làm và mã issue/task hoặc người/nhóm chịu trách nhiệm nếu đã có.
- Với workaround, ghi rõ nguyên nhân và điều kiện để có thể gỡ bỏ; không ghi thời hạn giả định.

```ts
// TODO(TEAM-123): Xóa ánh xạ tương thích sau khi ngừng hỗ trợ các client cũ.
```

## 3. Quy tắc đặt tên

Dùng tên tiếng Anh, có ý nghĩa nghiệp vụ, dễ tìm kiếm và nhất quán trong cùng một module. Tránh viết tắt tự tạo, tên một ký tự ngoài biến lặp ngắn, và các tên chung như `data`, `value`, `item`, `result` khi có thể dùng tên cụ thể hơn.

| Thành phần | Quy ước | Ví dụ |
|---|---|---|
| Biến, tham số, hàm | `camelCase` | `orderTotal`, `calculateShippingFee()` |
| React component, class, type/interface | `PascalCase` | `ProductCard`, `PaymentResult` |
| Props type của component | `PascalCase` + `Props` | `ProductCardProps` |
| Custom hook | `use` + `PascalCase` | `useCart()`, `useProductSearch()` |
| Hằng số cấu hình cố định ở module/toàn app | `UPPER_SNAKE_CASE` | `DEFAULT_PAGE_SIZE` |
| Biến môi trường | `UPPER_SNAKE_CASE` | `JWT_ACCESS_SECRET` |
| Boolean | Dùng `is`, `has`, `can`, `should` khi phù hợp | `isLoading`, `hasAddress`, `canEditOrder` |
| Handler xử lý sự kiện | Bắt đầu bằng `handle` | `handleSubmit`, `handleQuantityChange` |
| Callback prop | Bắt đầu bằng `on` | `onSubmit`, `onQuantityChange` |
| Identifier | Dùng hậu tố `Id` | `userId`, `orderId` |

### 3.1. Hàm và giá trị trả về

- Tên hàm bắt đầu bằng động từ và mô tả hành động: `createOrder`, `updateProfile`, `validateCoupon`.
- Hàm trả về boolean nên có tên dạng câu hỏi: `isOrderEditable`, `hasValidAccessToken`.
- Dùng `get` cho thao tác đọc khi cần phân biệt với thao tác ghi; dùng `find` khi việc không tìm thấy là kết quả hợp lệ theo ngữ nghĩa hiện có.
- Tránh các tên không mô tả kết quả như `processData`, `doAction`, `handleClick2`.
- Dùng `async`/`await` rõ ràng; tên hàm async không cần thêm hậu tố `Async` trừ khi cần phân biệt với API đồng bộ cùng tên.

### 3.2. Hằng số, enum và mã lỗi

- Dùng `UPPER_SNAKE_CASE` cho giá trị cố định có ý nghĩa cấu hình hoặc dùng lại ở nhiều nơi; giá trị cục bộ thông thường vẫn dùng `camelCase`.
- Không biến mọi biến `const` thành tên in hoa. `const selectedProduct = ...` vẫn là biến `camelCase`.
- Giá trị trạng thái/API cần ổn định và có kiểu rõ ràng; không tự thay đổi chuỗi đang là contract với frontend, backend hoặc hệ thống bên ngoài.
- Mã lỗi công khai phải nhất quán với format đang dùng trong module, không tạo nhiều mã khác nhau cho cùng một lỗi.

### 3.3. File, component và route

- Component React dùng tên `PascalCase`, ví dụ `ProductCard.tsx`.
- Custom hook bắt đầu bằng `use`, ví dụ `useCart.ts`.
- Module thông thường có thể dùng `camelCase` theo pattern đang có trong thư mục; không đổi hàng loạt tên file cũ chỉ để áp dụng một style mới.
- Tuân thủ tên file/route mà Next.js yêu cầu. Không đổi tên route hoặc public API nếu việc đó làm thay đổi URL hoặc contract đang được sử dụng.
- Tên file nên phản ánh nội dung chính, tránh các tên không cụ thể như `helpers2.ts` hoặc `misc.ts` nếu module có thể được chia theo trách nhiệm thực tế.

## 4. OOP, SOLID và cách tổ chức logic

### 4.1. Không ép mọi code vào OOP

React/Next.js thường phù hợp với function component, hook và hàm thuần; Node.js có thể dùng hàm, module hoặc class tùy nhu cầu. Chỉ dùng class khi cần đối tượng có trạng thái/vòng đời riêng, đóng gói invariant hoặc triển khai interface/adapter có ý nghĩa. Không tạo class chỉ để bọc một hàm đơn giản.

Ưu tiên composition và hàm nhỏ trước kế thừa. Dùng kế thừa khi thật sự có quan hệ “is-a” và hành vi thay thế được; không dùng chỉ để chia sẻ vài dòng code.

### 4.2. Áp dụng SOLID vừa đủ

- **SRP**: một module/hàm nên có một trách nhiệm chính và một lý do chính để thay đổi.
- **OCP**: mở rộng qua abstraction khi có nhiều biến thể thực tế, chẳng hạn adapter cho nhiều provider; không tạo plugin system trước khi cần.
- **LSP**: implementation thay thế phải giữ đúng contract của type/interface.
- **ISP**: interface nhỏ, phục vụ nhu cầu cụ thể; tránh một interface lớn buộc caller phụ thuộc vào phương thức không dùng.
- **DIP**: đảo chiều phụ thuộc khi giúp kiểm thử hoặc thay implementation; không cần thêm container/dependency injection framework cho module đơn giản.

### 4.3. Ranh giới frontend/backend

- Frontend page/route điều phối dữ liệu và trạng thái của trang; component tập trung render và tương tác; custom hook dùng cho logic stateful cần tái sử dụng.
- Giữ state gần nơi sử dụng nhất có thể. Chỉ đưa state lên context/store khi nhiều khu vực thực sự cần chia sẻ.
- Gom phần gọi API theo pattern của dự án; component không tự xây dựng URL/auth/header lặp lại nếu API client đã cung cấp chức năng đó.
- Backend routes khai báo endpoint và middleware; middleware xử lý concern dùng chung; controller điều phối request/response; service giữ nghiệp vụ; model giữ schema và truy cập dữ liệu qua Mongoose.
- Không bắt buộc thêm repository layer nếu model/service hiện tại đã đủ rõ và không có lợi ích cụ thể.
- Không để controller phình to thành nơi chứa toàn bộ nghiệp vụ; cũng không tách thành nhiều lớp trung gian chỉ chuyển tiếp lời gọi.

## 5. Độ tin cậy, validation và bảo mật

- Validate dữ liệu tại ranh giới tin cậy: request từ client, webhook, file upload, biến môi trường và response từ dịch vụ bên ngoài.
- Không lặp validation không cần thiết ở mọi lớp nếu dữ liệu đã được xác thực và không thay đổi; vẫn giữ kiểm tra nghiệp vụ tại nơi quyết định nghiệp vụ.
- Không tin dữ liệu giá, quyền hạn, trạng thái thanh toán hoặc quyền sở hữu do client gửi lên; backend phải xác minh trước khi ghi dữ liệu hoặc thực hiện hành động nhạy cảm.
- Dùng truy vấn/serializer an toàn và tránh đưa stack trace, secret, token hoặc dữ liệu cá nhân vào response/log.
- Không bắt lỗi rồi bỏ qua im lặng. Chỉ bắt lỗi khi có thể xử lý, bổ sung ngữ cảnh an toàn, chuyển đổi lỗi hoặc trả trạng thái phù hợp; giữ nguyên nguyên nhân cần thiết cho log nội bộ.
- Không hiển thị trực tiếp HTML chưa được sanitize từ nội dung bên ngoài.
- Mọi thao tác thanh toán, phân quyền, upload và thay đổi dữ liệu quan trọng phải được kiểm tra ở backend, không dựa vào việc ẩn nút ở frontend.

## 6. Khả năng kiểm thử và bảo trì

- Tách nghiệp vụ khỏi I/O khi việc đó giúp kiểm thử dễ hơn; không mock mọi thứ nếu test có thể xác minh hành vi thực tế một cách ổn định.
- Test tên theo hành vi và điều kiện, không theo chi tiết triển khai: `creates an order when the cart is valid`.
- Với thay đổi có rủi ro, kiểm tra ít nhất trường hợp thành công, input không hợp lệ và lỗi từ dependency liên quan.
- Tránh test phụ thuộc thứ tự chạy, thời gian thực, dữ liệu production hoặc service bên ngoài không được kiểm soát.
- Giữ code dễ quan sát: lỗi phải có context hữu ích nhưng không ghi dữ liệu nhạy cảm; không thêm log tạm thời vào production path.
- Khi sửa bug, thêm hoặc cập nhật regression test nếu có thể tái hiện bug tự động.

## 7. Frontend và UI

- Giữ semantic HTML, keyboard navigation, label cho input và focus state dễ nhìn.
- Thiết kế responsive theo mobile-first và tôn trọng `prefers-reduced-motion` khi có animation.
- Kiểm tra loading, empty, error và success state cho các luồng bất đồng bộ quan trọng.
- Không lưu secret trong biến `NEXT_PUBLIC_*`; biến có tiền tố này được đưa vào bundle phía client.
- Tuân theo quy tắc CSS chi tiết tại [`FRONTEND_CSS_CONVENTIONS.md`](./FRONTEND_CSS_CONVENTIONS.md).

## 8. Khi thêm hoặc sửa code

1. Đọc pattern trong file/thư mục liên quan trước khi chọn cách tổ chức.
2. Chọn tên diễn đạt mục đích, không thêm comment lặp lại code.
3. Giữ diff tập trung; tránh refactor ngoài phạm vi yêu cầu.
4. Kiểm tra contract ở frontend/backend và các nhánh lỗi có liên quan.
5. Chạy typecheck, test hoặc build phù hợp với phần đã sửa; kiểm tra UI trên preview khi thay đổi giao diện.
6. Cập nhật comment/test/tài liệu nếu hành vi hoặc contract thay đổi.

## Tóm tắt

- Tên rõ ràng trước, comment giải thích lý do và ràng buộc sau.
- Dùng camelCase cho identifier thông thường, PascalCase cho type/component/class, UPPER_SNAKE_CASE cho hằng số cấu hình và biến môi trường.
- OOP/SOLID là công cụ, không phải yêu cầu biến mọi hàm thành class.
- Ưu tiên đơn giản, validate ở ranh giới, xác minh bảo mật ở backend, và kiểm tra hành vi quan trọng bằng test.
- Với code cũ, giữ pattern cục bộ trừ khi có lý do rõ ràng để thay đổi.

## Ghi nhận phạm vi chuẩn hóa comment

Comment trong backend và frontend đã được rà soát và chuẩn hóa theo các nguyên tắc trên tại các file sau:

- **Thanh toán:** `online-store-backend/src/services/paymentService.js`, `online-store-backend/src/adapters/payment/VnpayAdapter.js`.
- **Middleware, khách hàng và địa chỉ:** `online-store-backend/src/middleware/rateLimitMiddleware.js`, `online-store-backend/src/middleware/authMiddleware.js`, `online-store-backend/src/models/Customer.js`, `online-store-backend/src/seeds/addressSeeder.js`.
- **Giao nhận GHN:** `online-store-backend/src/services/ghnService.js`, `online-store-backend/src/controllers/shipmentController.js`, `online-store-backend/src/controllers/shippingProviderController.js`, `online-store-backend/src/routes/shipmentRoutes.js`.
- **Sản phẩm và dịch thuật:** `online-store-backend/src/utils/translationValidator.js`, `online-store-backend/src/utils/productImportValidator.js`, `online-store-backend/src/utils/specNormalizer.js`, `online-store-backend/src/services/translationSeederService.js`, `online-store-backend/src/services/translationHelper.js`, `online-store-backend/src/services/translationSeederHelper.js`.
- **Đơn hàng và xác thực:** `online-store-backend/src/controllers/orderController.js`, `online-store-backend/src/controllers/customerController.js`, `online-store-backend/src/services/orderCustomerRepairService.js`, `online-store-backend/src/controllers/userController.js`, `online-store-backend/src/utils/generateToken.js`, `online-store-backend/src/routes/orderRoutes.js`, `online-store-backend/src/routes/userRoutes.js`.
- **Email và chỉ mục đa ngôn ngữ:** `online-store-backend/src/services/emailService.js`, `online-store-backend/scripts/setup-i18n-indexes.js`.
- **Cache, middleware lỗi và blacklist token:** `online-store-backend/src/utils/cacheUtils.js`, `online-store-backend/src/middleware/errorMiddleware.js`, `online-store-backend/src/models/TokenBlacklist.js`.
- **Ngôn ngữ và validation:** `online-store-backend/src/config/languageInventory.js`, `online-store-backend/src/middleware/languageMiddleware.js`, `online-store-backend/src/middleware/validationMiddleware.js`.
- **Kiểm tra dịch thuật, dọn file và tài liệu API:** `online-store-backend/src/config/translationValidation.js`, `online-store-backend/src/config/swagger.js`, `online-store-backend/src/utils/fileCleanup.js`, `online-store-backend/src/utils/jsonFlattener.js`.
- **Tải lên và xác thực file:** `online-store-backend/src/utils/fileUtils.js`.
- **Thanh toán:** `online-store-backend/src/controllers/paymentController.js`, `online-store-backend/src/routes/paymentRoutes.js`.
- **Dịch thuật:** `online-store-backend/src/services/productCatalogRetranslationService.js`, `online-store-backend/src/services/translationShadowWriteService.js`.
- **Báo cáo dịch thuật:** `online-store-backend/src/utils/translationReporter.js`.
- **Tiền tệ:** `online-store-backend/src/models/Currency.js`, `online-store-backend/src/services/currencyService.js`.
- **Đăng ký bản tin và nhật ký dịch thuật:** `online-store-backend/src/models/Newsletter.js`, `online-store-backend/src/models/TranslationAuditLog.js`.
- **Nhập dữ liệu:** `online-store-backend/src/utils/importAdapters/ImportAdapterManager.js`, `online-store-backend/src/utils/importAdapters/CSVAdapter.js`, `online-store-backend/src/utils/importAdapters/BaseImportAdapter.js`, `online-store-backend/src/utils/importAdapters/JSONAdapter.js`.
- **Giao dịch thanh toán:** `online-store-backend/src/models/Payment.js`.
- **Đăng ký bản tin:** `online-store-backend/src/controllers/newsletterController.js`, `online-store-backend/src/routes/newsletterRoutes.js`.
- **Người dùng:** `online-store-backend/src/models/User.js`.
- **Đơn hàng:** `online-store-backend/src/models/Order.js`.
- **Cache bản dịch nội dung người dùng:** `online-store-backend/src/models/UserContentTranslationCache.js`.
- **Đánh giá sản phẩm:** `online-store-backend/src/models/Review.js`, `online-store-backend/src/controllers/reviewController.js`.
- **Mô tả sản phẩm:** `online-store-frontend/src/components/ProductDescriptionFormatter.tsx`.
- **Biểu đồ:** `online-store-frontend/src/components/ui/chart.tsx`.
- **Cấu hình Next.js:** `online-store-frontend/next.config.ts`.
- **Trang chủ:** `online-store-frontend/src/components/HomeContent.tsx`.
- **Khóa idempotency:** `online-store-frontend/src/lib/idempotencyKey.ts`.
- **Nút phân quyền:** `online-store-frontend/src/components/admin/PermissionRequiredButton.tsx`.
- **Tải namespace:** `online-store-frontend/src/hooks/useNamespaceLoader.tsx`.
- **Xác nhận đơn hàng:** `online-store-frontend/src/pages/order-confirmation.tsx`.
- **API client:** `online-store-frontend/src/lib/api.ts`.
- **Metadata trang quản trị:** `online-store-frontend/src/components/admin/withAdminLayout.tsx`.
- **Thành công đơn hàng:** `online-store-frontend/src/pages/order-success.tsx`.
- **Dịch vụ tiền tệ:** `online-store-frontend/src/lib/services/currencyService.ts`.
- **Dịch thuật động:** `online-store-frontend/src/pages/admin/translationsDynamic.tsx`.
- **Adapter dữ liệu:** `online-store-frontend/src/lib/adapters.ts`.
- **Áp dụng bản dịch:** `online-store-frontend/src/lib/translationHelper.ts`.
- **Cấu hình backend:** `online-store-frontend/src/config.ts`.
- **Xác thực người dùng:** `online-store-frontend/src/lib/context/AuthContext.tsx`.
- **Thanh toán checkout:** `online-store-frontend/src/context/CheckoutContext.tsx`.
- **Khởi tạo ứng dụng:** `online-store-frontend/src/pages/_app.tsx`.
- **Dữ liệu sản phẩm:** `online-store-frontend/src/lib/data.ts`.
- **Dashboard quản trị:** `online-store-frontend/src/pages/admin/dashboard.tsx`.
- **Kiểu đa ngôn ngữ:** `online-store-frontend/src/lib/i18n/types.ts`.
- **Dịch vụ bản dịch:** `online-store-frontend/src/lib/translationService.ts`.
- **Socket:** `online-store-frontend/src/lib/socket.ts`.
- **Ngày giờ:** `online-store-backend/src/utils/dateUtils.js`.
- **Nhật ký chất lượng dịch:** `online-store-backend/src/models/TranslationQualityLog.js`.
- **Cache danh mục dịch:** `online-store-backend/src/models/ProductCatalogTranslationCache.js`.
- **Banner:** `online-store-frontend/src/components/BannerSlot.tsx`.
- **Quản lý bản dịch:** `online-store-frontend/src/components/admin/TranslationManagementPage.tsx`.
- **Socket và khởi tạo GHN:** `online-store-backend/src/socket/socketHandler.js`, `online-store-backend/src/seeds/ghnSeeder.js`.
- **Ngôn ngữ và phân tích:** `online-store-backend/src/controllers/languageController.js`, `online-store-backend/src/controllers/analyticsController.js`, `online-store-backend/src/routes/languageRoutes.js`, `online-store-backend/src/routes/analyticsRoutes.js`.
- **Blacklist token:** `online-store-backend/src/utils/tokenBlacklist.js`.
- **Timeout thao tác cơ sở dữ liệu:** `online-store-backend/src/utils/mongooseUtils.js`.
- **Schema danh mục:** `online-store-backend/src/models/Category.js`.
- **Schema tỷ giá:** `online-store-backend/src/models/ExchangeRate.js`.
- **Schema nhà vận chuyển:** `online-store-backend/src/models/ShippingProvider.js`.
- **Schema địa chỉ:** `online-store-backend/src/models/Address.js`.
- **Schema sản phẩm:** `online-store-backend/src/models/Product.js`.
- **Schema bản dịch tĩnh:** `online-store-backend/src/models/StaticTranslation.js`.
- **Cache bản dịch trực tiếp:** `online-store-backend/src/models/LiveTranslationCache.js`.
- **Lịch sử tỷ giá:** `online-store-backend/src/models/ExchangeRateHistory.js`.
- **Schema coupon:** `online-store-backend/src/models/Coupon.js`.
- **Trạng thái seed:** `online-store-backend/src/models/SeedStatus.js`.
- **Cache dịch danh mục:** `online-store-backend/src/models/CategoryCatalogTranslationCache.js`.
- **Bản dịch banner:** `online-store-backend/src/models/BannerTranslation.js`.
- **Banner backend:** `online-store-backend/src/controllers/bannerController.js`, `online-store-backend/src/routes/bannerRoutes.js`.
- **Registry seed:** `online-store-backend/src/seeds/seedRegistry.js`.
- **Seed bản dịch thông số:** `online-store-backend/src/seeds/specTranslationSeeder.js`.
- **Seed lịch sử tỷ giá:** `online-store-backend/src/seeds/exchangeRateHistorySeeder.js`.
- **Seed tiền tệ, ngôn ngữ và nhà vận chuyển:** `online-store-backend/src/seeds/currencySeeder.js`, `online-store-backend/src/seeds/languageSeeder.js`, `online-store-backend/src/seeds/shippingProviderSeeder.js`.
- **Seed nhãn banner và testimonial:** `online-store-backend/src/seeds/bannerSlotLabelsSeeder.js`, `online-store-backend/src/seeds/testimonialLabelsSeeder.js`.
- **Seed danh mục và tải bản dịch i18n:** `online-store-backend/src/seeds/categorySeeder.js`, `online-store-backend/src/seeds/i18nOnlySeeder.js`.
- **Seed lại và đồng bộ bản dịch tĩnh:** `online-store-backend/src/seeds/reseedTranslations.js`, `online-store-backend/src/seeds/translationSeeder.js`.
- **Seed mã giảm giá và khách hàng:** `online-store-backend/src/seeds/couponSeeder.js`, `online-store-backend/src/seeds/customerSeeder.js`.
- **Seed người dùng và đánh giá:** `online-store-backend/src/seeds/userSeeder.js`, `online-store-backend/src/seeds/reviewSeeder.js`.
- **Xử lý seed dịch lại:** `online-store-backend/src/seeds/retranslateSeeder.js`.
- **Điều phối các module seed:** `online-store-backend/src/seeds/index.js`.
- **IP client và API dịch thuật:** `online-store-backend/src/utils/getClientIp.js`, `online-store-backend/src/controllers/translationController.js`, `online-store-backend/src/routes/translationRoutes.js`.
- **Registry kiểm thử và gateway thanh toán cơ sở:** `online-store-backend/src/test/test-registry.js`, `online-store-backend/src/adapters/payment/BasePaymentGateway.js`.
- **Kiểm thử dữ liệu di trú bản dịch:** `online-store-backend/src/test/translation-migration-smoke.test.js`.
- **Ghi log seed và tạo token đặt lại mật khẩu:** `online-store-backend/src/utils/seedLogger.js`, `online-store-backend/src/utils/resetTokenGenerator.js`.
- **Chế độ read-only của deployment candidate:** `online-store-backend/src/middleware/deploymentCandidateReadOnly.js`.
- **Adapter nhà vận chuyển:** `online-store-backend/src/adapters/carrierAdapters.js`.
- **Giới hạn tốc độ dịch và lịch tỷ giá:** `online-store-backend/src/services/rateLimitHandler.js`, `online-store-backend/src/services/exchangeRateSchedulerService.js`, `online-store-backend/src/controllers/exchangeRateController.js`, `online-store-backend/src/routes/exchangeRateRoutes.js`.
- **API tiền tệ:** `online-store-backend/src/controllers/currencyController.js`, `online-store-backend/src/routes/currencyRoutes.js`.
- **Nhập và xuất sản phẩm:** `online-store-backend/src/controllers/productImportController.js`.
- **API vận chuyển:** `online-store-backend/src/controllers/shippingController.js`, `online-store-backend/src/routes/shippingRoutes.js`.
- **Nhà vận chuyển:** `online-store-backend/src/controllers/shippingProviderController.js`, `online-store-backend/src/routes/shippingProviderRoutes.js`.
- **API địa chỉ giao hàng:** `online-store-backend/src/controllers/addressController.js`, `online-store-backend/src/routes/addressRoutes.js`.
- **API danh mục và mã giảm giá:** `online-store-backend/src/controllers/categoryController.js`, `online-store-backend/src/controllers/couponController.js`, `online-store-backend/src/routes/categoryRoutes.js`, `online-store-backend/src/routes/couponRoutes.js`.
- **API sản phẩm:** `online-store-backend/src/controllers/productController.js`, `online-store-backend/src/routes/productRoutes.js`.

Phạm vi thực hiện tập trung vào diễn đạt comment/JSDoc bằng tiếng Việt, giữ lại lý do hoặc ràng buộc không hiển nhiên, và bỏ ghi chú lặp lại code hoặc không còn đúng với hành vi. Không chủ đích thay đổi logic nghiệp vụ.

Ở các lần chuẩn hóa tiếp theo, kiểm tra danh sách trên trước và không rà soát hoặc chỉnh lại các file đã ghi nhận. Chỉ mở lại file khi có yêu cầu cụ thể hoặc comment/hành vi liên quan đã thay đổi; sau khi chuẩn hóa file mới, bổ sung file đó vào danh sách để tránh lặp việc.
