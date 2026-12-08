import React, { useEffect } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../../lib/context/AuthContext';
import { PermissionDenied } from './PermissionDenied';

export type PagePermission =
  | 'admin'
  | 'super-admin'
  | 'manage:products'
  | 'manage:orders'
  | 'manage:customers'
  | 'manage:coupons'
  | 'manage:banners'
  | 'manage:reviews'
  | 'manage:users'
  | 'manage:currency'
  | 'manage:translations';

interface ProtectedAdminPageProps {
  permission: PagePermission;
  children: React.ReactNode;
  featureName: string;
}

export const ProtectedAdminPage: React.FC<ProtectedAdminPageProps> = ({
  permission,
  children,
  featureName,
}) => {
  const { isAdmin, isSuperAdmin, can, isInitialized, user } = useAuth();
  const router = useRouter();



  useEffect(() => {
    if (!isInitialized || user) return;
    if (router.pathname.startsWith('/login')) return;
    void router.replace(`/login?from=${encodeURIComponent(router.asPath)}`);
  }, [isInitialized, user, router]);

  const hasPermission = (() => {
    switch (permission) {
      case 'admin':
        return isAdmin;
      case 'super-admin':
        return isSuperAdmin;
      case 'manage:products':
        return can.manageProducts;
      case 'manage:orders':
        return can.manageOrders;
      case 'manage:customers':
        return can.manageCustomers;
      case 'manage:coupons':
        return can.manageCoupons;
      case 'manage:banners':
        return can.manageBanners;
      case 'manage:reviews':
        return can.manageReviews;
      case 'manage:users':
        return can.manageUsers;
      case 'manage:currency':
        return can.manageCurrency;
      case 'manage:translations':
        return can.manageTranslations;
      default:
        return false;
    }
  })();


  if (!isInitialized || !user) {


    return null;
  }

  if (!hasPermission) {
    // Người đã đăng nhập nhưng thiếu vai trò cần thiết sẽ nhận thông báo rõ ràng thay vì bị chuyển hướng im lặng.
    return <PermissionDenied feature={featureName} />;
  }

  return <>{children}</>;
};
