import React from 'react';
import type { PagePermission } from './ProtectedAdminPage';

interface AdminPageOptions {
  permission: PagePermission;
  featureName: string;
}

/**
 * Hàm gắn metadata quản trị cho component trang.
 *
 *
 */
export function withAdminMeta<P extends object>(
  Component: React.ComponentType<P>,
  options: AdminPageOptions
) {
  (Component as any).adminMeta = {
    permission: options.permission,
    featureName: options.featureName,
  };

  return Component;
}

/**
 * @deprecated Dùng withAdminMeta thay thế; hàm này được giữ để tương thích ngược.
 */
export function withAdminLayout<P extends object>(
  Component: React.ComponentType<P>,
  options: AdminPageOptions
) {
  return withAdminMeta(Component, options);
}
