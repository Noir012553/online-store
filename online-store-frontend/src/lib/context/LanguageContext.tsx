'use client';

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';
import { type Locale, type Namespace, DEFAULT_LOCALE, SUPPORTED_LOCALES } from '../i18n/types';
import { translationService } from '../translationService';
import { setApiErrorTranslator } from '../errorHandler';
import { fetchActiveLocaleConfig, type ActiveLocaleConfig } from '../services/localeConfigService';
import uiFallbacks from '../../locales/uiFallbacks.json';

interface LanguageContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => Promise<void>;
  t: (keyPath: string, defaultNamespace?: Namespace) => string;
  loadNamespace: (ns: Namespace) => Promise<void>;
  isLoadingNamespace: (ns: Namespace) => boolean;
  isChangingLocale: boolean;
  isHydrated: boolean;
  availableLocales: Locale[];
  localeConfigs: ActiveLocaleConfig[];
  refreshLocaleConfig: () => Promise<void>;
}

const LANGUAGE_CONFIG_UPDATED_EVENT = 'language-config-updated';
const LANGUAGE_CONFIG_UPDATED_STORAGE_KEY = 'laptopstore_language_config_updated';

const LOCAL_UI_FALLBACKS = uiFallbacks as Partial<Record<Locale, Record<string, string>>>;

export const getLocalUiFallback = (locale: Locale, keyPath: string): string =>
  LOCAL_UI_FALLBACKS[locale]?.[keyPath] ?? LOCAL_UI_FALLBACKS.en?.[keyPath] ?? keyPath;

const LanguageContext = createContext<LanguageContextValue | null>(null);

function getNestedValue(obj: unknown, path: string): string {
  // Cơ sở dữ liệu lưu khóa dạng phẳng như "footer.description", nên chỉ cần tra cứu trực tiếp thay vì duyệt từng cấp.
  if (typeof obj === 'object' && obj !== null) {
    const value = (obj as Record<string, unknown>)[path];
    if (typeof value === 'string') {
      return value;
    }
  }


  return path;
}

function getBrowserLocale(): Locale | undefined {
  if (typeof navigator === 'undefined') return undefined;

  const browserLocales = navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language];

  return browserLocales
    .map((value) => value.toLowerCase().split('-')[0] as Locale)
    .find((value) => SUPPORTED_LOCALES.includes(value));
}

function getStoredLocale(): Locale | undefined {
  if (typeof window === 'undefined') return undefined;

  try {
    const storedLocale = localStorage.getItem('laptopstore_lang');
    if (storedLocale && SUPPORTED_LOCALES.includes(storedLocale as Locale)) {
      return storedLocale as Locale;
    }

    return getBrowserLocale();
  } catch {
    return getBrowserLocale();
  }
}

function setStoredLocale(locale: Locale): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem('laptopstore_lang', locale);
  } catch {

  }
}

interface LanguageProviderProps {
  children: ReactNode;
  initialLocale?: Locale;
}

