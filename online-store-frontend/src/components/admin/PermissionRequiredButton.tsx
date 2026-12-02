import React from 'react';
import { Button } from '../../components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../components/ui/tooltip';
import { useAuth } from '../../lib/context/AuthContext';
import { useLanguage } from '../../lib/i18n';

type Permission =
  | 'manage:products'
  | 'manage:orders'
  | 'manage:customers'
  | 'manage:coupons'
  | 'manage:banners'
  | 'manage:users'
  | 'manage:currency'
  | 'manage:translations';

interface PermissionRequiredButtonProps extends React.ComponentProps<"button"> {
  permission?: Permission;
  permissionDeniedText?: string;
  children: React.ReactNode;
  variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
  size?: 'default' | 'sm' | 'lg' | 'icon';
}

/**
 * Nút hiển thị tooltip khi người dùng không có quyền cần thiết.
 * Có thể vô hiệu hóa nút khi người dùng không có quyền.
 * 
 */
export const PermissionRequiredButton: React.FC<PermissionRequiredButtonProps> = ({
  permission,
  permissionDeniedText,
  children,
  disabled = false,
  ...props
}) => {
  const { can } = useAuth();
  const { t } = useLanguage();

  // Nếu không chỉ định quyền, hiển thị nút thông thường.
  if (!permission) {
    return (
      <Button disabled={disabled} {...props}>
        {children}
      </Button>
    );
  }


  const hasPermission = (() => {
    switch (permission) {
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

  // Nếu người dùng có quyền, hiển thị nút thông thường.
  if (hasPermission) {
    return (
      <Button disabled={disabled} {...props}>
        {children}
      </Button>
    );
  }

  // Khi người dùng thiếu quyền, hiển thị tooltip giải thích.
  const defaultText = permissionDeniedText || t('permission_denied_action', 'admin');

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="inline-block">
            <Button disabled={true} {...props}>
              {children}
            </Button>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" className="bg-red-600 text-white">
          {defaultText}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
