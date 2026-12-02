/**
 * Tập trung áp dụng bản dịch để tránh trạng thái hiển thị không nhất quán giữa khung và nội dung.
 *
 * QUY TẮC #1: Static UI
 *
 * QUY TẮC #2: Dynamic Data
 */

import { translationService } from './translationService';
import { getApiBaseUrl } from '../config';
import { interpolateTranslation } from './translationInterpolate';

export interface DynamicTranslationRequest {
  entityId: string;
  entityType: 'product' | 'category' | 'brand' | 'coupon' | 'order' | 'banner' | string;
  originalValue: string | Record<string, any>;
}

export interface DynamicTranslationResponse {
  [entityId: string]: string;
}

export interface TranslatedEntity {
  [key: string]: any;
  name?: string;
  description?: string;
  title?: string;
  subtitle?: string;
}

class TranslationHelper {
  private staticCache: Map<string, Record<string, string>> = new Map();
  private dynamicCache: Map<string, DynamicTranslationResponse> = new Map();

  /**
   * QUY TẮC #1: Lấy bản dịch giao diện tĩnh
   *
   * @param key - Khóa dạng dấu chấm (ví dụ: "button_add_to_cart", "common.button.add")
   * @param fallback - Văn bản dự phòng nếu không tìm thấy bản dịch
   */
  async getStaticTranslation(
    key: string,
    lang: string,
    namespace: string = 'common',
    fallback?: string
  ): Promise<string> {
    try {

      const cacheKey = `${lang}:${namespace}`;
      let translations = this.staticCache.get(cacheKey);

      if (!translations) {
        translations = await translationService.getStaticTranslations(lang, namespace);
        this.staticCache.set(cacheKey, translations);
      }


      const value = this.getNestedValue(translations, key);
      return value || fallback || key;
    } catch (error) {
      console.error(`[TranslationHelper] Error getting static translation ${key}:`, error);
      return fallback || key;
    }
  }

  /**
   * QUY TẮC #2: Áp dụng bản dịch cho dữ liệu động
   *
   * Áp dụng bản dịch backend lên các trường được yêu cầu; nếu không có bản dịch thì giữ nguyên thực thể.
   * @param entity - Thực thể gốc (tiếng Việt)
   * @param fields - Các trường cần áp dụng bản dịch
   * @param lang - Ngôn ngữ đích
   * @param entityType - Loại thực thể
   */
  async overlayDynamicTranslation(
    entity: TranslatedEntity,
    fields: string[],
    lang: string,
    entityType: string
  ): Promise<TranslatedEntity> {
    try {
      const entityId = entity.id || entity._id;
      if (!entityId) return entity;


      const cacheKey = `${lang}:${entityType}:${entityId}`;
      let translations = this.dynamicCache.get(cacheKey);
      const params = new URLSearchParams({ lang, entityType });

      if (!translations) {
        const response = await fetch(`${getApiBaseUrl()}/translations/dynamic?${params.toString()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify([
            {
              entityId,
              entityType,
              originalValue: entity.name || entity.title,
            },
          ]),
        });

        if (response.ok) {
          const data = await response.json();
          translations = (data.data || {}) as DynamicTranslationResponse;
          this.dynamicCache.set(cacheKey, translations);
        } else {
          translations = {} as DynamicTranslationResponse;
        }
      } else {
        translations = translations as DynamicTranslationResponse;
      }


      const overlayed = { ...entity };

      fields.forEach((field) => {
        if (translations && translations[entityId]) {
          overlayed[field] = translations[entityId];
        }
      });

      return overlayed;
    } catch (error) {
      console.error(`[TranslationHelper] Error overlaying dynamic translation:`, error);
      return entity;
    }
  }

  /**
   * QUY TẮC #2: Áp dụng bản dịch theo lô để giảm số request khi xử lý nhiều thực thể
   *
   * Gửi một request cho nhiều thực thể để giảm số lần gọi API.
   * @param entities - Mảng thực thể cần dịch
   * @param fields - Các trường cần áp dụng bản dịch
   * @param lang - Ngôn ngữ đích
   * @param entityType - Loại các thực thể
   */
  async batchOverlayDynamicTranslations(
    entities: TranslatedEntity[],
    fields: string[],
    lang: string,
    entityType: string
  ): Promise<TranslatedEntity[]> {
    if (!entities.length) {
      return entities;
    }

    try {

      const batchItems = entities.map((entity) => ({
        entityId: entity.id || entity._id,
        entityType,
        originalValue: entity.name || entity.title,
      }));


      const params = new URLSearchParams({ lang, entityType });
      const response = await fetch(`${getApiBaseUrl()}/translations/dynamic?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batchItems),
      });

      if (!response.ok) {
        return entities;
      }

      const data = await response.json();
      const translations = data.data || {};


      return entities.map((entity) => {
        const entityId = entity.id || entity._id;
        const overlayed = { ...entity };

        fields.forEach((field) => {
          if (translations[entityId]) {
            overlayed[field] = translations[entityId];
          }
        });

        return overlayed;
      });
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error(`[TranslationHelper] Error in batch overlay:`, error);
      }
      return entities;
    }
  }

  /**
   * Nội suy biến trong chuỗi đã dịch.
   * @param text - Văn bản có placeholder {variable}
   * @param variables - Đối tượng chứa giá trị các biến
   */
  interpolate(
    text: string,
    variables?: Record<string, string | number>
  ): string {
    return interpolateTranslation(text, variables);
  }

  /**
   * Xóa cache khi thay đổi ngôn ngữ.
   * Được LanguageContext dùng để buộc tải dữ liệu mới.
   */
  clearCaches(): void {
    this.staticCache.clear();
    this.dynamicCache.clear();
  }

  /**
   * Kiểm tra tính nhất quán giữa giao diện (quy tắc 1) và dữ liệu (quy tắc 2).
   * @param entityId - ID thực thể cần kiểm tra
   * @param lang - Ngôn ngữ cần kiểm tra
   * @returns true nếu cả giao diện và dữ liệu đều có bản dịch
   */
  async verifyTranslationConsistency(entityId: string, lang: string): Promise<boolean> {
    try {
      const params = new URLSearchParams({ entityId, lang });
      const response = await fetch(`${getApiBaseUrl()}/translations/verify?${params.toString()}`, {
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) return false;

      const data = await response.json();
      return data.data?.isConsistent || false;
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error(`[TranslationHelper] Error verifying consistency:`, error);
      }
      return false;
    }
  }


  private getNestedValue(obj: Record<string, any>, path: string): string | undefined {
    if (!obj || !path) return undefined;

    const keys = path.split('.');
    let current: any = obj;

    for (const key of keys) {
      if (current && typeof current === 'object') {
        current = current[key];
      } else {
        return undefined;
      }
    }

    return typeof current === 'string' ? current : undefined;
  }

  /**
   * Lấy các bản dịch dự phòng để hỗ trợ khi ngoại tuyến.
   * Dùng làm phương án dự phòng khi API không khả dụng.
   */
  async getFallbackTranslations(lang: string): Promise<Record<string, Record<string, string>>> {
    try {
      return await translationService.getFallbackTranslations(lang);
    } catch (error) {
      console.error(`[TranslationHelper] Error getting fallback translations:`, error);
      return {};
    }
  }
}


export const translationHelper = new TranslationHelper();

export default translationHelper;
