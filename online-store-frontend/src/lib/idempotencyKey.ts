/**
 * Quản lý khóa idempotency.
 * Ngăn gửi request API trùng lặp và tạo đơn hàng trùng.
 *
 */

/**
 * Tạo khóa idempotency duy nhất.
 * Định dạng chuỗi tương tự UUID v4.
 */
export function generateIdempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Lưu khóa idempotency trong sessionStorage để tránh gửi trùng khi tải lại trang.
 * @param key - Khóa idempotency
 * @param context - Tên ngữ cảnh (ví dụ: 'order_creation', 'payment')
 */
export function storeIdempotencyKey(key: string, context: string): void {
  try {
    sessionStorage.setItem(`idempotency_${context}`, key);
  } catch (error) {
    // Bỏ qua lỗi vì sessionStorage có thể không khả dụng.
  }
}

/**
 * Lấy khóa idempotency đã lưu để dùng khi thử lại request.
 * @param context - Tên ngữ cảnh
 */
export function getStoredIdempotencyKey(context: string): string | null {
  try {
    return sessionStorage.getItem(`idempotency_${context}`);
  } catch (error) {
    return null;
  }
}

/**
 * Xóa khóa idempotency sau khi thao tác thành công.
 * @param context - Tên ngữ cảnh
 */
export function clearIdempotencyKey(context: string): void {
  try {
    sessionStorage.removeItem(`idempotency_${context}`);
  } catch (error) {
    // Bỏ qua lỗi vì sessionStorage có thể không khả dụng.
  }
}

/**
 * Kiểm tra đã có request đang chờ với khóa này hay chưa.
 * (hữu ích để tránh race condition khi tải lại trang)
 */
export function hasPendingIdempotencyKey(context: string): boolean {
  return !!getStoredIdempotencyKey(context);
}
