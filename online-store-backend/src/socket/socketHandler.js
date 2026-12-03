const socketHandler = (io) => {
  io.on('connection', (socket) => {
    const connectionTime = new Date().toISOString().replace('T', ' ');
    const clientIP = socket.handshake.address;


    socket.userData = {
      socketId: socket.id,
      connectedAt: connectionTime,
      clientIP: clientIP,
      userId: null,
      role: null,
    };

    socket.on('join-admin', (data) => {
      socket.join('admin-room');

      const adminInfo = {
        socketId: socket.id,
        userId: data?.userId || 'unknown',
        role: data?.role || 'admin',
        clientIP: clientIP,
      };

      if (data?.userId) {
        socket.userData.userId = data.userId;
        socket.userData.role = data.role || 'admin';
      }

    });

    socket.on('leave-admin', () => {
      socket.leave('admin-room');
    });

    socket.on('disconnect', (reason) => {
      const now = new Date();
      const disconnectTime = now.toISOString().replace('T', ' ');
      const connectionStart = new Date(socket.userData.connectedAt);
      const connectionDuration = now - connectionStart;
      const durationSeconds = Math.round(connectionDuration / 1000);

    });
  });
};

const broadcastNewOrder = (io, orderData) => {


  io.to('admin-room').emit('order-created', {
    type: 'order-created',
    data: orderData,
    timestamp: new Date(),
  });


  io.emit('order-created', {
    type: 'order-created',
    data: orderData,
    timestamp: new Date(),
  });
};

const broadcastPaymentSuccess = (io, paymentData) => {
  const event = {
    type: 'payment-success',
    data: paymentData,
    timestamp: new Date().toISOString(),
  };

  io.to('admin-room').emit('payment-success', event);
  io.except('admin-room').emit('payment-success', event);
};

const broadcastOrderStatusUpdate = (io, orderData) => {

  io.to('admin-room').emit('order-updated', {
    type: 'order-updated',
    data: orderData,
    timestamp: new Date(),
  });


  io.emit('order-updated', {
    type: 'order-updated',
    data: orderData,
    timestamp: new Date(),
  });
};

const broadcastNewCustomer = (io, customerData) => {

  io.to('admin-room').emit('customer-created', {
    type: 'customer-created',
    data: customerData,
    timestamp: new Date(),
  });
};

const broadcastCustomerUpdated = (io, customerData) => {

  io.to('admin-room').emit('customer-updated', {
    type: 'customer-updated',
    data: customerData,
    timestamp: new Date(),
  });
};

const broadcastNewProduct = (io, productData) => {

  io.to('admin-room').emit('product-created', {
    type: 'product-created',
    data: productData,
    timestamp: new Date(),
  });
};

const broadcastProductUpdated = (io, productData) => {

  io.to('admin-room').emit('product-updated', {
    type: 'product-updated',
    data: productData,
    timestamp: new Date(),
  });
};

const broadcastCustomerDeleted = (io, customerId) => {

  io.to('admin-room').emit('customer-deleted', {
    type: 'customer-deleted',
    customerId,
    timestamp: new Date(),
  });
};

const broadcastCustomerRestored = (io, customerData) => {

  io.to('admin-room').emit('customer-restored', {
    type: 'customer-restored',
    data: customerData,
    timestamp: new Date(),
  });
};

const broadcastCouponCreated = (io, couponData) => {
  io.to('admin-room').emit('coupon-created', {
    type: 'coupon-created',
    data: couponData,
    timestamp: new Date(),
  });
};

const broadcastBannerCreated = (io, bannerData) => {

  io.to('admin-room').emit('banner-created', {
    type: 'banner-created',
    data: bannerData,
    timestamp: new Date(),
  });


  io.emit('banner-created', {
    type: 'banner-created',
    data: bannerData,
    timestamp: new Date(),
  });
};

const broadcastCouponUpdated = (io, couponData) => {
  io.to('admin-room').emit('coupon-updated', {
    type: 'coupon-updated',
    data: couponData,
    timestamp: new Date(),
  });
};

const broadcastCouponDeleted = (io, couponId) => {
  io.to('admin-room').emit('coupon-deleted', {
    type: 'coupon-deleted',
    couponId,
    timestamp: new Date(),
  });
};

const broadcastCouponRestored = (io, couponData) => {
  io.to('admin-room').emit('coupon-restored', {
    type: 'coupon-restored',
    data: couponData,
    timestamp: new Date(),
  });
};

const broadcastBannerUpdated = (io, bannerData) => {

  io.to('admin-room').emit('banner-updated', {
    type: 'banner-updated',
    data: bannerData,
    timestamp: new Date(),
  });


  io.emit('banner-updated', {
    type: 'banner-updated',
    data: bannerData,
    timestamp: new Date(),
  });
};

const broadcastProductDeleted = (io, productId) => {

  io.to('admin-room').emit('product-deleted', {
    type: 'product-deleted',
    productId,
    timestamp: new Date(),
  });
};

const broadcastBannerDeleted = (io, bannerId) => {

  io.to('admin-room').emit('banner-deleted', {
    type: 'banner-deleted',
    bannerId,
    timestamp: new Date(),
  });


  io.emit('banner-deleted', {
    type: 'banner-deleted',
    bannerId,
    timestamp: new Date(),
  });
};

const broadcastProductRestored = (io, productData) => {

  io.to('admin-room').emit('product-restored', {
    type: 'product-restored',
    data: productData,
    timestamp: new Date(),
  });
};

const broadcastOrderDeleted = (io, orderId) => {

  io.to('admin-room').emit('order-deleted', {
    type: 'order-deleted',
    orderId,
    timestamp: new Date(),
  });
};

const broadcastOrderRestored = (io, orderData) => {

  io.to('admin-room').emit('order-restored', {
    type: 'order-restored',
    data: orderData,
    timestamp: new Date(),
  });
};

const broadcastBannerRestored = (io, bannerData) => {

  io.to('admin-room').emit('banner-restored', {
    type: 'banner-restored',
    data: bannerData,
    timestamp: new Date(),
  });


  io.emit('banner-restored', {
    type: 'banner-restored',
    data: bannerData,
    timestamp: new Date(),
  });
};

module.exports = {
  socketHandler,
  broadcastNewOrder,
  broadcastPaymentSuccess,
  broadcastOrderStatusUpdate,
  broadcastNewCustomer,
  broadcastCustomerUpdated,
  broadcastCustomerDeleted,
  broadcastCustomerRestored,
  broadcastCouponCreated,
  broadcastBannerCreated,
  broadcastCouponUpdated,
  broadcastBannerUpdated,
  broadcastCouponDeleted,
  broadcastBannerDeleted,
  broadcastCouponRestored,
  broadcastBannerRestored,
  broadcastNewProduct,
  broadcastProductUpdated,
  broadcastProductDeleted,
  broadcastProductRestored,
  broadcastOrderDeleted,
  broadcastOrderRestored,
};
