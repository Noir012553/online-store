import { useEffect, useRef, useState } from 'react';
import { useCheckout } from '../../context/CheckoutContext';
import { useCart } from '../../lib/context/CartContext';
import { Button } from '../ui/button';
import { toast } from 'sonner';
import { apiCall } from '../../lib/api';
import { useRouter } from 'next/router';
import { CreditCard, Truck, Wallet } from 'lucide-react';
import { generateIdempotencyKey, storeIdempotencyKey, clearIdempotencyKey } from '../../lib/idempotencyKey';
import { useTranslation, useLanguage } from '../../lib/i18n';
import { useCurrencyContext } from '../../lib/context/CurrencyContext';
import { getIntlLocale } from '../../lib/localeUtils';

export function Step3Payment() {
  const router = useRouter();
  const { formData, goBack, setFormData, couponCode, checkoutSummary } = useCheckout();
  const { items } = useCart();
  const [isLoading, setIsLoading] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<Array<{ code: 'cod' | 'vnpay' | 'paypal'; name: string; description: string }>>([]);
  const [paymentMethodsLoading, setPaymentMethodsLoading] = useState(true);
  const [paymentMethodsError, setPaymentMethodsError] = useState(false);
  const { t, loadNamespace } = useTranslation();
  const { currencyCode } = useCurrencyContext();
  const { locale } = useLanguage();
  const supportsCod = paymentMethods.some(method => method.code === 'cod');
  const supportsVnpay = paymentMethods.some(method => method.code === 'vnpay');
  const supportsPaypal = paymentMethods.some(method => method.code === 'paypal');

  useEffect(() => {
    loadNamespace('orders');
    loadNamespace('payment');
  }, [loadNamespace, locale]);

  useEffect(() => {
    let cancelled = false;
    setPaymentMethodsLoading(true);
    setPaymentMethodsError(false);
    apiCall<{ success: boolean; data: { methods: Array<{ code: 'cod' | 'vnpay' | 'paypal'; name: string; description: string }> } }>('/payments/methods', { skipCache: true, skipErrorToast: true })
      .then(response => { if (!cancelled) setPaymentMethods(response.data.methods); })
      .catch(() => { if (!cancelled) { setPaymentMethods([]); setPaymentMethodsError(true); } })
      .finally(() => { if (!cancelled) setPaymentMethodsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Track idempotency keys for each payment method
  const codIdempotencyKeyRef = useRef<string | null>(null);
  const vnpayIdempotencyKeyRef = useRef<string | null>(null);
  const paypalIdempotencyKeyRef = useRef<string | null>(null);
  const vnpayTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Handle VNPay redirect timeout (fix for VNPay sandbox timer error)
  useEffect(() => {
    return () => {
      if (vnpayTimeoutRef.current) {
        clearTimeout(vnpayTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (paymentMethodsLoading) return;
    if (!paymentMethods.some(method => method.code === formData.paymentMethod)) {
      setFormData({ paymentMethod: paymentMethods[0]?.code });
    }
  }, [formData.paymentMethod, paymentMethods, paymentMethodsLoading, setFormData]);

  const handleSelectPaymentMethod = (method: 'cod' | 'vnpay' | 'paypal') => {
    if (!paymentMethods.some(available => available.code === method)) return;
    setFormData({ paymentMethod: method });
  };

  const createOrder = async (idempotencyKey: string) => {
    try {
      // ==================== SECURITY FIX ====================
      // Only send cartItems (productId + quantity) + couponCode
      // Backend will recalculate prices from DB, we don't send totalPrice anymore
      // PHASE 3: Include currencyCode for historical accuracy
      const orderPayload = {
        cartItems: items.map((item) => {
          const productId = item.laptop.id || item.laptop._id;
          if (!productId) {
            throw new Error(t('error_invalid_product', 'checkout'));
          }
          return {
            productId,
            quantity: item.quantity,
          };
        }),
        couponCode: couponCode || null,
        customerName: formData.name,
        customerEmail: formData.email.trim() || undefined,
        customerPhone: formData.phone,
        shippingAddress: formData.shippingAddress,
        shippingProvider: formData.selectedShipping?.provider,
        shippingService: formData.selectedShipping?.serviceType,
        paymentMethod: formData.paymentMethod,
        idempotencyKey,
        currencyCode, // PHASE 3: For historical accuracy
      };

      const orderParams = new URLSearchParams({
        lang: locale,
        locale: getIntlLocale(locale),
        currencyCode,
      });
      const orderResponse = await apiCall<{ success: boolean; data?: any }>(`/orders?${orderParams.toString()}`, {
        method: 'POST',
        body: JSON.stringify(orderPayload),
      });

      if (!orderResponse.success) {
        toast.error(t('error_create_order', 'checkout'));
        return null;
      }

      return orderResponse.data._id || orderResponse.data.data?._id;
    } catch (error) {
      throw error;
    }
  };

  const createShipment = async (orderId: string) => {
    try {
      const shipmentPayload = {
        orderId,
        shippingProvider: formData.selectedShipping?.provider,
        shippingService: formData.selectedShipping?.serviceType,
        to_name: formData.shippingAddress?.name,
        to_phone: formData.shippingAddress?.phone,
        to_address: formData.shippingAddress?.address,
        to_district_id: formData.shippingAddress?.districtId,
        to_ward_code: formData.shippingAddress?.wardCode,
        required_note: 'CHOXEMHANGKHONGTHU',
      };

      const shipmentParams = new URLSearchParams({
        lang: locale,
        locale: getIntlLocale(locale),
        currencyCode,
      });
      const shipmentResponse = await apiCall<{ success: boolean; order: unknown }>(`/shipments?${shipmentParams.toString()}`, {
        method: 'POST',
        body: JSON.stringify(shipmentPayload),
      });

      if (!shipmentResponse.success) {
        toast.error(t('error_create_shipment', 'checkout'));
        throw new Error(t('shipment_creation_failed', 'checkout'));
      }

      return shipmentResponse.order;
    } catch (error) {
      throw error;
    }
  };

  const getCheckoutErrorMessage = (error: unknown, fallbackKey: string) => {
    const apiError = error instanceof Error ? error as Error & { code?: string } : null;
    const errorTranslations: Record<string, string> = {
      ORDER_INSUFFICIENT_STOCK: 'error_insufficient_stock',
      CUSTOMER_FIELD_IN_USE: 'error_email_in_use',
      ORDER_CURRENCY_REQUIRED: 'error_currency_required',
      ORDER_CURRENCY_NOT_FOUND: 'error_currency_not_found',
      ORDER_SHIPPING_SELECTION_INVALID: 'error_validate_shipping',
      ORDER_SHIPPING_FEE_UNAVAILABLE: 'error_calculate_shipping',
    };
    const translatedError = apiError?.code ? errorTranslations[apiError.code] : undefined;

    if (translatedError) return t(translatedError, 'checkout');
    if (apiError?.code && apiError.message && !['api_error', 'http_error'].includes(apiError.message)) {
      return `${apiError.message} (${apiError.code})`;
    }
    return t(fallbackKey, 'checkout');
  };

  const handleCOD = async () => {
    if (isLoading || !checkoutSummary) return;

    try {
      setIsLoading(true);

      if (!codIdempotencyKeyRef.current) {
        codIdempotencyKeyRef.current = generateIdempotencyKey();
        storeIdempotencyKey(codIdempotencyKeyRef.current, 'cod_payment');
      }

      const orderId = await createOrder(codIdempotencyKeyRef.current);
      if (!orderId) {
        return;
      }

      const finalizedOrder = await createShipment(orderId);

      clearIdempotencyKey('cod_payment');
      codIdempotencyKeyRef.current = null;

      sessionStorage.setItem('lastOrder', JSON.stringify(finalizedOrder));

      sessionStorage.setItem('paymentInProgress', 'true');
      if (router.isReady) {
        router.push(`/return?method=cod&orderId=${orderId}&status=success`);
      }
    } catch (error) {
      toast.error(getCheckoutErrorMessage(error, 'error_order_processing'));
    } finally {
      setIsLoading(false);
    }
  };

  const handlePayPal = async () => {
    if (isLoading || !checkoutSummary) return;

    try {
      setIsLoading(true);

      if (!paypalIdempotencyKeyRef.current) {
        paypalIdempotencyKeyRef.current = generateIdempotencyKey();
        storeIdempotencyKey(paypalIdempotencyKeyRef.current, 'paypal_payment');
      }

      const orderId = await createOrder(paypalIdempotencyKeyRef.current);
      if (!orderId) {
        toast.error(t('error_order_id', 'checkout'));
        return;
      }

      const paymentParams = new URLSearchParams({
        lang: locale,
        locale: getIntlLocale(locale),
        currencyCode,
      });
      const paymentResponse = await apiCall<{ success: boolean; data?: { redirectUrl?: string } }>(`/payments/initiate?${paymentParams.toString()}`, {
        method: 'POST',
        body: JSON.stringify({
          orderId,
          gateway: 'paypal',
          customerInfo: {
            email: formData.email,
            name: formData.name,
            phone: formData.phone,
          },
        }),
      });

      const redirectUrl = paymentResponse.success ? paymentResponse.data?.redirectUrl : undefined;
      let paypalRedirect: URL | undefined;
      try {
        if (redirectUrl) paypalRedirect = new URL(redirectUrl);
      } catch {
        paypalRedirect = undefined;
      }
      if (!paypalRedirect || paypalRedirect.protocol !== 'https:' || !/(^|\.)paypal\.com$/i.test(paypalRedirect.hostname)) {
        toast.error(t('error_create_payment_link', 'checkout'));
        return;
      }

      await createShipment(orderId);

      sessionStorage.setItem('paymentInProgress', 'true');
      clearIdempotencyKey('paypal_payment');
      paypalIdempotencyKeyRef.current = null;
      window.location.href = paypalRedirect.toString();
    } catch (error) {
      toast.error(getCheckoutErrorMessage(error, 'error_payment_init'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVNPAY = async () => {
    if (isLoading || !checkoutSummary) return;

    try {
      setIsLoading(true);

      if (!vnpayIdempotencyKeyRef.current) {
        vnpayIdempotencyKeyRef.current = generateIdempotencyKey();
        storeIdempotencyKey(vnpayIdempotencyKeyRef.current, 'vnpay_payment');
      }

      const orderId = await createOrder(vnpayIdempotencyKeyRef.current);
      if (!orderId) {
        toast.error(t('error_order_id', 'checkout'));
        return;
      }

      const paymentPayload = {
        orderId,
        gateway: 'vnpay',
        customerInfo: {
          email: formData.email,
          name: formData.name,
          phone: formData.phone,
        },
      };

      const paymentParams = new URLSearchParams({
        lang: locale,
        locale: getIntlLocale(locale),
        currencyCode,
      });
      const paymentResponse = await apiCall<{ success: boolean; data?: any }>(`/payments/initiate?${paymentParams.toString()}`, {
        method: 'POST',
        body: JSON.stringify(paymentPayload),
      });

      if (!paymentResponse.success) {
        clearIdempotencyKey('vnpay_payment');
        vnpayIdempotencyKeyRef.current = null;
        toast.error(t('error_create_payment_link', 'checkout'));
        return;
      }

      const redirectUrl = paymentResponse.data?.redirectUrl;
      if (!redirectUrl) {
        clearIdempotencyKey('vnpay_payment');
        vnpayIdempotencyKeyRef.current = null;
        toast.error(t('error_vnpay_link', 'checkout'));
        return;
      }

      await createShipment(orderId);

      clearIdempotencyKey('vnpay_payment');
      vnpayIdempotencyKeyRef.current = null;

      sessionStorage.setItem('paymentInProgress', 'true');

      // Add 500ms delay để đảm bảo sessionStorage được save
      // Trước khi redirect (fix VNPAY sandbox timeout issue)
      const redirectTimeout = setTimeout(() => {
        window.location.href = redirectUrl;
      }, 500);

      // Timeout 30s - nếu VNPay không load (lỗi timer is not defined), fallback tới result page
      vnpayTimeoutRef.current = setTimeout(() => {
        clearTimeout(redirectTimeout);
        // Kiểm tra xem có vẫn còn trên trang này không
        if (typeof window !== 'undefined' && !window.location.href.includes('/return')) {
          toast.warning(t('vnpay_timeout_fallback', 'checkout'));
          router.push(`/return?method=vnpay&orderId=${orderId}&status=processing`);
        }
      }, 30000);
    } catch (error) {
      clearIdempotencyKey('vnpay_payment');
      vnpayIdempotencyKeyRef.current = null;
      toast.error(getCheckoutErrorMessage(error, 'error_payment_init'));
    } finally {
      setIsLoading(false);
    }
  };

  const selectedMethod = formData.paymentMethod;

  return (
    <div className="space-y-6">
      {/* Price Summary */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6">
          <Wallet className="w-6 h-6 text-blue-600" />
          <h2 className="text-2xl font-bold text-gray-900">{t('order_summary', 'checkout')}</h2>
        </div>

        <div className="space-y-3">
          <div className="flex justify-between text-gray-700">
            <span>{t('items_total', 'checkout')}</span>
            <span className="font-semibold">{checkoutSummary?.formattedItemsPrice}</span>
          </div>
          <div className="flex justify-between text-gray-700">
            <span>{t('shipping_fee', 'checkout')}</span>
            <span className="font-semibold">{checkoutSummary?.formattedShippingFee}</span>
          </div>
          {checkoutSummary?.appliedCoupon && (
            <div className="flex justify-between text-green-700">
              <span>{t('coupon_discount', 'checkout')}</span>
              <span className="font-semibold">-{checkoutSummary.formattedDiscount}</span>
            </div>
          )}
          <div className="flex justify-between text-lg font-bold text-gray-900 pt-3 border-t">
            <span>{t('total_after_discount', 'checkout')}</span>
            <span className="text-red-600">{checkoutSummary?.formattedTotalPrice}</span>
          </div>
        </div>
      </div>

      {/* Payment Methods */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6">
          <CreditCard className="w-6 h-6 text-purple-600" />
          <h2 className="text-2xl font-bold text-gray-900">{t('payment_method_select', 'checkout')}</h2>
        </div>

        <div className="space-y-4">
          {paymentMethodsLoading && <p role="status" className="text-sm text-gray-500">{t('payment_methods_loading', 'checkout')}</p>}
          {paymentMethodsError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t('payment_methods_error', 'checkout')}</p>}
          {!paymentMethodsLoading && !paymentMethodsError && paymentMethods.length === 0 && <p role="status" className="text-sm text-gray-500">{t('payment_methods_empty', 'checkout')}</p>}
          {supportsCod && <>
          {/* COD Option */}
          <button
            type="button"
            aria-pressed={selectedMethod === 'cod'}
            onClick={() => handleSelectPaymentMethod('cod')}
            className={`w-full text-left border-2 rounded-lg p-6 cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
              selectedMethod === 'cod'
                ? 'border-green-600 bg-green-50'
                : 'border-gray-200 hover:border-green-300'
            }`}
          >
            <div className="flex items-start gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <Truck className="w-5 h-5 text-green-600" />
                  <h3 className="font-bold text-gray-900">{paymentMethods.find(method => method.code === 'cod')?.name || t('payment_method_cod', 'orders')}</h3>
                </div>
                <p className="text-sm text-gray-600 mt-1">
                  {paymentMethods.find(method => method.code === 'cod')?.description || t('payment_method_cod_desc', 'orders')}
                </p>
              </div>
            </div>
          </button>
          </>}

          {supportsPaypal && (
            <button
              type="button"
              aria-pressed={selectedMethod === 'paypal'}
              onClick={() => handleSelectPaymentMethod('paypal')}
              className={`w-full text-left border-2 rounded-lg p-6 cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                selectedMethod === 'paypal'
                  ? 'border-blue-600 bg-blue-50'
                  : 'border-gray-200 hover:border-blue-300'
              }`}
            >
              <div className="flex items-start gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="font-bold italic text-blue-700">PayPal</span>
                    <h3 className="font-bold text-gray-900">{t('payment_method_paypal', 'checkout')}</h3>
                  </div>
                  <p className="text-sm text-gray-600 mt-1">
                    {t('payment_method_paypal_desc', 'checkout')}
                  </p>
                </div>
              </div>
            </button>
          )}

          {supportsVnpay && (
            <button
              type="button"
              aria-pressed={selectedMethod === 'vnpay'}
              onClick={() => handleSelectPaymentMethod('vnpay')}
              className={`w-full text-left border-2 rounded-lg p-6 cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                selectedMethod === 'vnpay'
                  ? 'border-blue-600 bg-blue-50'
                  : 'border-gray-200 hover:border-blue-300'
              }`}
            >
              <div className="flex items-start gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-3">
                    <img src="/assets/vnpay.svg" alt={t('vnpay_logo', 'checkout')} className="h-6 w-auto" />
                    <h3 className="font-bold text-gray-900">{paymentMethods.find(method => method.code === 'vnpay')?.name || t('payment_method_vnpay', 'orders')}</h3>
                  </div>
                  <p className="text-sm text-gray-600 mt-1">
                    {paymentMethods.find(method => method.code === 'vnpay')?.description || t('payment_method_vnpay_desc', 'orders')}
                  </p>
                </div>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-8">
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <Button
            type="button"
            onClick={goBack}
            variant="outline"
            className="min-h-11 w-full whitespace-normal px-4 py-3 text-center leading-tight sm:flex-1 sm:px-8"
          >
            {t('back_button', 'checkout')}
          </Button>
          <Button
            onClick={() => {
              if (!selectedMethod) {
                toast.error(t('select_payment_method_error', 'checkout') || t('select_payment_method_error', 'orders'));
                return;
              }

              if (selectedMethod === 'cod') {
                handleCOD();
              } else if (selectedMethod === 'vnpay' && supportsVnpay) {
                handleVNPAY();
              } else if (selectedMethod === 'paypal' && supportsPaypal) {
                handlePayPal();
              }
            }}
            disabled={isLoading || paymentMethodsLoading || paymentMethodsError || paymentMethods.length === 0 || !selectedMethod || !checkoutSummary}
            className="min-h-11 w-full whitespace-normal bg-red-600 px-4 py-3 text-center font-semibold leading-tight text-white hover:bg-red-700 disabled:opacity-50 sm:flex-1 sm:px-8"
          >
            {isLoading ? t('processing', 'checkout') : selectedMethod === 'vnpay' ? t('vnpay_button', 'checkout') : selectedMethod === 'paypal' ? t('paypal_button', 'checkout') : t('confirm_order_button', 'checkout')}
          </Button>
        </div>
      </div>
    </div>
  );
}
