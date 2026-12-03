/**
 * Tiện ích định dạng ngày giờ theo múi giờ Việt Nam (UTC+7).
 */

/**
 * Dịch thời điểm UTC lên 7 giờ để hiển thị theo giờ Việt Nam.
 * @param {string|Date} utcDateString - Chuỗi ngày UTC hoặc đối tượng Date.
 * @returns {Date|null} Thời điểm đã cộng 7 giờ hoặc null nếu đầu vào không hợp lệ.
 * @example
 * const utcTime = "2026-02-01T16:59:59Z";
 * const vnTime = convertUTCtoVietnamTime(utcTime);
 * // Kết quả: 2026-02-02 (ngày hôm sau vì +7 giờ)
 */
function convertUTCtoVietnamTime(utcDateString) {
  if (!utcDateString) return null;

  const utcDate = new Date(utcDateString);
  if (isNaN(utcDate.getTime())) {
    if (process.env.NODE_ENV === 'development') {
      console.error('[dateUtils] Invalid UTC date string:', utcDateString);
    }
    return null;
  }

  const vietnamOffset = 7;
  const vietnamTime = new Date(utcDate.getTime() + vietnamOffset * 60 * 60 * 1000);

  return vietnamTime;
}

/**
 * Định dạng thời gian UTC+7 thành chuỗi "DD/MM/YYYY HH:mm".
 * @param {string|Date} dateInput - Chuỗi ngày UTC hoặc đối tượng Date.
 * @returns {string} Chuỗi ngày giờ đã định dạng hoặc chuỗi rỗng nếu đầu vào không hợp lệ.
 */
function formatDateVietnam(dateInput) {
  if (!dateInput) return '';

  const vietnamTime = convertUTCtoVietnamTime(dateInput);
  if (!vietnamTime) return '';

  const day = String(vietnamTime.getDate()).padStart(2, '0');
  const month = String(vietnamTime.getMonth() + 1).padStart(2, '0');
  const year = vietnamTime.getFullYear();
  const hours = String(vietnamTime.getHours()).padStart(2, '0');
  const minutes = String(vietnamTime.getMinutes()).padStart(2, '0');

  return `${day}/${month}/${year} ${hours}:${minutes}`;
}

/**
 * Định dạng thời gian UTC+7 thành chuỗi "YYYY-MM-DD HH:mm:ss".
 * @param {string|Date} dateInput - Chuỗi ngày UTC hoặc đối tượng Date.
 * @returns {string} Chuỗi ngày giờ đã định dạng hoặc chuỗi rỗng nếu đầu vào không hợp lệ.
 */
function formatDateVietnamISO(dateInput) {
  if (!dateInput) return '';

  const vietnamTime = convertUTCtoVietnamTime(dateInput);
  if (!vietnamTime) return '';

  const year = vietnamTime.getFullYear();
  const month = String(vietnamTime.getMonth() + 1).padStart(2, '0');
  const day = String(vietnamTime.getDate()).padStart(2, '0');
  const hours = String(vietnamTime.getHours()).padStart(2, '0');
  const minutes = String(vietnamTime.getMinutes()).padStart(2, '0');
  const seconds = String(vietnamTime.getSeconds()).padStart(2, '0');

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

module.exports = {
  convertUTCtoVietnamTime,
  formatDateVietnam,
  formatDateVietnamISO,
};
