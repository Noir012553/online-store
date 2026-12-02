from pathlib import Path
import re

ROOT = Path('/root/app/code/online-store-frontend/src')
EXTS = {'.ts', '.tsx', '.js', '.jsx', '.css', '.scss'}

# Bản dịch cho comment giải thích ràng buộc, contract hoặc workaround quan trọng.
T = {
'Image-only variant: just show image without text, labels, or CTA': 'Biến thể này chỉ hiển thị ảnh, không kèm văn bản, nhãn hoặc lời kêu gọi hành động.',
'Restore filters from localStorage so F5 keeps the selected state': 'Khôi phục bộ lọc từ localStorage để giữ lựa chọn sau khi tải lại trang.',
'Ignore invalid saved state and fall back to defaults': 'Bỏ qua trạng thái đã lưu không hợp lệ để dùng giá trị mặc định.',
'Handle navigation safely after router is ready': 'Chỉ điều hướng sau khi router sẵn sàng để tránh truy cập trạng thái chưa khởi tạo.',
'Detect if hero carousel or footer is visible - hide banners when they are': 'Ẩn banner bên khi carousel hero hoặc footer xuất hiện trong vùng nhìn thấy.',
'Hide banners when 20% of hero/footer is visible': 'Ẩn banner bên khi ít nhất 20% hero hoặc footer xuất hiện trong vùng nhìn thấy.',
'Sticky banner scroll with constraints - confined within content wrapper': 'Giới hạn vị trí cuộn của banner trong khung nội dung.',
"minBannerTopDocument = banner won't go above this distance from page top (px)": 'Giới hạn vị trí trên cùng của banner so với đầu trang, tính bằng pixel.',
'Fetch homepage hero banners and refresh them when admin changes are broadcast.': 'Làm mới banner hero trang chủ khi nhận được thông báo thay đổi từ trang quản trị.',
'Auto-rotate deal carousel slides (paused when quick view is open)': 'Tạm dừng tự chuyển slide ưu đãi khi cửa sổ xem nhanh đang mở.',
'Prevent multiple rapid clicks': 'Ngăn thao tác trùng lặp do nhấn liên tiếp.',
'First try to fetch warranty translations from API': 'Ưu tiên lấy bản dịch thông tin bảo hành từ API.',
'Keep banner content visible when no translation is available.': 'Giữ nội dung banner hiển thị khi chưa có bản dịch.',
'Signed-out visitors are redirected by the admin layout. Access Denied is only for users who are signed in but lack the required role.': 'AdminLayout chuyển hướng khách chưa đăng nhập; trạng thái từ chối chỉ dành cho người đã đăng nhập nhưng không đủ quyền.',
'Signed-out: redirect effect above sends the user to /login. Render nothing meanwhile to avoid flashing Access Denied during logout.': 'Khi chưa đăng nhập, effect phía trên sẽ chuyển hướng tới /login; không render nội dung để tránh nháy thông báo từ chối quyền trong lúc đăng xuất.',
'Signed-in but lacking the role: explain instead of silently redirecting.': 'Người đã đăng nhập nhưng thiếu vai trò cần thiết sẽ nhận thông báo rõ ràng thay vì bị chuyển hướng im lặng.',
'Language configuration - derived from SUPPORTED_LOCALES': 'Cấu hình ngôn ngữ được suy ra từ SUPPORTED_LOCALES.',
'Last-resort safety net: if auth init never completes, bounce to /login instead of hanging on the loading shell.': 'Chuyển hướng dự phòng tới /login nếu khởi tạo xác thực bị treo, tránh kẹt ở màn hình tải.',
'Redirecting to /login (effect above). Render a minimal shell so the page never goes fully blank during the client-side navigation.': 'Trong lúc effect phía trên chuyển hướng tới /login, hiển thị khung tối thiểu để trang không bị trắng khi điều hướng phía client.',
'Only title is required; others are optional': 'Chỉ bắt buộc tiêu đề; các trường còn lại là tùy chọn.',
'Flexible validation: require at least ONE complete language': 'Chỉ cần có ít nhất một ngôn ngữ được điền đầy đủ.',
'Keep the dashboard summary cache separate from its supporting lists.': 'Tách cache phần tổng quan khỏi các danh sách bổ trợ để có thể hiển thị độc lập.',
'Render the summary as soon as the primary dashboard request completes.': 'Hiển thị phần tổng quan ngay khi request dashboard chính hoàn tất, không chờ các danh sách bổ trợ.',
'The Next.js rewrite proxy gives up on a request after ~30s and answers with a plain-text 5xx (no JSON body), which surfaced as "Không thể kiểm tra gói dịch."': 'Proxy rewrite của Next.js hết thời gian chờ sau khoảng 30 giây và trả về lỗi 5xx dạng văn bản thuần, không có JSON.',
'A dry run validates every translated field against the source (~1.2s per record), so a full 51-record file in one request took ~46s. Batches of 10 stay around 14s worst case, and a batch that still times out is halved and retried.': 'Chạy thử kiểm tra từng trường bản dịch với dữ liệu gốc mất khoảng 1,2 giây mỗi bản ghi; chia request thành lô 10 bản ghi và giảm một nửa kích thước lô nếu vẫn timeout.',
'A 5xx/timeout with no JSON body comes from the Next.js -> backend rewrite timing out, not from the file. Retry the same records as smaller batches before reporting a failure.': 'Lỗi 5xx hoặc timeout không có JSON xuất phát từ proxy rewrite Next.js tới backend, không phải từ file dữ liệu; thử lại cùng bản ghi theo các lô nhỏ hơn trước khi báo lỗi.',
'Fetch products with app locale language (left side follows global language)': 'Tải sản phẩm theo ngôn ngữ ứng dụng để phần dữ liệu gốc tuân theo ngôn ngữ chung của giao diện.',
'Only set default provider on initial load (when activeProvider is empty)': 'Chỉ chọn nhà vận chuyển mặc định khi khởi tạo và chưa có lựa chọn hiện tại, tránh ghi đè lựa chọn của người dùng.',
'Payment method must be selected': 'Phải chọn phương thức thanh toán trước khi tiếp tục.',
'percentage of element that needs to be visible to hide banners (0-1)': 'Tỷ lệ phần tử cần xuất hiện trong vùng nhìn thấy để ẩn banner (từ 0 đến 1).',
'Default: 20% of element visible': 'Mặc định: cần hiển thị 20% phần tử.',
'Shared-machine guard: if the previous tab/user logged in but did not log out, the refresh cookie would silently sign the next visitor back in as that account. sessionStorage dies with the tab, so its absence means a NEW browsing session on this device — refuse to auto-restore.': 'Trên máy dùng chung, cookie refresh còn sót có thể đăng nhập nhầm tài khoản của người dùng trước. sessionStorage mất khi đóng tab, nên không có cờ phiên nghĩa là phiên duyệt mới và không được tự khôi phục đăng nhập.',
'(Login always sets the flag, so normal navigation / F5 keeps working.)': 'Đăng nhập sẽ đặt cờ này, vì vậy điều hướng thông thường và tải lại trang vẫn hoạt động.',
'sessionStorage unavailable — fail closed (safer on shared machines)': 'Nếu sessionStorage không khả dụng, từ chối khôi phục phiên để an toàn trên máy dùng chung.',
'revoke the orphaned cookie server-side': 'Thu hồi cookie phiên còn sót ở phía máy chủ.',
'Hard deadline: if refresh/getMe hang (e.g. Atlas connection stalls), fail closed as signed-out instead of leaving the app stuck on "Loading…" forever. getMe gets the remaining budget after refresh.': 'Đặt thời hạn cứng để nếu refresh/getMe bị treo (chẳng hạn kết nối Atlas ngừng phản hồi), ứng dụng chuyển sang trạng thái chưa đăng nhập thay vì kẹt ở màn hình tải; getMe chỉ dùng phần thời gian còn lại sau refresh.',
'Mark this browsing session as active (dies with the tab). Without it, the next visitor on a shared machine would be silently signed in as this account via the leftover refresh cookie.': 'Đánh dấu phiên duyệt hiện tại; nếu thiếu cờ này, người tiếp theo dùng máy có thể bị đăng nhập nhầm bằng cookie refresh còn lại.',
'Start the new session with a clean refresh cooldown (in case a stale 429 block survived in localStorage from before).': 'Xóa thời gian chờ refresh cũ để nó không ảnh hưởng phiên đăng nhập mới.',
'Store access token in Memory (RAM) - XSS Protection': 'Giữ access token trong bộ nhớ thay vì storage phía trình duyệt để hạn chế rủi ro khi xảy ra XSS.',
'SECURE Logout Flow: 1. Call backend API to invalidate refresh token (removes httpOnly cookie) 2. Clear access token from Memory (RAM) 3. Clear user state 4. Emit logout event for other contexts (CartContext, etc) IMPORTANT: Always clear local state even if API call fails This prevents security issues where client remains authenticated if API fails': 'Luồng đăng xuất an toàn: gọi backend để vô hiệu hóa refresh token, xóa access token và trạng thái người dùng, rồi phát sự kiện đăng xuất cho các context liên quan. Luôn xóa trạng thái phía client kể cả khi request thất bại để tránh giữ phiên đã xác thực.',
'Call backend to invalidate refresh token': 'Gọi backend để vô hiệu hóa refresh token và xóa cookie httpOnly.',
'Log but continue with logout - client-side security is critical': 'Tiếp tục đăng xuất dù request backend thất bại để không giữ trạng thái xác thực ở client.',
'Step 2-5: Always clear all auth state (even if API fails)': 'Luôn xóa toàn bộ trạng thái xác thực kể cả khi request backend thất bại.',
'Step 2: Clear memory token (XSS Protection)': 'Xóa access token khỏi bộ nhớ để giảm rủi ro khi xảy ra XSS.',
'Clear the shared-machine session marker so the next visitor on this device is never auto-restored into this account.': 'Xóa cờ phiên trên máy dùng chung để người tiếp theo không bị tự khôi phục vào tài khoản này.',
'Clear any persisted 429 refresh cooldown so it cannot leak into the next login session on this device.': 'Xóa thời gian chờ refresh 429 đã lưu để không ảnh hưởng phiên đăng nhập tiếp theo trên thiết bị.',
'Step 4: Clear React state': 'Xóa trạng thái React.',
'Step 5: Emit logout event for other contexts to cleanup their state This ensures CartContext, etc also clear any session-specific data': 'Phát sự kiện đăng xuất để các context khác, như CartContext, cũng xóa dữ liệu riêng của phiên.',
'Capture the current path BEFORE logout clears the route context.': 'Lưu đường dẫn hiện tại trước khi đăng xuất làm mất ngữ cảnh route.',
'Success feedback — a distinct message, NOT the login one.': 'Dùng thông báo thành công riêng để không nhầm với thông báo đăng nhập.',
'Always land on /login after logging out. The page we were on is preserved as ?from= so login can bring the user back to it.': 'Sau khi đăng xuất luôn tới /login và giữ trang hiện tại trong tham số from để có thể quay lại sau khi đăng nhập.',
'Never push the user back to the page itself: non-admin pages have no guard to bounce them to /login, and admin pages may hang on their signed-out "Loading…" shell if the /login chunk is slow to fetch.': 'Không điều hướng thẳng về trang cũ sau đăng xuất: trang thường không tự chặn người chưa đăng nhập, còn trang quản trị có thể kẹt ở màn hình tải khi chunk /login tải chậm.',
'Access tokens stay in memory; refresh tokens stay in an httpOnly cookie.':'Access token chỉ lưu trong bộ nhớ; refresh token nằm trong cookie httpOnly.',
'Requests with caller-owned signals must keep their own cancellation lifecycle.':'Request dùng signal do caller quản lý phải giữ nguyên vòng đời hủy của caller.',
'Increased from 15s to 30s to allow for slower operations':'Tăng timeout lên 30 giây để các thao tác chậm hơn có đủ thời gian hoàn tất.',
'Socket.io configuration for cross-origin connection to backend':'Cấu hình Socket.io cho kết nối khác origin tới backend.',
'Use both websocket and polling for better compatibility with Cloudflare Tunnel':'Dùng cả websocket và polling để tăng khả năng tương thích với Cloudflare Tunnel.',
'This allows us to manage listeners and prevent duplicates':'Lưu callback theo sự kiện để quản lý listener và tránh đăng ký trùng.',
'Button that shows a tooltip when user lacks required permission.':'Nút hiển thị tooltip khi người dùng không có quyền cần thiết.',
'Optionally disables the button if permission is denied.':'Có thể vô hiệu hóa nút khi người dùng không có quyền.',
'If no permission specified, render normal button':'Nếu không chỉ định quyền, hiển thị nút thông thường.',
'If user has permission, render normal button':'Nếu người dùng có quyền, hiển thị nút thông thường.',
'If user lacks permission, show tooltip':'Khi người dùng thiếu quyền, hiển thị tooltip giải thích.',
'Helper to add admin metadata to a page component':'Hàm gắn metadata quản trị cho component trang.',
'Auto-load specific namespace when component mounts':'Tự tải namespace được chỉ định khi component được gắn vào cây giao diện.',
'Application Configuration':'Cấu hình ứng dụng.','Centralized runtime configuration for backend URLs':'Tập trung cấu hình runtime cho URL backend.',
'Browser production requests use backend.<storefront-hostname>; SSR and preview may use configured fallbacks.':'Request production trên trình duyệt dùng backend.<storefront-hostname>; SSR và preview có thể dùng URL dự phòng đã cấu hình.',
'Frontend port (Development)':'Cổng frontend trong môi trường phát triển.','Used locally for development server':'',
'Idempotency Key Management':'Quản lý khóa idempotency.','Prevents duplicate API requests and duplicate order creation':'Ngăn gửi request API trùng lặp và tạo đơn hàng trùng.',
'Generate a unique idempotency key':'Tạo khóa idempotency duy nhất.','Format: uuid4-like string':'Định dạng chuỗi tương tự UUID v4.',
'Store idempotency key in sessionStorage to prevent duplicates in case of page reload':'Lưu khóa idempotency trong sessionStorage để tránh gửi trùng khi tải lại trang.',
'Retrieve stored idempotency key (for retry logic)':'Lấy khóa idempotency đã lưu để dùng khi thử lại request.',
'Clear stored idempotency key after successful operation':'Xóa khóa idempotency sau khi thao tác thành công.',
'Check if we already have a pending request with this key':'Kiểm tra đã có request đang chờ với khóa này hay chưa.',
'(useful for preventing race conditions on page reload)':'(hữu ích để tránh race condition khi tải lại trang)',
'Base Adapter class to handle data transformation and validation':'Lớp adapter cơ sở để chuyển đổi và xác thực dữ liệu.',
'Transforms and validates the input data':'Chuyển đổi và xác thực dữ liệu đầu vào.',
'Hook for pre-processing data before Zod validation':'Hook xử lý dữ liệu trước khi xác thực bằng Zod.',
'Hook for post-processing data after Zod validation':'Hook xử lý dữ liệu sau khi xác thực bằng Zod.',
'Transforms an array of items':'Chuyển đổi một mảng phần tử.',
'Zod Schema for Product (Laptop)':'Schema Zod cho sản phẩm Laptop.','This ensures the data matches the Laptop interface and provides defaults':'Đảm bảo dữ liệu khớp với interface Laptop và cung cấp giá trị mặc định.',
'Product Adapter to normalize API response into Laptop interface':'Adapter chuẩn hóa phản hồi API theo interface Laptop.',
'Preserve the category returned by the backend without inventing a value.':'Giữ nguyên danh mục backend trả về; không tự tạo giá trị thay thế khi thiếu dữ liệu.',
'Get current language from localStorage (SSR-safe)':'Lấy ngôn ngữ hiện tại từ localStorage và an toàn khi render phía máy chủ.',
'Must match key used in LanguageContext (laptopstore_lang)':'Phải dùng cùng khóa với LanguageContext (laptopstore_lang).',
'Custom fetch options type that includes timeout':'Kiểu tùy chọn fetch mở rộng, có thêm timeout.',
'Option to skip deduplication for specific requests':'Bỏ gộp request cho những request được chỉ định.',
'Auth endpoints handle their own 401 response':'Endpoint xác thực tự xử lý phản hồi 401.',
'Optional requests render their own error state':'Request tùy chọn tự hiển thị trạng thái lỗi.',
'Internal flag to prevent infinite retry loops':'Cờ nội bộ ngăn vòng lặp thử lại vô hạn.',
'Skip automatic retry for expensive endpoints':'Bỏ thử lại tự động với endpoint tốn tài nguyên.',
'Optional adapter to transform response data':'Adapter tùy chọn để chuyển đổi dữ liệu phản hồi.',
'Cache for pending requests - prevent duplicate API calls':'Lưu request đang chờ để tránh gọi API trùng lặp.',
'Key: request signature (method + endpoint + body)':'Khóa là chữ ký request (method + endpoint + body).',
'Value: Promise that resolves to response data':'Giá trị là Promise trả về dữ liệu phản hồi.',
'Track request start times to invalidate old cache entries after timeout':'Ghi thời điểm bắt đầu request để vô hiệu hóa cache cũ sau timeout.',
'5 seconds - cache dedupe window':'Cửa sổ gộp request kéo dài 5 giây.',
'Create a signature for deduplication':'Tạo chữ ký dùng để gộp request trùng lặp.',
'Execute the actual fetch request with timeout & error handling':'Thực thi fetch với timeout và xử lý lỗi.',
'Includes automatic token refresh on 401':'Tự làm mới token khi nhận phản hồi 401.',
'Include cookies (refresh token in httpOnly cookie)':'Gửi kèm cookie chứa refresh token httpOnly.',
'Handle 401 Unauthorized (token expired or invalid)':'Xử lý phản hồi 401 khi token hết hạn hoặc không hợp lệ.',
'Prevent infinite retry loops (check if this is already a retry)':'Ngăn vòng lặp thử lại bằng cách kiểm tra request đã được thử lại chưa.',
'This is a retry request → token refresh failed → logout':'Nếu request thử lại vẫn thất bại sau khi làm mới token, đăng xuất người dùng.',
'If response body is not JSON, use status code':'Nếu body phản hồi không phải JSON, dùng mã trạng thái HTTP.',
'Fallback to raw data if adapter fails':'Dùng dữ liệu gốc nếu adapter gặp lỗi.',
'Check if error is an AbortError (either from our timeout or from browser/Next.js)':'Kiểm tra lỗi hủy request do timeout hoặc do trình duyệt/Next.js.',
'Show toast for other network errors':'Hiển thị toast cho các lỗi mạng khác.',
'Always send logout request (don\'t cache)':'Luôn gửi request đăng xuất và không dùng cache.',
'If logout fails, still clear local auth state on client':'Vẫn xóa trạng thái xác thực phía client nếu request đăng xuất thất bại.',
'This prevents security issues where client remains authenticated':'Việc này ngăn client tiếp tục giữ trạng thái đã xác thực.',
'FormData will set Content-Type automatically':'FormData tự thiết lập Content-Type.',
'PayPal query values are not proof of payment; only the authenticated capture endpoint can confirm a successful payment.':'Tham số query từ PayPal không chứng minh giao dịch đã thanh toán; chỉ endpoint capture đã xác thực mới có thể xác nhận thành công.',
'Get translated value from object with locale keys (Rule #2: Dynamic Data Translations)':'Lấy giá trị đã dịch từ đối tượng chứa khóa locale (quy tắc 2: dịch dữ liệu động).',
'Handles both {vi: ..., en: ...} format and fallbacks':'Hỗ trợ định dạng {vi: ..., en: ...} và các giá trị dự phòng.',
'Get the category name returned by the API from a product object.':'Lấy tên danh mục do API trả về trong đối tượng sản phẩm.',
'Product object with category info':'Đối tượng sản phẩm chứa thông tin danh mục','Category name':'Tên danh mục',
'Get the category name returned by the API.':'Lấy tên danh mục do API trả về.',
'The category name or an empty string when no category is present':'Tên danh mục hoặc chuỗi rỗng nếu không có danh mục.',
'Get product name from value - supports both string and object (Rule #2: Dynamic Data Translations)':'Lấy tên sản phẩm từ chuỗi hoặc đối tượng có bản dịch theo locale.',
'Get product name from value - supports both string and object':'Lấy tên sản phẩm từ chuỗi hoặc đối tượng.',
'Interpolate variables in a translated string':'Nội suy biến trong chuỗi đã dịch.',
'Text with {variable} placeholders':'Văn bản có placeholder {variable}',
'Object with variable values':'Đối tượng chứa giá trị các biến','Interpolated text':'Văn bản sau khi nội suy',
'Clear caches when language changes':'Xóa cache khi thay đổi ngôn ngữ.','Used in LanguageContext to force fresh fetches':'Được LanguageContext dùng để buộc tải dữ liệu mới.',
'Verify consistency between UI (Rule #1) and Data (Rule #2)':'Kiểm tra tính nhất quán giữa giao diện (quy tắc 1) và dữ liệu (quy tắc 2).',
'Checks if an entity has complete translation coverage':'Kiểm tra thực thể đã có đủ bản dịch hay chưa.',
'True if both UI and data translations exist':'Trả về true khi cả giao diện và dữ liệu đều có bản dịch.',
'Single Source of Truth (SSOT) for locale configuration':'Nguồn dữ liệu chuẩn duy nhất (SSOT) cho cấu hình locale.',
'All language-related configs derived from this metadata':'Mọi cấu hình ngôn ngữ đều được suy ra từ metadata này.',
'Backend-driven SSOT: Namespace is any string':'Namespace do backend quản lý và có thể là bất kỳ chuỗi nào.',
'Backend controls all valid namespaces via JSON files':'Backend quyết định các namespace hợp lệ thông qua file JSON.',
'Frontend trusts Backend to validate at runtime':'Frontend dựa vào backend để xác thực khi chạy.',
'DEFAULT_LOCALE: Derived from LOCALE_METADATA order (first is default)':'DEFAULT_LOCALE được suy ra theo thứ tự LOCALE_METADATA; phần tử đầu tiên là mặc định.',
'Can be overridden via NEXT_PUBLIC_DEFAULT_LOCALE env var':'Có thể ghi đè bằng biến môi trường NEXT_PUBLIC_DEFAULT_LOCALE.',
'Empty export for backward compatibility (if needed)':'Export rỗng để tương thích ngược nếu cần.',
'Frontend i18n messages':'Thông điệp i18n của frontend.',
'DEPRECATED: All messages are now stored in backend (MongoDB) Use the useTranslation hook to fetch translations from backend API Example: const { t } = useTranslation(); <p>{t(\'ui.commandPalette\')}</p> Backend endpoint: GET /api/translations?lang=vi&ns=common':'ĐÃ NGỪNG DÙNG: Thông điệp hiện được lưu ở backend (MongoDB). Dùng hook useTranslation để lấy bản dịch qua API backend.',
'Initialize Socket.io connection':'Khởi tạo kết nối Socket.io.',
'If socket exists and is connected or currently connecting, return it':'Dùng lại socket hiện tại nếu đã kết nối hoặc đang kết nối.',
'Use both websocket and polling for better compatibility with Cloudflare Tunnel':'Dùng cả websocket và polling để tăng khả năng tương thích với Cloudflare Tunnel.',
'Reconnection settings':'Thiết lập kết nối lại.',
'Default path for Socket.io':'Đường dẫn mặc định của Socket.io.',
'Additional options for reliability':'Tùy chọn bổ sung để tăng độ tin cậy.',
'If no more callbacks for this event, detach socket listener and mark as unattached':'Khi sự kiện không còn callback, gỡ listener khỏi socket để có thể đăng ký lại sau này.',
'Wait for connection before joining':'Chờ kết nối hoàn tất trước khi tham gia room.',
'Get current socket instance':'Lấy instance socket hiện tại.','Attach socket listener for an event':'Gắn listener socket cho một sự kiện.',
'Register a callback for an event':'Đăng ký callback cho một sự kiện.','Remove a callback for an event':'Gỡ callback khỏi một sự kiện.',
'Join admin room':'Tham gia room quản trị.','Leave admin room':'Rời room quản trị.',
'Unsubscribe from an event':'Hủy đăng ký sự kiện.','Removes ALL callbacks for that event':'Xóa tất cả callback của sự kiện đó.','Disconnect socket':'Ngắt kết nối socket.',
'Event name':'Tên sự kiện','Callback function':'Hàm callback','Callback function (if null, removes all)':'Hàm callback; nếu bỏ trống thì xóa tất cả',
'Helper: Check if status has changed':'', 'Early return if no changes made':'', 'Build status update payload':'',
'Send API request with updated status':'', 'Handle specific error cases':'', 'Reset to previous status on error':'',
'Cleanup timers on unmount':'', 'Auto hide thank you message after 5 seconds':'', 'Cleanup thank you timer on unmount':'',
'Auto reconnect is handled by socket.io':'', 'Connection successful - Socket.io auto-reconnects on failures':'',
'Connection error - socket.io handles auto-reconnect':'', 'Socket error - socket.io handles auto-reconnect':'',
'Attach ONCE to socket':'','Call all registered callbacks for this event':'','Already attached':'',
'Extract stats and brands from products':'','Left sidebar: Filters':'','Filter header with clear button':'',
'Price Range Filter':'','Product Discount Filter':'','Highlight Filters':'','Rating Range Filter':'','Brand Filter':'',
'Stock Status Filter':'','Right content: Products':'','Top bar: Sort and info':'','Active filters badges':'',
'Products grid':'','Pagination':'','Gradient Overlay':'','Content':'','Left Column: Brand, Inputs, Social Icons (3/12)':'',
'Newsletter':'','Right Column: 6 Menu Items (7/12)':'','Row 1: Products, Support, Contact':'','Products Column':'',
'Support Column':'','Contact Column':'','Shipping Units Column':'','Payment Methods Column':'','Bottom Bar':'',
'Sitewide Top Banner':'','Left: Logo':'','Center: Desktop Navigation':'','Products Dropdown - Opens on Hover':'',
'Dropdown Content':'','Right: Search, Cart, User, Language, Mobile Menu':'','Mobile Hamburger Menu':'','Mobile Menu Drawer':'',
'Mobile Products Dropdown':'','Product Image':'','Product Info':'','Handle keyboard navigation':'','Navigate to search results page':'',
'Navigate to product detail page':'','Close dropdown when clicking outside':'','Clear search query':'','Search Input':'',
'Clear button':'','Dropdown Suggestions':'','View all results button':'','Import Card':'','Export Card':'',
'Contact Info':'','Customer Stats':'','Customer Info Section':'','Action Buttons':'','Customer Info':'','Order Items':'',
'Status Cards':'','Products Section':'','Header':'','Basic Info Section':'','Price & Stock Section':'',
'Description Section':'','Image Section':'','Filter states':'','Tabs':'','Content':'','System Status Card':'',
'Key Metrics Grid':'','Error Rate':'','Cache Hit Rate':'','API Latency':'','Queue Length':'','Database Latency':'',
'Memory Usage':'','Request Statistics':'','Language Metrics':'','Alerts':'','Negative insights state':'',
'New negative insights - low inventory, low rating, unused coupons':'','Pagination states':'','Sort states':'',
'Date range for negative insights':'','===== NEGATIVE INSIGHTS SECTION =====':'',
'Low Inventory, Low Rating, Unused Coupons - với phân trang':'','Validate headers':'','Update row statuses':'',
'Mark successful rows':'','Upload Section':'','Data Preview Section':'','Results Section':'','Save to recent overrides':'',
'Reset form':'','Fetch users':'','Navigate to edit page instead of opening modal':'','Refresh users list':'',
'Search & Filter':'','Users Table':'','Soft Delete Confirmation Dialog':'','Hard Delete Confirmation Dialog':'',
'Cleanup throttle timers on unmount':'','Prevent rapid updates (throttle to 500ms)':'','Set throttle timer for this product':'',
'Silent fail':'','Environment Info':'','Create QueryClient once':'','5 minutes - Data considered fresh for 5 minutes':'',
'10 minutes - Cached data kept in memory for 10 minutes':'','Clear all cached query data (including admin data) when the user logs out, so sensitive data does not linger in memory (gcTime up to 10 minutes).':'Xóa toàn bộ dữ liệu cache, kể cả dữ liệu quản trị, khi đăng xuất để thông tin nhạy cảm không còn lưu trong bộ nhớ.',
'Update HTML lang attribute when locale changes':'Cập nhật thuộc tính lang của HTML khi locale thay đổi.',
'Track when router is ready':'','Smart Loading: Only show animation if navigation takes longer than 200ms':'Chỉ hiển thị hiệu ứng tải nếu điều hướng kéo dài hơn 200 ms để tránh nháy ở các lần chuyển trang nhanh.',
'Hide initial loading overlay as soon as app mounts (Hydration complete)':'','Wait for critical translations (common namespace) to load':'Chờ namespace common tải xong để không hiển thị khóa dịch trong giao diện ban đầu.',
'Check if current page is admin page':'','In-memory cache manager (safe, TTL-based, no localStorage)':'Bộ quản lý cache trong bộ nhớ với TTL, không dùng localStorage.',
'Check if expired':'','For cleanup':'','Convert local date to ISO string for API (YYYY-MM-DD format)':'Chuyển ngày local thành chuỗi ISO YYYY-MM-DD để gửi API.',
'Convert ISO date string (YYYY-MM-DD) to input value for date picker':'Chuyển ngày ISO YYYY-MM-DD thành giá trị input của date picker.',
'Search & Filter states':'','Helper function to get default date ranges':'','Include locale and currency in cache key':'Locale và tiền tệ phải nằm trong khóa cache để tránh dùng nhầm dữ liệu.',
'Listen to order deleted event and refetch dashboard data':'','Clear cache when data changes':'','Cleanup listener & cache on unmount':'','Prevent memory leak':'',
'Get order status':'','Filter Recent Orders':'','Filter Top Products':'','Filter Top Customers':'','Filter Paid Orders':'',
'Helper to get nested value from object using dot notation':'Lấy giá trị lồng nhau từ đối tượng bằng đường dẫn dạng dấu chấm.',
'Get all fallback translations for offline support':'Lấy các bản dịch dự phòng để hỗ trợ khi ngoại tuyến.',
'Useful for progressive enhancement when API is unavailable':'Dùng làm phương án dự phòng khi API không khả dụng.',
}

