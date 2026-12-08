import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { authAPI, clearInMemoryAccessToken, setInMemoryAccessToken, clearPersistedRefreshBlockState } from "../api";
import { getImageUrl } from "../utils";

export interface User {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin" | "super-admin";
  phone?: string;
  address?: string;
  profileImage?: string;
  // Access token chỉ lưu trong bộ nhớ; refresh token nằm trong cookie httpOnly.
}

interface AuthContextType {
  user: User | null;
  login: (email: string, password: string) => Promise<boolean>;
  googleLogin: () => Promise<boolean>;
  register: (email: string, password: string, name: string) => Promise<boolean>;
  updateUserProfileImage: (profileImage: string | null) => void;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isRegularAdmin: boolean;
  role: "user" | "admin" | "super-admin" | null;
  can: {
    manageUsers: boolean;
    manageCurrency: boolean;
    manageTranslations: boolean;
    manageProducts: boolean;
    manageOrders: boolean;
    manageCustomers: boolean;
    manageCoupons: boolean;
    manageBanners: boolean;
    manageReviews: boolean;
  };
  isLoading: boolean;
  isInitialized: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const authVersionRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const initializeAuth = async () => {
      const initializationVersion = authVersionRef.current;





      // Trên máy dùng chung, cookie refresh còn sót có thể đăng nhập nhầm tài khoản người dùng trước. sessionStorage mất khi đóng tab nên thiếu cờ phiên nghĩa là phiên duyệt mới và không được tự khôi phục đăng nhập.
      // Đăng nhập sẽ đặt cờ này, vì vậy điều hướng thông thường và tải lại trang vẫn hoạt động.
      let hasLocalSessionFlag = false;
      let isGoogleOAuthCallback = false;
      try {
        hasLocalSessionFlag = sessionStorage.getItem("auth_session_active") === "1";
        isGoogleOAuthCallback = new URLSearchParams(window.location.search).get("oauth") === "google"
          && sessionStorage.getItem("google_oauth_pending") === "1";
        if (isGoogleOAuthCallback) sessionStorage.removeItem("google_oauth_pending");
      } catch {
        // Nếu sessionStorage không khả dụng, từ chối khôi phục phiên để an toàn trên máy dùng chung.
        hasLocalSessionFlag = false;
        isGoogleOAuthCallback = false;
      }
      if (!hasLocalSessionFlag && !isGoogleOAuthCallback) {
        await authAPI.logout().catch(() => {}); // Thu hồi cookie phiên còn sót ở phía máy chủ.
        clearInMemoryAccessToken();
        setUser(null);
        setIsInitialized(true);
        return;
      }

      try {



        // Đặt thời hạn cứng để tránh kẹt ở màn hình tải nếu refresh/getMe bị treo; getMe chỉ dùng phần thời gian còn lại sau refresh.
        const withDeadline = <T,>(p: Promise<T>, ms: number): Promise<T> =>
          Promise.race([
            p,
            new Promise<T>((_, reject) =>
              setTimeout(() => reject(new Error("auth_init_timeout")), ms)
            ),
          ]);

        const refreshResponse = await withDeadline(authAPI.refreshToken(), 10000);
        const newAccessToken = refreshResponse?.accessToken || refreshResponse?.token;

        if (newAccessToken) {
          if (cancelled || authVersionRef.current !== initializationVersion) return;
          setInMemoryAccessToken(newAccessToken);
          const freshUserData = await withDeadline(authAPI.getMe(), 10000);
          if (cancelled || authVersionRef.current !== initializationVersion) return;
          setUser({
            id: freshUserData._id || freshUserData.id,
            email: freshUserData.email,
            name: freshUserData.username || freshUserData.name,
            role: freshUserData.role || "user",
            phone: freshUserData.phone,
            address: freshUserData.address,
            profileImage: getImageUrl(freshUserData.profileImage),
          });
        }
      } catch (error) {
        if (cancelled || authVersionRef.current !== initializationVersion) return;
        clearInMemoryAccessToken();
        setUser(null);
      } finally {
        if (!cancelled) setIsInitialized(true);
      }
    };

    const handleAuthLogout = () => {
      clearInMemoryAccessToken();
      if (!cancelled) setUser(null);
    };

    window.addEventListener("auth:logout", handleAuthLogout);
    void initializeAuth();

