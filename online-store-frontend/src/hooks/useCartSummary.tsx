import { useEffect, useMemo, useState } from 'react';
import type { CheckoutSummary } from '@/context/CheckoutContext';
import { useCurrencyContext } from '@/lib/context/CurrencyContext';
import { useAuth } from '@/lib/context/AuthContext';
import { useCart } from '@/lib/context/CartContext';
import { useLanguage } from '@/lib/i18n';
import { orderAPI } from '@/lib/api';
import { getIntlLocale } from '@/lib/localeUtils';
import { toast } from 'sonner';
import { useTranslation } from '@/lib/i18n';

export function useCartSummary() {
  const { items, updateQuantity, removeFromCart } = useCart();
  const { user, isInitialized } = useAuth();
  const { t } = useTranslation();
  const { currencyCode } = useCurrencyContext();
  const { locale } = useLanguage();
  const [summary, setSummary] = useState<CheckoutSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const cartItems = useMemo(
    () => items.map((item) => ({
      productId: String(item.laptop.id || item.laptop._id),
      quantity: item.quantity,
    })),
    [items]
  );

  useEffect(() => {
    if (!isInitialized || !user || cartItems.length === 0) {
      setSummary(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    orderAPI.getSummary({ cartItems, currencyCode }, locale, getIntlLocale(locale))
      .then((response) => {
        if (!cancelled) setSummary(response.data as CheckoutSummary);
      })
      .catch((error: unknown) => {
        if (cancelled) return;

        setSummary(null);
        const stockError = error as {
          code?: string;
          params?: { productId?: string; availableStock?: number };
        };
        if (stockError.code !== 'ORDER_INSUFFICIENT_STOCK') return;

        const productId = stockError.params?.productId;
        const availableStock = stockError.params?.availableStock;
        if (!productId || typeof availableStock !== 'number' || !Number.isInteger(availableStock) || availableStock < 0) return;

        if (availableStock === 0) {
          removeFromCart(productId);
        } else {
          updateQuantity(productId, availableStock);
        }
        toast.warning(t('error_insufficient_stock', 'checkout'), {
          id: `cart-stock-${productId}`,
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cartItems, currencyCode, isInitialized, locale, removeFromCart, t, updateQuantity, user]);

  return { summary, isLoading };
}