PARAMS = {
'Event name':'Tên sự kiện','Callback function':'Hàm callback','Callback function (if null, removes all)':'Hàm callback; nếu bỏ trống thì xóa tất cả',
'The idempotency key':'Khóa idempotency','Context name':'Tên ngữ cảnh',
"Context name (e.g., 'order_creation', 'payment')":"Tên ngữ cảnh (ví dụ: 'order_creation', 'payment')",
'The stored key or null':'Khóa đã lưu hoặc null','Language':'Ngôn ngữ','Target language':'Ngôn ngữ đích',
'Type of entity':'Loại thực thể','Type of entities':'Loại các thực thể','Array of entities to translate':'Mảng thực thể cần dịch',
'Fields to overlay':'Các trường cần áp dụng bản dịch','Original entity (Vietnamese)':'Thực thể gốc (tiếng Việt)',
'Entity with overlaid translations':'Thực thể đã áp dụng bản dịch','Array of entities with overlaid translations':'Mảng thực thể đã áp dụng bản dịch',
'Fallback text if translation not found':'Văn bản dự phòng nếu không tìm thấy bản dịch',
'Translated string or fallback':'Chuỗi đã dịch hoặc văn bản dự phòng',
'Dot-notation key (e.g., "button_add_to_cart", "common.button.add")':'Khóa dạng dấu chấm (ví dụ: "button_add_to_cart", "common.button.add")',
'Object with variable values':'Đối tượng chứa giá trị các biến','Text with {variable} placeholders':'Văn bản có placeholder {variable}',
'Interpolated text':'Văn bản sau khi nội suy','Category name':'Tên danh mục',
'Product object with category info':'Đối tượng sản phẩm chứa thông tin danh mục',
'The category name or an empty string when no category is present':'Tên danh mục hoặc chuỗi rỗng nếu không có danh mục.',
}