    return () => {
      cancelled = true;
      clearInMemoryAccessToken();
      window.removeEventListener("auth:logout", handleAuthLogout);
    };
  }, []);

  const login = async (email: string, password: string): Promise<boolean> => {
    setIsLoading(true);
    try {
      const response = await authAPI.login(email, password);
      const accessToken = response.accessToken || response.token;

      authVersionRef.current += 1;



      try { sessionStorage.setItem("auth_session_active", "1"); } catch {}


      clearPersistedRefreshBlockState();
      // Giữ access token trong bộ nhớ thay vì storage phía trình duyệt để hạn chế rủi ro khi xảy ra XSS.
      setInMemoryAccessToken(accessToken);

      const userData: User = {
        id: response._id || response.id,
        email: response.email,
        name: response.username || response.name || email.split('@')[0],
        role: response.role || "user",
        phone: response.phone,
        address: response.address,
        profileImage: getImageUrl(response.profileImage),

      };
      setUser(userData);
      return true;
    } catch (error) {
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const googleLogin = async (): Promise<boolean> => {
    authVersionRef.current += 1;
    clearPersistedRefreshBlockState();
    setIsLoading(true);
    try {
      const refreshResponse = await authAPI.refreshToken();
      const accessToken = refreshResponse?.accessToken || refreshResponse?.token;

      if (!accessToken) {
        return false;
      }

      try { sessionStorage.setItem("auth_session_active", "1"); } catch {}
      setInMemoryAccessToken(accessToken);
      const freshUserData = await authAPI.getMe();
      const userData: User = {
        id: freshUserData._id || freshUserData.id,
        email: freshUserData.email,
        name: freshUserData.username || freshUserData.name,
        role: freshUserData.role || "user",
        phone: freshUserData.phone,
        address: freshUserData.address,
        profileImage: getImageUrl(freshUserData.profileImage),
      };
      setUser(userData);
      return true;
    } catch (error) {
      setInMemoryAccessToken(null);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (
    email: string,
    password: string,
    name: string
  ): Promise<boolean> => {
    setIsLoading(true);
    try {
      const response = await authAPI.register(name, email, password);
      const accessToken = response.accessToken || response.token;

      authVersionRef.current += 1;
      try { sessionStorage.setItem("auth_session_active", "1"); } catch {}
      clearPersistedRefreshBlockState();
      // Giữ access token trong bộ nhớ thay vì storage phía trình duyệt để hạn chế rủi ro khi xảy ra XSS.
      setInMemoryAccessToken(accessToken);

      const userData: User = {
        id: response._id || response.id,
        email: response.email,
        name: response.username || response.name || name,
        role: response.role || "user",
        phone: response.phone,
        address: response.address,
        profileImage: getImageUrl(response.profileImage),

      };
      setUser(userData);
      return true;
    } catch (error) {
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  /**
 * Luồng đăng xuất an toàn: gọi backend để vô hiệu hóa refresh token, xóa access token và trạng thái người dùng, rồi phát sự kiện đăng xuất cho các context liên quan. Luôn xóa trạng thái phía client kể cả khi request thất bại để tránh giữ phiên đã xác thực.
 */
  const updateUserProfileImage = (profileImage: string | null) => {
    setUser((currentUser) => currentUser ? {
      ...currentUser,
      profileImage: getImageUrl(profileImage),
    } : currentUser);
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      // Gọi backend để vô hiệu hóa refresh token và xóa cookie httpOnly.
      await authAPI.logout();
    } catch (error) {
      // Tiếp tục đăng xuất dù request backend thất bại để không giữ trạng thái xác thực ở client.
    } finally {
      // Luôn xóa toàn bộ trạng thái xác thực kể cả khi request backend thất bại.
      // Xóa access token khỏi bộ nhớ để giảm rủi ro khi xảy ra XSS.
      setInMemoryAccessToken(null);



      try { sessionStorage.removeItem("auth_session_active"); } catch {}



      clearPersistedRefreshBlockState();

      setUser(null);



      const event = new CustomEvent('auth:logout');
      window.dispatchEvent(event);

      setIsLoading(false);
    }
  };

  const isAdmin = user?.role === "admin" || user?.role === "super-admin";
  const isSuperAdmin = user?.role === "super-admin";
  const isRegularAdmin = user?.role === "admin";
  const role = user?.role || null;

  const can = {
    manageUsers: isSuperAdmin,
    manageCurrency: isSuperAdmin,
    manageTranslations: isAdmin,
    manageProducts: isAdmin,
    manageOrders: isAdmin,
    manageCustomers: isAdmin,
    manageCoupons: isAdmin,
    manageBanners: isAdmin,
    manageReviews: isAdmin,
  };

  return (
    <AuthContext.Provider value={{
      user,
      login,
      googleLogin,
      register,
      updateUserProfileImage,
      logout,
      isAdmin,
      isSuperAdmin,
      isRegularAdmin,
      role,
      can,
      isLoading,
      isInitialized,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
