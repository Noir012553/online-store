import { useEffect } from 'react';
import { useLanguage, type Namespace } from '../lib/i18n';

/**
 * Tự tải namespace được chỉ định khi component được gắn vào cây giao diện.
 *
 */
export function useNamespaceLoader(namespaces: Namespace | Namespace[]) {
  const { loadNamespace } = useLanguage();

  useEffect(() => {
    const namespacesToLoad = Array.isArray(namespaces) ? namespaces : [namespaces];


    namespacesToLoad.forEach((ns) => {
      loadNamespace(ns);
    });
  }, [namespaces, loadNamespace]);
}