def normalize(x): return ' '.join(x.split()).strip()
def is_vi(x): return bool(re.search(r'[À-ỹĐđ]', x))
def is_protected(x):
    return bool(re.search(r'(eslint-disable|@ts-expect-error|@ts-ignore|sourceMappingURL|@license|copyright|SPDX|@deprecated|@generated|@jsx|#__PURE__|istanbul ignore|webpack[A-Z]|DO NOT EDIT)', x, re.I))

def spans(s):
    i=0; n=len(s); state='code'; found=[]
    while i<n:
        c=s[i]; d=s[i+1] if i+1<n else ''
        if state=='code':
            if c in "'\"`": state={'\'':'single','"':'double','`':'template'}[c]; i+=1; continue
            if c=='/' and d=='*':
                end=s.find('*/',i+2)
                if end<0: break
                found.append((i,end+2,'block')); i=end+2; continue
            if c=='/' and d=='/' and (i==0 or s[i-1].isspace()):
                end=s.find('\n',i+2)
                if end<0: end=n
                found.append((i,end,'line')); i=end; continue
        else:
            q={'single':"'",'double':'"','template':'`'}[state]
            if c=='\\': i+=2; continue
            if c==q: state='code'
        i+=1
    return found

def edit_line(raw):
    body=raw[2:].strip()
    if not body: return ''
    if is_protected(body): return raw
    val=T.get(normalize(body))
    if val is not None: return ('// '+val) if val else ''
    if is_vi(body): return raw
    return ''

