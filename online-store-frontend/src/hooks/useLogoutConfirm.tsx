import { useCallback, useRef, useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../lib/context/AuthContext';
import { getSafeReturnPath, isLoginPath } from '../lib/utils';
import { useRouter } from 'next/router';
import { getLocalUiFallback, useTranslation } from '../lib/i18n';


export const useLogoutConfirm = () => {
  const { logout } = useAuth();
  const { t, locale } = useTranslation();
  const [showConfirm, setShowConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const logoutInFlightRef = useRef(false);
  const [returnTo, setReturnTo] = useState('/');
  const router = useRouter();

  const handleLogoutClick = useCallback(() => {
    if (router?.isReady) {
      setReturnTo(router.asPath || '/');
    }
    setShowConfirm(true);
  }, [router]);

  const handleConfirmLogout = useCallback(async () => {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;
    try {
      setIsLoggingOut(true);
      // Lưu đường dẫn hiện tại trước khi đăng xuất xóa ngữ cảnh route.
      const currentPath = router?.isReady ? (router.asPath || '/') : returnTo;
      await logout();
      setShowConfirm(false);
      // Dùng thông báo thành công riêng để không nhầm với thông báo đăng nhập.
      toast.dismiss('auth-login-success');
      toast.success(getLocalUiFallback(locale, 'logout_successful'), { id: 'auth-logout-success' });
      // Sau khi đăng xuất luôn tới /login và giữ trang hiện tại trong tham số from để có thể quay lại sau khi đăng nhập.
      // Không điều hướng thẳng về trang cũ: trang thường không tự chặn người chưa đăng nhập, còn trang quản trị có thể kẹt ở màn hình tải khi chunk /login tải chậm.
      const target = getSafeReturnPath(currentPath);
      if (router?.isReady && !router.pathname.startsWith('/admin')) {
        void router.push(isLoginPath(target) ? target : `/login?from=${encodeURIComponent(target)}`);
      } else if (!router?.isReady && typeof window !== 'undefined') {
        window.location.assign(isLoginPath(currentPath) ? '/login' : `/login?from=${encodeURIComponent(currentPath)}`);
      }
    } catch (error) {
    } finally {
      logoutInFlightRef.current = false;
      setIsLoggingOut(false);
    }
  }, [logout, router, returnTo, locale]);

  const handleCancel = useCallback(() => {
    setShowConfirm(false);
  }, []);

  const ConfirmDialog = () => {
    if (!showConfirm) return null;

    return (
      <div className="fixed inset-0 z-[2147483647] bg-black/50 flex items-center justify-center">
        <div className="bg-white rounded-lg shadow-lg p-6 max-w-sm mx-4">
          <h2 className="text-lg font-semibold mb-2">{t('logout_confirm_title', 'auth')}</h2>
          <p className="text-gray-600 mb-6">
            {t('logout_confirm_desc', 'auth')}
          </p>
          <div className="flex gap-3 justify-end">
            <button
              onClick={handleCancel}
              disabled={isLoggingOut}
              className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-100 disabled:opacity-50 transition-colors"
            >
              {t('logout_cancel', 'auth')}
            </button>
            <button
              onClick={handleConfirmLogout}
              disabled={isLoggingOut}
              className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors"
            >
              {isLoggingOut ? t('logout_processing', 'auth') : t('logout_button', 'auth')}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return {
    handleLogoutClick,
    ConfirmDialog,
  };
};
