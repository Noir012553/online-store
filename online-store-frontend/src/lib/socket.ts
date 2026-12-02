import io, { Socket } from 'socket.io-client';
import { getBackendOrigin } from '../config';

let socket: Socket | null = null;
let isConnecting = false;


// Lưu callback theo sự kiện để quản lý listener và tránh đăng ký trùng.
const eventCallbacks = new Map<string, Set<Function>>();


// Ghi lại event đã gắn listener để không đăng ký listener socket trùng lặp.
const attachedEvents = new Set<string>();

const getSocketURL = (): string => {
  if (typeof window === 'undefined') {
    return 'http://localhost:5000';
  }

  const hostname = window.location.hostname;
  if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://localhost:5000';

  const envSocketUrl = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (envSocketUrl && (hostname.endsWith('.vercel.app') || hostname.endsWith('.builderio.xyz') || hostname.endsWith('.builderio.dev'))) {
    return envSocketUrl.replace(/\/+$/, '');
  }

  return getBackendOrigin();
};

export const initSocket = (): Socket => {
  // Dùng lại socket hiện tại nếu đã kết nối hoặc đang kết nối.
  if (socket && (socket.connected || isConnecting)) {
    return socket;
  }

  const socketURL = getSocketURL();

  isConnecting = true;

  socket = io(socketURL, {
    // Dùng cả websocket và polling để tăng khả năng tương thích với Cloudflare Tunnel.
    transports: ['websocket', 'polling'],

    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: 5,

    path: '/socket.io/',
    autoConnect: true,
    forceNew: false,
  });

  socket.on('connect', () => {
    isConnecting = false;

  });

  socket.on('disconnect', (reason) => {

  });

  socket.on('connect_error', (error: any) => {

  });

  socket.on('error', (error: any) => {

  });

  return socket;
};

export const getSocket = (): Socket | null => {
  if (!socket) {
    return initSocket();
  }
  return socket;
};

/**
 * Mỗi event chỉ có một listener socket; listener này phân phối dữ liệu cho các callback đã đăng ký.
 */
const attachSocketListener = (eventName: string) => {
  if (attachedEvents.has(eventName)) {
    return;
  }

  const s = getSocket();
  if (!s) {
    return;
  }


  s.on(eventName, (data) => {

    const callbacks = eventCallbacks.get(eventName);
    if (callbacks) {
      callbacks.forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          if (process.env.NODE_ENV === 'development') {
            console.error(`[Socket] Error in callback for event "${eventName}":`, error);
          }
        }
      });
    }
  });

  attachedEvents.add(eventName);
};

const addEventCallback = (eventName: string, callback: Function) => {
  if (!eventCallbacks.has(eventName)) {
    eventCallbacks.set(eventName, new Set());
  }

  const callbacks = eventCallbacks.get(eventName)!;

  if (!callbacks.has(callback)) {
    callbacks.add(callback);
  }

  attachSocketListener(eventName);

  return () => removeEventCallback(eventName, callback);
};

/**
 * Gỡ callback khỏi một sự kiện.
 * @param eventName - Tên sự kiện
 * @param callback - Hàm callback; nếu bỏ trống thì xóa tất cả
 */
const removeEventCallback = (eventName: string, callback?: Function) => {
  if (!eventCallbacks.has(eventName)) {
    return;
  }

  const callbacks = eventCallbacks.get(eventName)!;

  if (callback) {
    callbacks.delete(callback);
  } else {
    callbacks.clear();
  }

  // Khi sự kiện không còn callback, gỡ listener khỏi socket để có thể đăng ký lại sau này.
  if (callbacks.size === 0 && socket && attachedEvents.has(eventName)) {
    socket.off(eventName);
    attachedEvents.delete(eventName);
  }
};

export const joinAdminRoom = (userData?: { userId: string; role?: string }) => {
  const s = getSocket();
  if (s) {
    if (s.connected) {
      s.emit('join-admin', userData || {});
    } else {
      // Chờ kết nối hoàn tất trước khi tham gia room.
      s.once('connect', () => {
        s.emit('join-admin', userData || {});
      });
    }
  }
};

export const leaveAdminRoom = () => {
  const s = getSocket();
  if (s && s.connected) {
    s.emit('leave-admin');
  }
};

export interface PaymentSuccessEvent {
  type: 'payment-success';
  data: {
    orderId: string;
    isPaid: boolean;
    createdAt: string;
  };
  timestamp: string;
}


export const onPaymentSuccess = (callback: (data: PaymentSuccessEvent) => void) =>
  addEventCallback('payment-success', callback);


export const onOrderUpdated = (callback: (data: any) => void) =>
  addEventCallback('order-updated', callback);


export const onOrderCreated = (callback: (data: any) => void) => {
  addEventCallback('order-created', callback);
};


export const onCustomerCreated = (callback: (data: any) => void) => {
  addEventCallback('customer-created', callback);
};


export const onCustomerUpdated = (callback: (data: any) => void) => {
  addEventCallback('customer-updated', callback);
};


export const onProductCreated = (callback: (data: any) => void) => {
  addEventCallback('product-created', callback);
};


export const onProductUpdated = (callback: (data: any) => void) => {
  addEventCallback('product-updated', callback);
};


export const onCustomerDeleted = (callback: (data: any) => void) => {
  addEventCallback('customer-deleted', callback);
};


export const onCustomerRestored = (callback: (data: any) => void) => {
  addEventCallback('customer-restored', callback);
};


export const onProductDeleted = (callback: (data: any) => void) => {
  addEventCallback('product-deleted', callback);
};


export const onProductRestored = (callback: (data: any) => void) => {
  addEventCallback('product-restored', callback);
};


export const onOrderDeleted = (callback: (data: any) => void) => {
  addEventCallback('order-deleted', callback);
};


export const onOrderRestored = (callback: (data: any) => void) => {
  addEventCallback('order-restored', callback);
};


export const onCouponCreated = (callback: (data: any) => void) => {
  addEventCallback('coupon-created', callback);
};


export const onBannerCreated = (callback: (data: any) => void) => {
  addEventCallback('banner-created', callback);
};


export const onCouponUpdated = (callback: (data: any) => void) => {
  addEventCallback('coupon-updated', callback);
};


export const onBannerUpdated = (callback: (data: any) => void) => {
  addEventCallback('banner-updated', callback);
};


export const onCouponDeleted = (callback: (data: any) => void) => {
  addEventCallback('coupon-deleted', callback);
};


export const onBannerDeleted = (callback: (data: any) => void) => {
  addEventCallback('banner-deleted', callback);
};


export const onCouponRestored = (callback: (data: any) => void) => {
  addEventCallback('coupon-restored', callback);
};


export const onBannerRestored = (callback: (data: any) => void) => {
  addEventCallback('banner-restored', callback);
};

/**
 * Hủy đăng ký sự kiện.
 * Xóa tất cả callback của sự kiện đó.
 */
export const offEvent = (eventName: string, callback?: Function) => {
  removeEventCallback(eventName, callback);
};

/**
 * Ngắt kết nối socket.
 */
export const disconnectSocket = () => {
  if (socket?.connected) {
    socket.disconnect();
  }
  socket = null;
  eventCallbacks.clear();
  attachedEvents.clear();
};