def edit_block(raw):
    if is_protected(raw): return raw
    inner=raw[2:-2]
    compact=normalize(re.sub(r'^\s*\*\s?', '', inner, flags=re.M))
    if compact in T:
        val=T[compact]
        return ('/**\n * '+val+'\n */') if val else ''
    kept=[]
    for line in inner.splitlines():
        m=re.match(r'^(\s*\*?\s*)(.*?)(\s*)$', line)
        pre,body,post=m.groups() if m else ('',line,'')
        body=body.strip(); key=normalize(body)
        if not key:
            kept.append(line); continue
        val=T.get(key)
        if val is not None:
            if val: kept.append(pre+val+post)
            continue
        p=re.match(r'(@param|@returns?)\s+(\S+)?\s*(?:-\s*)?(.*)', key)
        if p:
            tag,name,desc=p.groups()
            if desc in PARAMS:
                kept.append(pre+f'{tag} {name} - {PARAMS[desc]}'+post if name else pre+f'{tag} {PARAMS[desc]}'+post)
                continue
        if is_protected(body) or is_vi(body):
            kept.append(line)
    if not any(normalize(re.sub(r'^\s*\*?\s*','',x)) for x in kept): return ''
    return '/*'+'\n'.join(kept)+'*/'

changed=[]
for p in sorted(ROOT.rglob('*')):
    if not p.is_file() or p.suffix not in EXTS: continue
    original=p.read_text()
    updated=original
    in_ui='components/ui/' in p.as_posix()
    if not in_ui:
        # JSX section headings repeat the nearby markup and add no rationale or contract.
        updated=re.sub(r'\{\/\*[\s\S]*?\*\/\}', '', updated)
    if not in_ui:
        for start,end,kind in reversed(spans(updated)):
            raw=updated[start:end]
            new=edit_line(raw) if kind=='line' else edit_block(raw)
            if new!=raw: updated=updated[:start]+new+updated[end:]
        if p.suffix in {'.css','.scss'}:
            updated=re.sub(r'/\*\s*=+[^*]*=+\s*\*/','',updated)
    if updated!=original:
        p.write_text(updated)
        changed.append(p.relative_to(ROOT.parent).as_posix())
print('\n'.join(changed))
print(f'Changed files: {len(changed)}')
