import { DEFAULT_LOCALE } from './i18n/types';

import type { Locale } from './i18n/types';



export interface AssetReference {
  [key: string]: unknown;
  sourceUrl?: string | null;
  storageProvider: 'r2';
  storageAccount: string;
  bucket: string;
  storageKey: string;
  publicUrl: string;
  publicId: string;
  contentHash: string;
  mimeType: string;
  bytes: number;
}

export interface ProductDescriptionImage {
  url: string;
  alt?: string;
  asset?: AssetReference | null;
}

export interface ProductPromotion {
  type: string;
  title: string;
  giftQuantity?: number;
  giftProductName?: string;
  giftProductUrl?: string;
  giftValueVND?: number;
  scope?: string;
  discountText?: string;
}

export interface Laptop {
  id: string;
  _id?: string;
  name: string;
  brand: string;
  category: string;
  categoryId?: string;
  categoryName?: string;
  price: number;
  formattedPrice?: string;
  baseCurrencyCode: string;
  originalPrice?: number;
  formattedOriginalPrice?: string;
  discountPercentage?: number;
  image: string;
  imageAsset?: AssetReference | null;
  images: string[];
  imageAssets?: AssetReference[];
  rating: number;
  reviews: number;
  inStock?: boolean;
  countInStock?: number;
  specs: Record<string, string | number>;
  specLabels?: Record<string, string>;
  specDisplay?: Array<{ field: string; label: string; value: string }>;
  description?: string;
  technicalDescription?: string;
  descriptionImages?: ProductDescriptionImage[];
  promotions?: ProductPromotion[];
  featured?: boolean;
  isPublished?: boolean;
  localizedSlugs?: Partial<Record<Locale, string>>;
  deal?: {
    discount: number;
    endTime?: Date | string;
  };
}

export type ProductDeal = Laptop['deal'];

export const SHOCK_DISCOUNT_THRESHOLD = 30;

export const isShockDiscount = (discountPercentage?: number): boolean => {
  const discount = Number(discountPercentage);
  return Number.isFinite(discount) && discount >= SHOCK_DISCOUNT_THRESHOLD;
};

export const getDealEndTimestamp = (deal?: ProductDeal): number | null => {
  if (!deal?.endTime) return null;

  const timestamp = new Date(deal.endTime).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

export const isActiveDeal = (deal?: ProductDeal): boolean => {
  const discount = Number(deal?.discount);
  if (!Number.isFinite(discount) || discount <= 0) return false;

  const endTimestamp = getDealEndTimestamp(deal);
  return endTimestamp === null || endTimestamp > Date.now();
};

export interface Review {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  date: Date;
}

/**
 * Lấy giá trị đã dịch từ đối tượng chứa khóa locale (quy tắc 2: dịch dữ liệu động).
 * Hỗ trợ định dạng {vi: ..., en: ...} và các giá trị dự phòng.
 */
export const getTranslatedValue = (value: any, locale: string = DEFAULT_LOCALE, fallbackToAny: boolean = true): string => {
  if (!value) return '';


  if (typeof value === 'object' && value !== null) {

    if (value[locale]) {
      return String(value[locale]).trim();
    }

    if (fallbackToAny) {
      const firstValue = Object.values(value).find(v => v);
      if (firstValue) {
        return String(firstValue).trim();
      }
    }
  }


  return String(value).trim();
};

/**
 * Lấy tên danh mục do API trả về trong đối tượng sản phẩm.
 *
 * @param product - Đối tượng sản phẩm chứa thông tin danh mục
 */
export const getProductCategoryName = (product: any): string => {
  return getCategoryName(product?.category);
};

/**
 * Lấy tên danh mục do API trả về.
 *
 */
export const getCategoryName = (categoryValue: any, locale?: string): string => {
  if (!categoryValue) return '';

  if (typeof categoryValue === 'object') {
    return getTranslatedValue(categoryValue.name, locale);
  }

  return typeof categoryValue === 'string' ? categoryValue.trim() : '';
};

/**
 * Lấy tên sản phẩm từ chuỗi hoặc đối tượng có bản dịch theo locale.
 */
export const getProductName = (productValue: any, locale?: string): string => {
  if (!productValue) return '';

  const lang = locale || DEFAULT_LOCALE;


  if (typeof productValue === 'object' && productValue !== null) {

    if (productValue[lang]) {
      const localizedValue = productValue[lang];

      if (typeof localizedValue === 'object') {
        return String(localizedValue.name || localizedValue).trim();
      }
      return String(localizedValue).trim();
    }

    if (productValue.name) {

      if (typeof productValue.name === 'object' && productValue.name !== null) {

        if (productValue.name[lang]) {
          return String(productValue.name[lang]).trim();
        }

        const firstValue = Object.values(productValue.name).find(v => v);
        if (firstValue) {
          return String(firstValue).trim();
        }
      }

      const nameValue = productValue.name;
      if (typeof nameValue === 'string') {
        return nameValue.trim();
      }
    }
  }


  return String(productValue).trim();
};

export const features = [
  {
    icon: "Truck",
    titleKey: "feature_shipping_title",
    descKey: "feature_shipping_desc",
  },
  {
    icon: "Shield",
    titleKey: "feature_warranty_title",
    descKey: "feature_warranty_desc",
  },
  {
    icon: "Headphones",
    titleKey: "feature_support_title",
    descKey: "feature_support_desc",
  },
  {
    icon: "CreditCard",
    titleKey: "feature_payment_title",
    descKey: "feature_payment_desc",
  },
];

export const faqKeys = [
  { questionKey: 'faq_1_question', answerKey: 'faq_1_answer' },
  { questionKey: 'faq_2_question', answerKey: 'faq_2_answer' },
  { questionKey: 'faq_3_question', answerKey: 'faq_3_answer' },
  { questionKey: 'faq_4_question', answerKey: 'faq_4_answer' },
];
