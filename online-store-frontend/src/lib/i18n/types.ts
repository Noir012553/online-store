import {
  type Locale,
  type LocaleMetadata,
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
  AVAILABLE_LOCALES,
  INTL_LOCALES,
} from './localeMetadata';

export {
  type Locale,
  type LocaleMetadata,
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
  AVAILABLE_LOCALES,
  INTL_LOCALES,
};

// Namespace do backend xác thực lúc chạy nên không giới hạn thành union cố định.
export type Namespace = string;

// DEFAULT_LOCALE được suy ra theo thứ tự LOCALE_METADATA; phần tử đầu tiên là mặc định.
// Có thể ghi đè bằng biến môi trường NEXT_PUBLIC_DEFAULT_LOCALE.
const DEFAULT_FROM_METADATA = SUPPORTED_LOCALES[0];
export const DEFAULT_LOCALE = (process.env.NEXT_PUBLIC_DEFAULT_LOCALE || DEFAULT_FROM_METADATA) as Locale;
