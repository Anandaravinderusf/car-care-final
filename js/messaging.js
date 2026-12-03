(function () {
  "use strict";

  const CENTER_ROLES = ["center", "manager", "technician"];

  function isCenterUser(user) {
    return user && CENTER_ROLES.includes(user.role) && user.serviceCenterId;
  }

  function canAccess(request, user) {
    return Boolean(request && user && (
      user.role === "owner" && request.ownerId === user.id ||
      isCenterUser(user) && request.serviceCenterId === user.serviceCenterId
    ));
  }

  function requestFor(requestId, user) {
    const request = window.CarCareData.get("serviceRequests").find((item) => item.id === requestId);
    if (!canAccess(request, user)) throw new Error("This conversation is not available to your account.");
    return request;
  }

  function recipientFor(request, user) {
    return user.role === "owner" ? request.serviceCenterId : request.ownerId;
  }

  function isRecipient(message, user) {
    return user.role === "owner"
      ? message.recipientRole === "owner" && message.recipientId === user.id
      : message.recipientRole === "center" && message.serviceCenterId === user.serviceCenterId;
  }

  function threadsFor(user) {
    if (!user || (user.role !== "owner" && !isCenterUser(user))) return [];
    return window.CarCareData.get("serviceRequests")
      .filter((request) => canAccess(request, user))
      .sort((left, right) => new Date(right.updatedAt || right.createdAt || 0) - new Date(left.updatedAt || left.createdAt || 0));
  }

  function messagesFor(requestId, user) {
    requestFor(requestId, user);
    return window.CarCareData.get("messages")
      .filter((message) => message.requestId === requestId)
      .sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt));
  }

  function unreadCount(user) {
    if (!user) return 0;
    return window.CarCareData.get("messages").filter((message) => isRecipient(message, user) && !message.readAt).length;
  }

  function markRead(requestId, user) {
    requestFor(requestId, user);
    const messages = window.CarCareData.get("messages");
    const notifications = window.CarCareData.get("notifications");
    const readAt = new Date().toISOString();
    const updated = messages.map((message) =>
      message.requestId === requestId && isRecipient(message, user) && !message.readAt
        ? Object.assign({}, message, { readAt })
        : message
    );
    const updatedNotifications = notifications.map((notification) =>
      notification.type === "message" && notification.relatedId === requestId && !notification.read &&
      (user.role === "owner" ? notification.recipientId === user.id : notification.serviceCenterId === user.serviceCenterId)
        ? Object.assign({}, notification, { read: true })
        : notification
    );
    if (updated.some((message, index) => message !== messages[index]) ||
        updatedNotifications.some((notification, index) => notification !== notifications[index])) {
      window.CarCareData.saveMany({ messages: updated, notifications: updatedNotifications });
    }
  }

  function send(requestId, user, bodyValue) {
    const request = requestFor(requestId, user);
    const body = String(bodyValue || "").trim();
    if (!body) throw new Error("Enter a message before sending.");
    if (body.length > 2000) throw new Error("Messages must be 2,000 characters or fewer.");
    const senderRole = user.role === "owner" ? "owner" : "center";
    const recipientRole = senderRole === "owner" ? "center" : "owner";
    const recipientId = recipientFor(request, user);
    const createdAt = new Date().toISOString();
    const message = {
      id: "message-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      requestId: request.id,
      vehicleId: request.vehicleId,
      ownerId: request.ownerId,
      serviceCenterId: request.serviceCenterId,
      senderId: user.id,
      senderRole,
      senderName: user.ownerName || user.name || (senderRole === "center" ? "Service Center" : "Vehicle Owner"),
      recipientId,
      recipientRole,
      body,
      createdAt,
      readAt: null
    };
    const notifications = window.CarCareData.get("notifications");
    const notification = {
      id: "notification-" + message.id,
      notificationKey: message.id,
      recipientId,
      recipientRole,
      serviceCenterId: request.serviceCenterId,
      type: "message",
      message: "New message about service request " + (request.orderNumber || request.id) + ".",
      relatedId: request.id,
      createdAt,
      read: false,
      simulated: true
    };
    const updatedRequest = Object.assign({}, request, { updatedAt: createdAt });
    window.CarCareData.saveMany({
      messages: window.CarCareData.get("messages").concat(message),
      notifications: notifications.concat(notification),
      serviceRequests: window.CarCareData.get("serviceRequests").map((item) =>
        item.id === request.id ? updatedRequest : item
      )
    });
    return message;
  }

  window.CarCareMessaging = { canAccess, threadsFor, messagesFor, unreadCount, markRead, send };
}());