export function LanguageProvider({ children, initialLocale }: LanguageProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale ?? DEFAULT_LOCALE);
  const [loadedTranslations, setLoadedTranslations] = useState<Record<string, any>>({});
  const [fallbackTranslations, setFallbackTranslations] = useState<Record<string, any>>({});
  const [loadingNamespaces, setLoadingNamespaces] = useState<Record<string, boolean>>({});
  const [isChangingLocale, setIsChangingLocale] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [localeConfigs, setLocaleConfigs] = useState<ActiveLocaleConfig[]>([]);
  const fallbackKeysByNamespaceRef = useRef<Record<string, Set<string>>>({});
  const abortControllerRef = useRef<AbortController | null>(null);
  const fallbackControllerRef = useRef<AbortController | null>(null);
  const namespacesToLoadRef = useRef<Set<Namespace>>(new Set());
  const missingTranslationWarningsRef = useRef(new Set<string>());
  const pendingLoadRef = useRef(false);
  const prevLocaleRef = useRef<Locale>(DEFAULT_LOCALE);

  const applyLocaleConfig = useCallback((defaultLocale: string, locales: ActiveLocaleConfig[], preferredLocale: Locale | undefined) => {
    const available = locales.map((item) => item.code as Locale);
    const selectedLocale = preferredLocale && available.includes(preferredLocale)
      ? preferredLocale
      : available.includes(defaultLocale as Locale)
        ? defaultLocale as Locale
        : available[0] ?? DEFAULT_LOCALE;

    setLocaleConfigs(locales);
    setLocaleState(selectedLocale);
    setStoredLocale(selectedLocale);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const storedLocale = getStoredLocale();

    fetchActiveLocaleConfig()
      .then(({ defaultLocale, locales }) => {
        if (isMounted) applyLocaleConfig(defaultLocale || DEFAULT_LOCALE, locales, initialLocale ?? storedLocale);
      })
      .catch(() => {
        if (isMounted) setLocaleState(initialLocale ?? storedLocale ?? DEFAULT_LOCALE);
      })
      .finally(() => {
        if (isMounted) setIsHydrated(true);
      });

    return () => {
      isMounted = false;
    };
  }, [applyLocaleConfig, initialLocale]);

  const refreshLocaleConfig = useCallback(async () => {
    const { defaultLocale, locales } = await fetchActiveLocaleConfig();
    applyLocaleConfig(defaultLocale || DEFAULT_LOCALE, locales, getStoredLocale());
  }, [applyLocaleConfig]);

  useEffect(() => {
    const refreshOnConfigChange = () => {
      refreshLocaleConfig().catch(() => undefined);
    };
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === LANGUAGE_CONFIG_UPDATED_STORAGE_KEY) {
        refreshOnConfigChange();
      }
    };

    window.addEventListener('focus', refreshOnConfigChange);
    window.addEventListener(LANGUAGE_CONFIG_UPDATED_EVENT, refreshOnConfigChange);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('focus', refreshOnConfigChange);
      window.removeEventListener(LANGUAGE_CONFIG_UPDATED_EVENT, refreshOnConfigChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [refreshLocaleConfig]);

  const loadingRef = useRef<Record<string, boolean>>({});
  const loadedTranslationsRef = useRef(loadedTranslations);

  useEffect(() => {
    loadedTranslationsRef.current = loadedTranslations;
  }, [loadedTranslations]);

  const loadNamespace = useCallback(
    async (ns: Namespace) => {
      const cacheKey = `${locale}_${ns}`;

      const isAlreadyCached = loadedTranslationsRef.current[cacheKey] !== undefined;
      if (isAlreadyCached) {
        return;
      }


      if (loadingRef.current[cacheKey]) {
        return;
      }

      loadingRef.current[cacheKey] = true;
      setLoadingNamespaces((prev) => ({ ...prev, [cacheKey]: true }));

      try {

        const controller = new AbortController();
        abortControllerRef.current = controller;
        fallbackKeysByNamespaceRef.current[cacheKey] = new Set();

        const translations = await translationService.getStaticTranslations(
          locale,
          ns,
          controller.signal,
          (fallbackKeys) => {
            if (!controller.signal.aborted) {
              fallbackKeysByNamespaceRef.current[cacheKey] = new Set(fallbackKeys);
            }
          },
        );


        if (!controller.signal.aborted) {
          setLoadedTranslations((prev) => ({
            ...prev,
            [cacheKey]: translations,
          }));
        }
      } catch (error) {

        if (error instanceof Error && error.name !== 'AbortError') {
          if (process.env.NODE_ENV === 'development') {
            console.error(`Failed to load translation namespace: ${ns}`, error);
          }
        }
      } finally {
        loadingRef.current[cacheKey] = false;
        setLoadingNamespaces((prev) => ({ ...prev, [cacheKey]: false }));
      }
    },
    [locale]
  );

  const isLoadingNamespace = useCallback(
    (ns: Namespace): boolean => {
      const cacheKey = `${locale}_${ns}`;
      return loadingNamespaces[cacheKey] ?? false;
    },
    [locale, loadingNamespaces]
  );

  useEffect(() => {
    if (isHydrated) {



      // Seeder gộp các khóa dùng chung vào namespace common bằng flattenObject.
      loadNamespace('common');


      loadNamespace('products');
      loadNamespace('components');
      loadNamespace('pagination');



      (async () => {
        try {
          const fallbacks = await translationService.getFallbackTranslations(locale, fallbackControllerRef.current?.signal);
          if (!fallbackControllerRef.current?.signal.aborted) {
            setFallbackTranslations(fallbacks);
          }
        } catch (error) {

          if (error instanceof Error && error.name !== 'AbortError') {
            console.debug('[LanguageContext] Fallback translations load skipped:', error.message);
          }
        }
      })();
    }
  }, [isHydrated, locale, loadNamespace]);

  useEffect(() => {
    if (pendingLoadRef.current && namespacesToLoadRef.current.size > 0) {
      pendingLoadRef.current = false;
      const namespacesToLoad = Array.from(namespacesToLoadRef.current);
      namespacesToLoadRef.current.clear();

      namespacesToLoad.forEach((ns) => {
        loadNamespace(ns);
      });
    }
  }, [loadingNamespaces, loadNamespace]);

  const setLocale = useCallback(
    async (newLocale: Locale) => {
      const availableLocales = localeConfigs.length
        ? localeConfigs.map((item) => item.code as Locale)
        : SUPPORTED_LOCALES;
      if (!availableLocales.includes(newLocale) || newLocale === locale) return;

      setIsChangingLocale(true);


      prevLocaleRef.current = locale;

      try {

        setLocaleState(newLocale);
        setStoredLocale(newLocale);
        document.documentElement.lang = newLocale;


        // Hủy request của locale cũ để không áp dụng bản dịch lỗi thời sau khi đổi ngôn ngữ.
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
        }
        if (fallbackControllerRef.current) {
          fallbackControllerRef.current.abort();
        }


        // Giữ bản dịch cũ làm fallback cho tới khi bản dịch locale mới tải xong.
        setLoadingNamespaces({});
        loadingRef.current = {};
        namespacesToLoadRef.current.clear();
        pendingLoadRef.current = false;



        const controller = new AbortController();
        abortControllerRef.current = controller;

        const cacheKey = `${newLocale}_common`;
        fallbackKeysByNamespaceRef.current[cacheKey] = new Set();
        const translations = await translationService.getStaticTranslations(
          newLocale,
          'common',
          controller.signal,
          (fallbackKeys) => {
            if (!controller.signal.aborted) {
              fallbackKeysByNamespaceRef.current[cacheKey] = new Set(fallbackKeys);
            }
          },
        );

        if (!controller.signal.aborted) {
          setLoadedTranslations((prev) => ({
            ...prev,
            [cacheKey]: translations,
          }));


          // Tải sớm namespace products để tránh nháy khóa dự phòng trong thông số sản phẩm.
          const productsController = new AbortController();
          abortControllerRef.current = productsController;
          const productsCacheKey = `${newLocale}_products`;
          fallbackKeysByNamespaceRef.current[productsCacheKey] = new Set();
          const productsTranslations = await translationService.getStaticTranslations(
            newLocale,
            'products',
            productsController.signal,
            (fallbackKeys) => {
              if (!productsController.signal.aborted) {
                fallbackKeysByNamespaceRef.current[productsCacheKey] = new Set(fallbackKeys);
              }
            },
          );
          if (!productsController.signal.aborted) {
            setLoadedTranslations((prev) => ({
              ...prev,
              [productsCacheKey]: productsTranslations,
            }));
          }
        }


        // Tải bản dịch dự phòng để giao diện vẫn có nội dung khi namespace chưa tải hoặc API ngoại tuyến.
      const fallbackController = new AbortController();
      fallbackControllerRef.current = fallbackController;

        translationService.getFallbackTranslations(newLocale, fallbackController.signal)
          .then((fallbacks) => {
            if (!fallbackController.signal.aborted) {
              setFallbackTranslations(fallbacks);
            }
          })
          .catch((error) => {
            if (error instanceof Error && error.name !== 'AbortError') {
              if (process.env.NODE_ENV === 'development') {
                console.debug('[LanguageContext] Fallback translations load failed:', error.message);
              }
            }
          });
      } finally {
        setIsChangingLocale(false);
      }
    },
    [locale, localeConfigs]
  );

  const t = useCallback(
    (keyPath: string, defaultNamespace: Namespace = 'common'): string => {
      const namespace = defaultNamespace;
      const cacheKey = `${locale}_${namespace}`;
      const commonCacheKey = `${locale}_common`;
      const warnMissingTranslation = (source: string) => {
        if (process.env.NODE_ENV !== 'development') return;
        const warningKey = `${locale}:${namespace}:${keyPath}`;
        if (missingTranslationWarningsRef.current.has(warningKey)) return;
        missingTranslationWarningsRef.current.add(warningKey);
        console.warn(`[i18n] Missing ${locale}/${namespace}:${keyPath}; resolved from ${source}.`);
      };

      const localFallback = LOCAL_UI_FALLBACKS[locale]?.[keyPath]
        ?? LOCAL_UI_FALLBACKS.en?.[keyPath];
      let namespaceData = loadedTranslations[cacheKey];
      const commonData = loadedTranslations[commonCacheKey];


      if (!namespaceData && namespace !== 'common' && !loadingNamespaces[cacheKey]) {
        namespacesToLoadRef.current.add(namespace);
        pendingLoadRef.current = true;
      }


      if (namespaceData) {
        const result = getNestedValue(namespaceData, keyPath);
        if (result !== keyPath) {
          if (fallbackKeysByNamespaceRef.current[cacheKey]?.has(keyPath)) {
            warnMissingTranslation('the default locale');
            return localFallback ?? result;
          }
          return result;
        }
      }


      if (commonData) {
        const result = getNestedValue(commonData, keyPath);
        if (result !== keyPath) {
          if (fallbackKeysByNamespaceRef.current[commonCacheKey]?.has(keyPath)) {
            warnMissingTranslation('the default locale');
            return localFallback ?? result;
          }
          return result;
        }
      }


      for (const [cKey, nsData] of Object.entries(loadedTranslations)) {

        if (cKey === cacheKey || cKey === commonCacheKey || !cKey.startsWith(`${locale}_`)) {
          continue;
        }
        const result = getNestedValue(nsData, keyPath);
        if (result !== keyPath) {
          if (fallbackKeysByNamespaceRef.current[cKey]?.has(keyPath)) {
            warnMissingTranslation('the default locale');
            return localFallback ?? result;
          }
          return result;
        }
      }


      if (fallbackTranslations && typeof fallbackTranslations === 'object') {
        for (const nsData of Object.values(fallbackTranslations)) {
          if (nsData && typeof nsData === 'object') {
            const result = getNestedValue(nsData, keyPath);
            if (result !== keyPath) {
              if (fallbackTranslations.appliedLang && fallbackTranslations.appliedLang !== locale) {
                warnMissingTranslation(`fallback locale ${fallbackTranslations.appliedLang}`);
                return localFallback ?? result;
              }
              return result;
            }
          }
        }
      }

      if (namespaceData || commonData) {
        warnMissingTranslation(localFallback === undefined ? 'the translation key itself' : 'the local fallback dictionary');
      }

      return localFallback ?? keyPath;
    },
    [locale, loadedTranslations, fallbackTranslations, loadingNamespaces]
  );

  useEffect(() => {
    setApiErrorTranslator(t);
    return () => setApiErrorTranslator();
  }, [t]);

  const availableLocales = useMemo(
    () => (localeConfigs.length
      ? localeConfigs.map((item) => item.code as Locale)
      : SUPPORTED_LOCALES),
    [localeConfigs]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({ locale, setLocale, t, loadNamespace, isLoadingNamespace, isChangingLocale, isHydrated, availableLocales, localeConfigs, refreshLocaleConfig }),
    [locale, setLocale, t, loadNamespace, isLoadingNamespace, isChangingLocale, isHydrated, availableLocales, localeConfigs, refreshLocaleConfig]
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);

  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }

  return context;
}

export const useTranslation = useLanguage;
