(function () {
  "use strict";

  let session;
  let ownedVehicles = [];
  let selectedVehicleId = null;
  let selectedConversationId = null;
  let vehicleCatalog = [];

  function escape(value) {
    return window.CarCareUI.escapeHtml(value == null ? "" : value);
  }

  function partStatus(part) {
    const vehicle = ownedVehicles.find((item) => item.id === part.vehicleId);
    const status = window.CarCareData.maintenanceStatus(part, vehicle);
    return Object.assign({}, status, { label: status.status });
  }

  function getOwnerParts() {
    const vehicleIds = new Set(ownedVehicles.map((vehicle) => vehicle.id));
    return window.CarCareData.get("parts").filter((part) => vehicleIds.has(part.vehicleId));
  }

  function ownerNotifications() {
    return window.CarCareData.get("notifications")
      .filter((notification) => notification.recipientId === session.id)
      .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
  }

  function notifyForOwnerActivity() {
    const notifications = window.CarCareData.get("notifications");
    const existingKeys = new Set(notifications.map((notification) => notification.notificationKey).filter(Boolean));
    const newNotifications = [];
    const addNotification = (key, type, message, relatedId) => {
      if (existingKeys.has(key) || notifications.some((notification) =>
        !notification.notificationKey && notification.recipientId === session.id &&
        notification.relatedId === relatedId && notification.type === type
      )) return;
      existingKeys.add(key);
      newNotifications.push({
        id: "notification-" + key,
        notificationKey: key,
        recipientId: session.id,
        type,
        message,
        relatedId: relatedId || null,
        createdAt: new Date().toISOString(),
        read: false,
        simulated: true
      });
    };

    if (!session.maintenanceRemindersMuted) {
      getOwnerParts().forEach((part) => {
        const status = partStatus(part);
        if (!status.needsAttention) return;
        const vehicle = ownedVehicles.find((item) => item.id === part.vehicleId);
        const key = "maintenance-" + session.id + "-" + part.id + "-" + part.expiryDate + "-" + part.nextDueAtMileage;
        const reasons = [];
        if (status.daysRemaining !== null && status.daysRemaining <= 30) {
          reasons.push(status.daysRemaining < 0 ? Math.abs(status.daysRemaining) + " days overdue" :
            status.daysRemaining === 0 ? "due today by date" : "due in " + status.daysRemaining + " days");
        }
        if (status.milesRemaining !== null && status.milesRemaining <= 500) {
          reasons.push(status.milesRemaining < 0 ? Math.abs(status.milesRemaining) + " miles overdue" :
            status.milesRemaining === 0 ? "due at the current odometer reading" : "due in " + status.milesRemaining + " miles");
        }
        addNotification(
          key,
          status.status === "Overdue" ? "maintenance-overdue" : "maintenance-upcoming",
          (vehicle ? vehicle.vehicleMake + " " + vehicle.carModel + ": " : "") + part.partName + " maintenance is " + reasons.join(" or ") + ".",
          part.id
        );
      });
    }

    window.CarCareData.get("serviceRequests")
      .filter((request) => request.ownerId === session.id)
      .forEach((request) => {
        const centerName = window.CarCareData.getServiceCenterName(request.serviceCenterId) || "Your service center";
        const statusKey = "-" + (request.updatedAt || request.status);
        const hasCenterStatusNotification = notifications.some((notification) =>
          notification.recipientId === session.id &&
          notification.relatedId === request.id &&
          notification.notificationKey &&
          notification.notificationKey.startsWith("center-") &&
          notification.notificationKey.endsWith(statusKey)
        );
        if (hasCenterStatusNotification) return;
        const key = "request-" + request.id + "-" + request.status;
        let type = request.pickupDate && request.pickupTime ? "appointment" : "service-request";
        let message = request.pickupDate && request.pickupTime
          ? "Your pickup request with " + centerName + " was submitted for " + request.pickupDate + " at " + formatPickupTime(request.pickupTime) + "."
          : request.initiatedBy === "center"
            ? centerName + " sent you a service request."
            : "Your service request " + (request.orderNumber || "") + " is " + serviceRequestStatusLabel(request.status).toLowerCase() + ".";
        if (request.status === "accepted-by-owner") {
          type = "appointment";
          message = "Your pickup appointment with " + centerName + " is scheduled for " +
            (request.pickupDate || "the selected date") + (request.pickupTime ? " at " + formatPickupTime(request.pickupTime) : "") + ".";
        } else if (request.status === "estimate-ready") {
          type = "estimate-ready";
          message = centerName + " has prepared a service estimate for your vehicle.";
        } else if (request.status === "service-completed" || request.status === "completed") {
          type = "service-completed";
          message = centerName + " marked your service as complete.";
        } else if (request.status === "declined") {
          message = "You declined a service request from " + centerName + ".";
        } else if (request.status === "cancelled") {
          message = "Your service request " + (request.orderNumber || "") + " was cancelled.";
        }
        addNotification(key, type, message, request.id);
      });

    const historyIds = new Set(window.CarCareData.get("serviceHistory")
      .filter((item) => item.ownerId === session.id)
      .map((item) => item.id));
    window.CarCareData.get("payments")
      .filter((payment) => payment.paymentSuccessful &&
        (historyIds.has(payment.serviceHistoryId) || payment.ownerId === session.id))
      .forEach((payment) => {
        if (notifications.some((notification) =>
          notification.recipientId === session.id &&
          notification.relatedId === payment.id &&
          notification.notificationKey === "payment-receipt-" + payment.id
        )) return;
        addNotification(
          "payment-" + payment.id,
          "payment-receipt",
          "Payment receipt: " + Number(payment.amount).toFixed(2) + " via " + (payment.method || "online payment") + ".",
          payment.id
        );
      });

    if (newNotifications.length) {
      window.CarCareData.save("notifications", notifications.concat(newNotifications));
    }
  }

  function setUnreadCount(count) {
    ["header-unread-count", "nav-unread-count", "owner-unread-total"].forEach((id) => {
      const element = document.getElementById(id);
      if (element) element.textContent = String(count);
    });
    document.querySelectorAll(".notification-count").forEach((badge) => {
      badge.classList.toggle("hidden", count === 0);
    });
  }

  function renderNotifications(target, limit) {
    const notifications = ownerNotifications();
    const visible = typeof limit === "number" ? notifications.slice(0, limit) : notifications;
    if (!visible.length) {
      target.innerHTML = "<div class=\"owner-empty-state\">You’re all caught up. New vehicle and service updates will appear here.</div>";
      return;
    }
    target.innerHTML = visible.map((notification) => {
      const typeLabels = {
        "maintenance-overdue": "Overdue maintenance",
        "maintenance-upcoming": "Upcoming maintenance",
        "expiry-reminder": "Part expiry reminder",
        "service-reminder": "Service reminder",
        "service-request": "Service request",
        appointment: "Appointment update",
        "vehicle-approved": "Vehicle approved",
        "vehicle-rejected": "Vehicle review",
        message: "New message",
        "estimate-ready": "Estimate ready",
        "service-completed": "Service completed",
        "payment-receipt": "Payment receipt"
      };
      return "<article class=\"owner-notification " + (notification.read ? "" : "unread") + "\">" +
        "<span class=\"owner-notification-icon\" aria-hidden=\"true\">" + notificationIcon(notification.type) + "</span>" +
        "<div class=\"owner-notification-copy\"><strong>" + escape(typeLabels[notification.type] || "Vehicle update") + "</strong>" +
        "<p>" + escape(notification.message) + "</p><small>" + formatTimestamp(notification.createdAt) +
        (notification.simulated || ["expiry-reminder", "service-reminder", "maintenance-overdue", "maintenance-upcoming"].includes(notification.type) ? " · In-app · Email/SMS simulated" : "") + "</small></div>" +
        (notification.read ? "<span class=\"read-label\">Read</span>" : "<button class=\"notification-read-button\" type=\"button\" data-mark-read=\"" + escape(notification.id) + "\">Mark as read</button>") +
        "</article>";
    }).join("");
  }

  function notificationIcon(type) {
    if (type === "payment-receipt") return "$";
    if (type === "service-completed") return "✓";
    if (type === "estimate-ready") return "≋";
    if (type === "service-request") return "↗";
    return "!";
  }

  function formatTimestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
  }

  function renderVehicleCard(vehicle, target) {
    const vehicleParts = window.CarCareData.get("parts").filter((part) => part.vehicleId === vehicle.id);
    const attentionCount = vehicleParts.filter((part) => partStatus(part).needsAttention).length;
    const verified = vehicle.approvalStatus === "approved" && vehicle.verificationStatus === "verified";
    const rejected = vehicle.approvalStatus === "rejected" || vehicle.verificationStatus === "rejected";
    return "<button class=\"owner-vehicle-card\" type=\"button\" data-open-vehicle=\"" + escape(vehicle.id) + "\">" +
      "<span class=\"vehicle-card-icon\" aria-hidden=\"true\">▣</span><span class=\"vehicle-card-content\"><strong>" +
      escape(vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel) + "</strong><small>" + escape(vehicle.registrationNumber || vehicle.vehicleNumber) +
      " · " + (Number.isSafeInteger(vehicle.currentMileage) ? vehicle.currentMileage.toLocaleString() + " mi" : "Mileage not recorded") +
      "</small><span class=\"vehicle-card-status\">" + (!verified
        ? "<span class=\"table-status " + (rejected ? "expired" : "due") + "\">" + (rejected ? "Verification rejected" : "Pending admin verification") + "</span>"
        : "<span class=\"table-status ok\">" + attentionCount + " item" + (attentionCount === 1 ? "" : "s") + " need attention</span>") +
      "</span></span><span class=\"vehicle-card-arrow\" aria-hidden=\"true\">→</span></button>";
  }

  function renderVehicles() {
    const dashboardVehicles = document.getElementById("dashboard-vehicles");
    const vehiclesList = document.getElementById("owner-vehicles-list");
    if (!ownedVehicles.length) {
      const empty = "<div class=\"owner-empty-state\">No vehicles have been added yet. Add your first vehicle to start tracking parts and expiry dates.</div>";
      dashboardVehicles.innerHTML = empty;
      vehiclesList.innerHTML = empty;
      return;
    }
    dashboardVehicles.innerHTML = ownedVehicles.slice(0, 3).map((vehicle) => renderVehicleCard(vehicle)).join("");
    vehiclesList.innerHTML = ownedVehicles.map((vehicle) => renderVehicleCard(vehicle)).join("");
  }

  function renderVehicleDetails(vehicleId) {
    const vehicle = ownedVehicles.find((item) => item.id === vehicleId);
    if (!vehicle) return;
    selectedVehicleId = vehicleId;
    document.getElementById("vehicle-details-panel").classList.remove("hidden");
    document.getElementById("selected-vehicle-title").textContent = vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel;
    document.getElementById("selected-vehicle-meta").textContent =
      "Registration " + (vehicle.registrationNumber || vehicle.vehicleNumber) + " · VIN " + vehicle.vin;
    document.getElementById("selected-vehicle-mileage").textContent =
      Number.isSafeInteger(vehicle.currentMileage) ? vehicle.currentMileage.toLocaleString() + " mi" : "Not recorded";
    document.getElementById("owner-mileage-input").value =
      Number.isSafeInteger(vehicle.currentMileage) ? String(vehicle.currentMileage) : "";
    document.getElementById("owner-mileage-message").textContent = "";
    const verified = vehicle.approvalStatus === "approved" && vehicle.verificationStatus === "verified";
    const rejected = vehicle.approvalStatus === "rejected" || vehicle.verificationStatus === "rejected";
    const verificationNotice = document.getElementById("pending-review-notice");
    verificationNotice.textContent = rejected
      ? "This vehicle was not approved. Contact an administrator before submitting it again."
      : "This vehicle is pending administrator verification. It cannot be scheduled until approved.";
    verificationNotice.classList.toggle("hidden", verified);
    document.getElementById("request-selected-vehicle-service").classList.toggle("hidden", !verified);
    const vehicleParts = window.CarCareData.get("parts").filter((part) => part.vehicleId === vehicle.id);
    const tbody = document.getElementById("selected-vehicle-parts");
    tbody.innerHTML = vehicleParts.map((part) => {
      const status = partStatus(part);
      const dateLabel = status.daysRemaining === null ? "Not set" : window.CarCareUI.formatDate(part.expiryDate) +
        (status.daysRemaining < 0 ? " · " + Math.abs(status.daysRemaining) + "d overdue" :
          status.daysRemaining <= 30 ? " · " + status.daysRemaining + "d" : "");
      const mileageLabel = status.nextDueAtMileage === null ? "Not set" :
        status.nextDueAtMileage.toLocaleString() + " mi" +
        (status.milesRemaining !== null ? " · " + (status.milesRemaining < 0 ? Math.abs(status.milesRemaining) + " mi overdue" : status.milesRemaining + " mi left") : "");
      return "<tr><td><strong>" + escape(part.partName) + "</strong><small class=\"maintenance-interval-note\">Sample interval: " +
        (part.maintenanceIntervalMonths ? escape(part.maintenanceIntervalMonths + " months") : "") +
        (part.maintenanceIntervalMonths && part.maintenanceIntervalMiles ? " / " : "") +
        (part.maintenanceIntervalMiles ? escape(Number(part.maintenanceIntervalMiles).toLocaleString() + " mi") : "") +
        " · confirm with vehicle guidance</small></td><td>" + window.CarCareUI.formatDate(part.installDate) +
        "</td><td>" + dateLabel + "</td><td>" + mileageLabel +
        "</td><td><span class=\"table-status " + status.className + "\">" + status.label + "</span></td></tr>";
    }).join("");
    document.getElementById("no-parts-message").classList.toggle("hidden", vehicleParts.length > 0);
    document.getElementById("vehicle-parts-content").classList.toggle("hidden", !verified);
  }

  function renderHistory() {
    const history = window.CarCareData.get("serviceHistory")
      .filter((item) => item.ownerId === session.id || ownedVehicles.some((vehicle) => vehicle.id === item.vehicleId))
      .sort((left, right) => new Date(right.date) - new Date(left.date));
    const payments = window.CarCareData.get("payments");
    const target = document.getElementById("owner-service-history");
    if (!history.length) {
      target.innerHTML = "<div class=\"owner-empty-state\">No completed services have been recorded for your vehicles yet.</div>";
      return;
    }
    target.innerHTML = history.map((item) => {
      const payment = payments.find((entry) => entry.serviceHistoryId === item.id);
      const vehicle = ownedVehicles.find((entry) => entry.id === item.vehicleId);
      const paymentLabel = payment ? (payment.paymentSuccessful ? "Paid" : "Payment pending") : "No payment record";
      const paymentClass = payment && payment.paymentSuccessful ? "ok" : "due";
      return "<article class=\"owner-history-entry\"><div class=\"history-date\">" + window.CarCareUI.formatDate(item.date) + "</div>" +
        "<div class=\"owner-history-main\"><strong>" + escape(item.serviceCenterName || "Service center") + "</strong>" +
        "<small>" + (vehicle ? escape(vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel) + " · " : "") +
        escape((item.partsChanged || []).join(", ")) + (item.technician ? " · Technician: " + escape(item.technician) : "") + "</small></div>" +
        "<span class=\"history-cost\">$" + Number(item.cost || 0).toFixed(2) + "</span>" +
        "<span class=\"table-status " + paymentClass + "\">" + paymentLabel + "</span></article>";
    }).join("");
  }

  function renderProfile() {
    document.getElementById("profile-name").textContent = session.ownerName || session.name;
    document.getElementById("profile-email").textContent = session.email;
    document.getElementById("profile-phone").textContent = session.phone || "Not provided";
    document.getElementById("profile-address").textContent = session.address || "Not provided";
  }

  function renderReminderBanner() {
    const reminders = getOwnerParts().map((part) => ({ part, status: partStatus(part) }))
      .filter(({ status }) => status.needsAttention);
    const banner = document.getElementById("reminder-banner");
    banner.classList.toggle("hidden", reminders.length === 0);
    if (!reminders.length) return;
    document.getElementById("reminder-banner-title").textContent =
      reminders.length + " maintenance item" + (reminders.length === 1 ? " needs" : "s need") + " your attention";
    document.getElementById("reminder-banner-text").textContent = reminders.map(({ part, status }) => {
      const causes = [];
      if (status.daysRemaining !== null && status.daysRemaining <= 30) {
        causes.push(status.daysRemaining < 0 ? Math.abs(status.daysRemaining) + " days overdue" : status.daysRemaining + " days");
      }
      if (status.milesRemaining !== null && status.milesRemaining <= 500) {
        causes.push(status.milesRemaining < 0 ? Math.abs(status.milesRemaining) + " miles overdue" : status.milesRemaining + " miles");
      }
      return part.partName + " (" + causes.join(" / ") + ")";
    }).join(" · ");
  }

  function initMileageForm() {
    const form = document.getElementById("owner-mileage-form");
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      const message = document.getElementById("owner-mileage-message");
      const mileageValue = form.elements.mileage.value.trim();
      const mileage = Number(mileageValue);
      if (!mileageValue || !Number.isSafeInteger(mileage) || mileage < 0 || mileage > 9999999) {
        message.textContent = "Enter a whole odometer reading from 0 to 9,999,999.";
        return;
      }
      try {
        window.CarCareData.updateVehicleMileage(selectedVehicleId, mileage, session.id);
        ownedVehicles = window.CarCareData.get("vehicles").filter((vehicle) => vehicle.ownerId === session.id);
        renderVehicles();
        renderVehicleDetails(selectedVehicleId);
        renderRequestOptionsForVehicle(document.getElementById("request-vehicle").value);
        notifyForOwnerActivity();
        refreshNotificationViews();
        renderReminderBanner();
        window.CarCareUI.toast("Odometer reading updated.", "success");
      } catch (error) {
        message.textContent = error.message;
      }
    });
  }

  function setActiveView(viewName) {
    document.querySelectorAll("[data-owner-view]").forEach((view) => {
      const active = view.dataset.ownerView === viewName;
      view.hidden = !active;
      view.classList.toggle("active", active);
    });
    document.querySelectorAll(".owner-nav-link").forEach((button) => {
      button.classList.toggle("active", button.dataset.ownerTab === viewName);
    });
    if (viewName === "notifications") renderNotifications(document.getElementById("all-notifications"));
    if (viewName === "notifications") document.getElementById("mute-maintenance-reminders").checked = Boolean(session.maintenanceRemindersMuted);
    if (viewName === "requests") renderServiceRequests();
    if (viewName === "messages") renderOwnerConversations(selectedConversationId);
    if (viewName === "history") renderHistory();
    if (viewName === "profile") renderProfile();
    window.scrollTo(0, 0);
  }

  function refreshNotificationViews() {
    const notifications = ownerNotifications();
    const unreadCount = notifications.filter((notification) => !notification.read).length;
    setUnreadCount(unreadCount);
    document.getElementById("owner-message-unread").textContent = String(window.CarCareMessaging.unreadCount(session));
    document.getElementById("owner-request-count").textContent = String(activeOwnerRequests().length);
    renderNotifications(document.getElementById("dashboard-notifications"), 4);
    if (!document.getElementById("owner-notifications").hidden) {
      renderNotifications(document.getElementById("all-notifications"));
    }
  }

  function populateCatalogSelects() {
    const makeSelect = document.getElementById("catalog-make");
    const makes = Array.from(new Set(vehicleCatalog.map((entry) => entry.make))).sort();
    makeSelect.innerHTML = "<option value=\"\">Choose a make</option>" + makes.map((make) =>
      "<option value=\"" + escape(make) + "\">" + escape(make) + "</option>"
    ).join("");
    updateModels();
  }

  function updateModels() {
    const make = document.getElementById("catalog-make").value;
    const models = Array.from(new Set(vehicleCatalog.filter((entry) => entry.make === make).map((entry) => entry.model))).sort();
    const modelSelect = document.getElementById("catalog-model");
    modelSelect.innerHTML = "<option value=\"\">Choose a model</option>" + models.map((model) =>
      "<option value=\"" + escape(model) + "\">" + escape(model) + "</option>"
    ).join("");
    updateYears();
  }

  function updateYears() {
    const make = document.getElementById("catalog-make").value;
    const model = document.getElementById("catalog-model").value;
    const years = Array.from(new Set(vehicleCatalog.filter((entry) => entry.make === make && entry.model === model).map((entry) => String(entry.year)))).sort().reverse();
    document.getElementById("catalog-year").innerHTML = "<option value=\"\">Choose a year</option>" + years.map((year) =>
      "<option value=\"" + escape(year) + "\">" + escape(year) + "</option>"
    ).join("");
  }

  function getServiceCenters(vehicle) {
    const users = window.CarCareData.get("users");
    const centerMap = new Map();
    users.filter((user) => ["center", "manager", "technician"].includes(user.role) && user.serviceCenterId)
      .forEach((user) => {
        if (!centerMap.has(user.serviceCenterId)) {
          centerMap.set(user.serviceCenterId, {
            id: user.serviceCenterId,
            name: user.serviceCenterName || user.name,
            address: user.serviceCenterAddress || "",
            demoLocation: user.demoLocation || "Cedar Grove sample point",
            demoDistanceMiles: Number.isFinite(Number(user.demoDistanceMiles)) ? Number(user.demoDistanceMiles) : 4.2
          });
        }
      });
    const centers = Array.from(centerMap.values());
    const pastService = window.CarCareData.get("serviceHistory")
      .filter((item) => item.vehicleId === vehicle.id && item.serviceCenterId)
      .sort((left, right) => new Date(right.date) - new Date(left.date))[0];
    const recommendedId = pastService ? pastService.serviceCenterId : vehicle.assignedCenterId;
    centers.sort((left, right) =>
      left.demoDistanceMiles - right.demoDistanceMiles || left.name.localeCompare(right.name)
    );
    const nearestId = centers[0] && centers[0].id;
    return centers.map((center) => {
      const reasons = [];
      if (center.id === nearestId) reasons.push("Nearest by simulated sample distance");
      if (center.id === recommendedId) {
        reasons.push(pastService && pastService.serviceCenterId === center.id
          ? "Previously serviced this vehicle"
          : "Recommended for your registered vehicle");
      }
      if (!reasons.length) reasons.push("Alternative service center");
      return Object.assign({}, center, { reason: reasons.join(" · ") });
    });
  }

  function updateRequestVehicleChoices(preferredVehicleId) {
    const approvedVehicles = ownedVehicles.filter((vehicle) =>
      vehicle.approvalStatus === "approved" && vehicle.verificationStatus === "verified"
    );
    const pendingVehicles = ownedVehicles.filter((vehicle) => !approvedVehicles.includes(vehicle));
    const options = ["<option value=\"\">Choose a vehicle</option>"]
      .concat(approvedVehicles.map((vehicle) =>
        "<option value=\"" + escape(vehicle.id) + "\">" + escape(vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel + " · " + (vehicle.registrationNumber || vehicle.vehicleNumber)) + "</option>"
      ))
      .concat(pendingVehicles.map((vehicle) =>
        "<option value=\"\" disabled>" + escape(vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel + " · " +
          (vehicle.approvalStatus === "rejected" || vehicle.verificationStatus === "rejected" ? "Verification rejected" : "Pending admin verification")) + "</option>"
      ));
    const selector = document.getElementById("request-vehicle");
    selector.innerHTML = options.join("");
    document.getElementById("request-verification-help").classList.toggle("hidden", approvedVehicles.length > 0);
    if (preferredVehicleId && approvedVehicles.some((vehicle) => vehicle.id === preferredVehicleId)) {
      selector.value = preferredVehicleId;
    }
    renderRequestOptionsForVehicle(selector.value);
  }

  function renderRequestOptionsForVehicle(vehicleId) {
    const partsTarget = document.getElementById("request-parts-options");
    const centersTarget = document.getElementById("request-centers-options");
    const pendingWarning = document.getElementById("request-pending-warning");
    const vehicle = ownedVehicles.find((item) => item.id === vehicleId);
    const verified = vehicle && vehicle.approvalStatus === "approved" && vehicle.verificationStatus === "verified";
    pendingWarning.textContent = vehicle && (vehicle.approvalStatus === "rejected" || vehicle.verificationStatus === "rejected")
      ? "This vehicle was not approved and cannot be scheduled."
      : "This vehicle is pending administrator verification and cannot be scheduled.";
    pendingWarning.classList.toggle("hidden", !vehicle || verified);

    if (!vehicle || !verified) {
      partsTarget.innerHTML = "<p class=\"owner-empty-state\">" + (vehicle
        ? "Only administrator-approved, verified vehicles can be scheduled."
        : "Choose an approved vehicle to see its parts.") + "</p>";
      centersTarget.innerHTML = "<p class=\"owner-empty-state\">Service center options will appear after you choose an approved vehicle.</p>";
      return;
    }

    const parts = window.CarCareData.get("parts").filter((part) => part.vehicleId === vehicle.id);
    partsTarget.innerHTML = parts.length ? parts.map((part) => {
      const status = partStatus(part);
      const checked = status.needsAttention ? " checked" : "";
      return "<label class=\"request-part-option\"><input type=\"checkbox\" name=\"requestPart\" value=\"" + escape(part.id) + "\"" + checked + "><span><strong>" + escape(part.partName) + "</strong><small>" + status.label + " · date " + window.CarCareUI.formatDate(part.expiryDate) +
        (status.nextDueAtMileage !== null ? " · " + status.nextDueAtMileage.toLocaleString() + " mi" : "") + "</small></span></label>";
    }).join("") : "<p class=\"owner-empty-state\">No part records found. Describe the issue in the notes field.</p>";

    const centers = getServiceCenters(vehicle);
    centersTarget.innerHTML = centers.length ? centers.map((center, index) =>
      "<label class=\"request-center-option " + (index === 0 ? "recommended" : "") + "\"><input type=\"radio\" name=\"serviceCenterId\" value=\"" + escape(center.id) + "\"" + (index === 0 ? " checked" : "") + "><span><strong>" + escape(center.name) + (index === 0 ? " <em>Recommended</em>" : "") + "</strong><small>" + escape(center.reason) + " · " + center.demoDistanceMiles.toFixed(1) + " simulated mi from " + escape(center.demoLocation) + (center.address ? " · " + escape(center.address) : "") + "</small></span></label>"
    ).join("") : "<p class=\"owner-empty-state\">No service centers are available. Please try again later.</p>";
  }

  function requestOrderNumber() {
    const year = new Date().getFullYear();
    const prefix = "CC-" + year + "-";
    const usedNumbers = window.CarCareData.get("serviceRequests")
      .map((request) => request.orderNumber)
      .filter((number) => typeof number === "string" && number.startsWith(prefix))
      .map((number) => Number(number.slice(prefix.length)))
      .filter(Number.isFinite);
    const nextNumber = (usedNumbers.length ? Math.max(...usedNumbers) : 0) + 1;
    return prefix + String(nextNumber).padStart(5, "0");
  }

  function appointmentConflict(serviceCenterId, date, time, excludeRequestId) {
    return window.CarCareData.get("serviceRequests").some((request) =>
      request.id !== excludeRequestId &&
      request.serviceCenterId === serviceCenterId &&
      request.pickupDate === date &&
      request.pickupTime === time &&
      !["completed", "service-completed", "paid", "declined", "cancelled"].includes(request.status)
    );
  }

  function validPickupDateTime(date, time, serviceCenterId, excludeRequestId) {
    if (!date) return "Choose a preferred pickup date.";
    if (!time) return "Choose a preferred pickup time.";
    const dateParts = /^\d{4}-\d{2}-\d{2}$/.exec(date);
    const parsedDate = dateParts ? new Date(date + "T00:00:00") : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || localDateString(parsedDate) !== date) {
      return "Enter a valid pickup date.";
    }
    const today = new Date();
    const todayString = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
    if (date < todayString) return "Pickup date must be today or a future date.";
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
    if (!match) return "Enter a valid pickup time.";
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (minutes < 8 * 60 || minutes > 17 * 60) return "Pickup times must be between 8:00 AM and 5:00 PM.";
    if (date === todayString) {
      const nowMinutes = today.getHours() * 60 + today.getMinutes();
      if (minutes < nowMinutes) return "Choose a pickup time later than the current time.";
    }
    if (serviceCenterId && appointmentConflict(serviceCenterId, date, time, excludeRequestId)) {
      return "That service center already has an appointment at this time. Choose another slot.";
    }
    return "";
  }

  function serviceRequestStatusLabel(status) {
    const labels = {
      requested: "Requested",
      "accepted-by-owner": "Accepted by Owner",
      "car-picked-up": "Car Picked Up",
      "inspection-pending": "Car Picked Up",
      "estimate-sent": "Inspected / Estimate Sent",
      "estimate-ready": "Inspected / Estimate Sent",
      "parts-confirmed": "Parts Confirmed",
      "in-service": "In Service",
      completed: "Completed",
      "service-completed": "Completed",
      paid: "Paid",
      declined: "Declined",
      cancelled: "Cancelled"
    };
    return labels[status] || "Requested";
  }

  const requestSteps = [
    ["requested", "Requested"],
    ["accepted-by-owner", "Accepted by Owner"],
    ["car-picked-up", "Car Picked Up"],
    ["estimate-sent", "Inspected / Estimate Sent"],
    ["parts-confirmed", "Parts Confirmed"],
    ["in-service", "In Service"],
    ["completed", "Completed"],
    ["paid", "Paid"]
  ];

  function requestProgressMarkup(request) {
    if (["declined", "cancelled"].includes(request.status)) {
      return "<div class=\"request-terminal-status " + escape(request.status) + "\">" + serviceRequestStatusLabel(request.status) + "</div>";
    }
    const aliases = { "inspection-pending": "car-picked-up", "estimate-ready": "estimate-sent", "service-completed": "completed" };
    const status = aliases[request.status] || request.status;
    let currentIndex = requestSteps.findIndex((step) => step[0] === status);
    if (currentIndex < 0) currentIndex = 0;
    return "<ol class=\"request-progress\">" + requestSteps.map((step, index) =>
      "<li class=\"" + (index < currentIndex ? "complete" : index === currentIndex ? "current" : "") + "\"><span>" +
      (index < currentIndex ? "✓" : String(index + 1)) + "</span><small>" + step[1] + "</small></li>"
    ).join("") + "</ol>";
  }

  function renderServiceRequests() {
    const requests = window.CarCareData.get("serviceRequests")
      .filter((request) => request.ownerId === session.id)
      .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
    const target = document.getElementById("owner-request-list");
    if (!requests.length) {
      target.innerHTML = "<section class=\"owner-panel\"><div class=\"owner-empty-state\">No service requests yet. Request a pickup when a vehicle needs attention.</div></section>";
      return;
    }
    const centers = getServiceCenters(ownedVehicles[0] || { id: "" });
    const html = requests.map((request) => {
      const vehicle = ownedVehicles.find((item) => item.id === request.vehicleId);
      const center = centers.find((item) => item.id === request.serviceCenterId);
      const centerName = center ? center.name : window.CarCareData.getServiceCenterName(request.serviceCenterId) || "Service center";
      const requestedParts = (request.requestedParts || []).map((partId) => {
        const part = window.CarCareData.get("parts").find((entry) => entry.id === partId);
        return part ? part.partName : partId;
      });
      const serviceOptions = (request.serviceOptions || []).map((option) => ({
        inspection: "Inspection / diagnostics",
        "routine-maintenance": "Routine maintenance",
        repair: "Repair"
      }[option] || option));
      const isIncoming = request.initiatedBy === "center" && request.status === "requested";
      const canCancel = request.initiatedBy !== "center" && ["requested", "accepted-by-owner"].includes(request.status);
      const estimateItems = Array.isArray(request.estimateItems) ? request.estimateItems : [];
      const canConfirmEstimate = ["estimate-ready", "estimate-sent"].includes(request.status) && estimateItems.length > 0;
      const isCompleted = ["completed", "service-completed"].includes(request.status);
      const isPaid = request.status === "paid";
      const requestPayments = window.CarCareData.get("payments").filter((payment) => payment.serviceRequestId === request.id && payment.paymentSuccessful);
      const reports = window.CarCareData.get("reports").filter((report) => report.serviceRequestId === request.id && report.ownerId === session.id);
      const estimateMarkup = canConfirmEstimate
        ? "<form class=\"owner-estimate-confirmation\" data-estimate-confirm=\"" + escape(request.id) + "\"><h3>Service estimate</h3><p>Select the parts you approve for service. The total updates with your selection.</p><div class=\"owner-estimate-options\">" +
          estimateItems.map((item) => "<label class=\"owner-estimate-option\"><input type=\"checkbox\" name=\"approvedEstimateItem\" value=\"" + escape(item.id) + "\"><span><strong>" + escape(item.partName) + "</strong><small>Part $" + Number(item.partCost || 0).toFixed(2) + " · Labor $" + Number(item.laborCost || 0).toFixed(2) + "</small></span><b>$" + (Number(item.partCost || 0) + Number(item.laborCost || 0)).toFixed(2) + "</b></label>").join("") +
          "</div><p class=\"owner-estimate-total\">Selected estimate total <strong data-owner-estimate-total>$0.00</strong></p><div class=\"form-message\" data-estimate-message role=\"status\"></div><div class=\"owner-form-actions\"><button class=\"button button-primary button-small\" type=\"submit\">Confirm Service</button><button class=\"button button-outline button-small\" type=\"button\" data-cancel-service=\"" + escape(request.id) + "\">Cancel Service</button></div></form>"
        : "";
      const paymentMarkup = isCompleted
        ? paymentFormMarkup(request)
        : "";
      const receiptMarkup = isPaid && requestPayments.length
        ? receiptMarkupFor(request, requestPayments[requestPayments.length - 1])
        : "";
      const reportMarkup = isPaid
        ? (reports.length ? reportReceiptMarkup(reports[0]) : reportFormMarkup(request))
        : "";
      const pickupInfo = request.pickupDate && request.pickupTime
        ? "<p class=\"request-pickup-info\"><strong>Pickup:</strong> " + window.CarCareUI.formatDate(request.pickupDate) + " at " + escape(formatPickupTime(request.pickupTime)) + (request.pickupAddress ? " · " + escape(request.pickupAddress) : "") + "</p>"
        : "";
      return "<article class=\"owner-request-card\" data-request-card=\"" + escape(request.id) + "\">" +
        "<div class=\"owner-request-card-heading\"><div><p class=\"eyebrow\">" + (request.initiatedBy === "center" ? "SERVICE CENTER REQUEST" : "YOUR REQUEST") + "</p><h2>" +
        escape(request.orderNumber || request.id) + "</h2><p>" + escape(vehicle ? vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel : "Vehicle") +
        " · " + escape(centerName) + "</p></div><span class=\"table-status " + (["declined", "cancelled"].includes(request.status) ? "expired" : request.status === "paid" ? "ok" : "due") + "\">" + serviceRequestStatusLabel(request.status) + "</span></div>" +
        (requestedParts.length ? "<p class=\"request-parts-summary\"><strong>Requested checks:</strong> " + escape(requestedParts.join(", ")) + "</p>" : "") +
        (serviceOptions.length ? "<p class=\"request-parts-summary\"><strong>Service options:</strong> " + escape(serviceOptions.join(", ")) + "</p>" : "") +
        (request.issue ? "<p class=\"request-parts-summary\"><strong>Notes:</strong> " + escape(request.issue) + "</p>" : "") + pickupInfo +
        estimateMarkup +
        paymentMarkup + receiptMarkup + reportMarkup +
        requestProgressMarkup(request) +
        (isIncoming ? "<div class=\"incoming-request-actions\"><button class=\"button button-primary button-small\" type=\"button\" data-accept-request=\"" + escape(request.id) + "\">Accept and choose pickup</button><button class=\"button button-outline button-small\" type=\"button\" data-decline-request=\"" + escape(request.id) + "\">Decline</button></div>" : "") +
        "<div class=\"request-cancel-action\"><button class=\"link-button\" type=\"button\" data-open-thread=\"" + escape(request.id) + "\">Message " + escape(centerName) + (window.CarCareMessaging.unreadCount(session) && window.CarCareMessaging.messagesFor(request.id, session).some((message) => message.recipientRole === "owner" && message.recipientId === session.id && !message.readAt) ? " · Unread" : "") + "</button></div>" +
        (canCancel ? "<div class=\"request-cancel-action\"><button class=\"link-button\" type=\"button\" data-cancel-request=\"" + escape(request.id) + "\">Cancel request</button></div>" : "") +
        "<form class=\"center-accept-form hidden\" data-accept-form=\"" + escape(request.id) + "\" novalidate><p class=\"owner-inline-note\">Choose a pickup slot between 8:00 AM and 5:00 PM.</p><label>Pickup date<input name=\"pickupDate\" type=\"date\" min=\"" + escape(localDateString()) + "\" required></label><label>Pickup time<input name=\"pickupTime\" type=\"time\" min=\"08:00\" max=\"17:00\" required></label><label>Pickup address<input name=\"pickupAddress\" type=\"text\" value=\"" + escape(session.address || "") + "\" required></label><div class=\"form-message\" data-accept-message role=\"status\"></div><button class=\"button button-primary button-small\" type=\"submit\">Confirm pickup</button></form>" +
        "</article>";
    }).join("");
    target.innerHTML = html;
  }

  function renderOwnerConversations(activeRequestId) {
    const list = document.getElementById("owner-conversation-list");
    const panel = document.getElementById("owner-conversation-panel");
    const requests = window.CarCareMessaging.threadsFor(session);
    if (!requests.length) {
      list.innerHTML = "<div class=\"owner-panel\"><div class=\"owner-empty-state\">Conversations with service centers appear after a service request is created.</div></div>";
      panel.classList.add("hidden");
      return;
    }
    list.innerHTML = requests.map((request) => {
      const vehicle = ownedVehicles.find((item) => item.id === request.vehicleId);
      const unread = window.CarCareMessaging.messagesFor(request.id, session).some((message) =>
        message.recipientRole === "owner" && message.recipientId === session.id && !message.readAt
      );
      return "<article class=\"owner-conversation-card\"><div><strong>" + escape(window.CarCareData.getServiceCenterName(request.serviceCenterId) || "Service center") +
        "</strong><small>" + escape(vehicle ? vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel : "Vehicle") +
        " · " + escape(request.orderNumber || request.id) + (unread ? " · Unread" : "") +
        "</small></div><button class=\"button button-outline button-small\" type=\"button\" data-open-thread=\"" + escape(request.id) + "\">Open conversation</button></article>";
    }).join("");
    if (!activeRequestId || !requests.some((request) => request.id === activeRequestId)) {
      panel.classList.add("hidden");
      panel.innerHTML = "";
      return;
    }
    window.CarCareMessaging.markRead(activeRequestId, session);
    const request = requests.find((item) => item.id === activeRequestId);
    const vehicle = ownedVehicles.find((item) => item.id === request.vehicleId);
    const messages = window.CarCareMessaging.messagesFor(activeRequestId, session);
    panel.classList.remove("hidden");
    panel.innerHTML = "<div class=\"owner-panel-heading\"><div><p class=\"eyebrow\">CONVERSATION · " + escape(request.orderNumber || request.id) +
      "</p><h2>" + escape(window.CarCareData.getServiceCenterName(request.serviceCenterId) || "Service center") +
      "</h2><p>" + escape(vehicle ? vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel : "Vehicle") +
      "</p></div><button class=\"button button-quiet button-small\" type=\"button\" data-close-thread>Close</button></div>" +
      "<div class=\"conversation-history\">" + (messages.length ? messages.map((message) =>
        "<article class=\"conversation-message " + (message.senderRole === "owner" ? "sent" : "received") + "\"><strong>" + escape(message.senderName) +
        "</strong><p>" + escape(message.body) + "</p><small>" + formatTimestamp(message.createdAt) + "</small></article>"
      ).join("") : "<div class=\"owner-empty-state\">No messages yet. Send a message to start the conversation.</div>") + "</div>" +
      "<form class=\"conversation-compose\" data-message-form=\"" + escape(activeRequestId) + "\"><label for=\"owner-message-input\">Message</label><textarea id=\"owner-message-input\" name=\"body\" maxlength=\"2000\" rows=\"3\" required></textarea><p class=\"form-message\" data-message-error role=\"status\" aria-live=\"polite\"></p><button class=\"button button-primary button-small\" type=\"submit\">Send message</button></form>";
    document.getElementById("owner-message-unread").textContent = String(window.CarCareMessaging.unreadCount(session));
  }

  function selectedEstimateItems(request, allWhenUnselected) {
    const items = Array.isArray(request.estimateItems) ? request.estimateItems : [];
    if (!Array.isArray(request.selectedPartsForService)) return items;
    const selected = new Set(request.selectedPartsForService);
    const filtered = items.filter((item) => selected.has(item.id));
    return filtered.length || !allWhenUnselected ? filtered : items;
  }

  function paymentAmount(request, items) {
    if (!items.length) return Number.isFinite(Number(request.serviceCost)) ? Number(request.serviceCost) : 0;
    const cents = items.reduce((total, item) =>
      total + Math.round(Number(item.partCost || 0) * 100) + Math.round(Number(item.laborCost || 0) * 100), 0);
    return cents / 100;
  }

  function paymentInvoiceMarkup(request, items) {
    const lines = items.map((item) =>
      "<tr><td>" + escape(item.partName) + "</td><td>$" + Number(item.partCost || 0).toFixed(2) + "</td><td>$" + Number(item.laborCost || 0).toFixed(2) + "</td><td>$" + ((Math.round(Number(item.partCost || 0) * 100) + Math.round(Number(item.laborCost || 0) * 100)) / 100).toFixed(2) + "</td></tr>"
    ).join("");
    return "<div class=\"owner-invoice\"><div class=\"owner-invoice-heading\"><div><small>INVOICE</small><strong>" + escape(request.orderNumber || request.id) + "</strong></div><span>Service completed</span></div><div class=\"owner-table-wrap\"><table class=\"owner-table\"><thead><tr><th>Damaged part</th><th>Part cost</th><th>Labor</th><th>Total</th></tr></thead><tbody>" +
      (lines || "<tr><td colspan=\"4\">Service total</td></tr>") +
      "</tbody></table></div><p class=\"owner-invoice-total\">Amount due <strong>$" + paymentAmount(request, items).toFixed(2) + "</strong></p></div>";
  }

  function paymentFormMarkup(request) {
    const items = selectedEstimateItems(request, true);
    const amount = paymentAmount(request, items);
    return "<section class=\"owner-payment-panel\" data-payment-panel=\"" + escape(request.id) + "\"><div class=\"owner-payment-heading\"><div><p class=\"eyebrow\">ONLINE PAYMENT</p><h3>Complete payment</h3></div><span class=\"simulated-payment-label\">Simulated payment - no real money is charged.</span></div><p class=\"owner-inline-note\">Use fictional test entries only. Never enter real bank, UPI, or card information; payment details are not sent to a provider.</p>" +
      paymentInvoiceMarkup(request, items) +
      "<form data-payment-form=\"" + escape(request.id) + "\" data-payment-amount=\"" + amount.toFixed(2) + "\" novalidate>" +
      "<div class=\"payment-method-tabs\" role=\"tablist\" aria-label=\"Payment method\"><button type=\"button\" class=\"active\" data-payment-method-tab=\"banking\" aria-selected=\"true\">Net Banking</button><button type=\"button\" data-payment-method-tab=\"upi\" aria-selected=\"false\">UPI</button><button type=\"button\" data-payment-method-tab=\"card\" aria-selected=\"false\">Card</button></div>" +
      "<input type=\"hidden\" name=\"paymentMethod\" value=\"banking\">" +
      "<div class=\"payment-method-panel\" data-payment-method-panel=\"banking\"><label>Choose your bank<select name=\"bank\"><option value=\"\">Select a bank</option><option>Demo National Bank</option><option>Community Credit Union</option><option>Metro Bank</option><option>First City Bank</option></select></label><label>Simulated user ID<input name=\"bankUserId\" autocomplete=\"off\" placeholder=\"e.g. demo.user\"></label></div>" +
      "<div class=\"payment-method-panel hidden\" data-payment-method-panel=\"upi\"><label>UPI ID<input name=\"upiId\" autocomplete=\"off\" placeholder=\"name@bank\"></label><small>Enter an ID in the format name@bank.</small></div>" +
      "<div class=\"payment-method-panel hidden\" data-payment-method-panel=\"card\"><label>Name on card<input name=\"cardName\" autocomplete=\"cc-name\" placeholder=\"Demo cardholder\"></label><label>Simulated card number<input name=\"cardNumber\" inputmode=\"numeric\" autocomplete=\"off\" placeholder=\"4242 4242 4242 4242\"></label><small>Demo card details only. Do not enter real payment information.</small></div>" +
      "<label class=\"payment-failure-option\"><input type=\"checkbox\" name=\"simulateFailure\"><span>Simulate a failed payment</span></label>" +
      "<div class=\"form-message\" data-payment-message role=\"status\" aria-live=\"polite\"></div><button class=\"button button-primary\" type=\"submit\">Pay Now · $" + amount.toFixed(2) + "</button></form></section>";
  }

  function receiptMarkupFor(request, payment) {
    return "<section class=\"owner-payment-receipt\"><p class=\"eyebrow\">PAYMENT RECEIPT</p><h3>Payment successful</h3><dl><div><dt>Order number</dt><dd>" + escape(request.orderNumber || request.id) + "</dd></div><div><dt>Transaction ID</dt><dd>" + escape(payment.transactionId) + "</dd></div><div><dt>Amount paid</dt><dd>$" + Number(payment.amount).toFixed(2) + "</dd></div><div><dt>Payment method</dt><dd>" + escape(payment.methodLabel || payment.method || "Online payment") + "</dd></div><div><dt>Date</dt><dd>" + window.CarCareUI.formatDate(String(payment.date || "").slice(0, 10)) + "</dd></div></dl><p>This is a simulated receipt; no real money was charged.</p></section>";
  }

  function reportFormMarkup(request) {
    return "<form class=\"owner-report-form\" data-report-form=\"" + escape(request.id) + "\"><div><p class=\"eyebrow\">HELP US IMPROVE</p><h3>Report / Feedback</h3><p>Share feedback about this completed service with the Car Care admin team.</p></div><label>Type<select name=\"reportType\" required><option value=\"\">Choose one</option><option value=\"complaint\">Complaint</option><option value=\"positive-feedback\">Positive Feedback</option></select></label><fieldset class=\"owner-rating-fieldset\"><legend>Rating</legend><div class=\"owner-rating-options\">" +
      [1, 2, 3, 4, 5].map((rating) => "<label><input type=\"radio\" name=\"rating\" value=\"" + rating + "\" required><span>" + rating + " ★</span></label>").join("") +
      "</div></fieldset><label>Message<textarea name=\"message\" rows=\"4\" maxlength=\"1000\" placeholder=\"Tell us about your service experience\" required></textarea></label><div class=\"form-message\" data-report-message role=\"status\"></div><button class=\"button button-primary button-small\" type=\"submit\">Send to Admin</button></form>";
  }

  function reportReceiptMarkup(report) {
    const label = report.type === "complaint" ? "Complaint" : "Positive Feedback";
    return "<section class=\"owner-report-receipt\"><p class=\"eyebrow\">REPORT SUBMITTED</p><h3>" + label + " · " + Number(report.rating) + " ★</h3><p>" + escape(report.message) + "</p><small>Reference: " + escape(report.id) + " · Sent to the Admin team</small></section>";
  }

  function localDateString(value) {
    const now = value ? new Date(value.getTime()) : new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  }

  function formatPickupTime(value) {
    const [hours, minutes] = value.split(":").map(Number);
    const period = hours >= 12 ? "PM" : "AM";
    return (hours % 12 || 12) + ":" + String(minutes).padStart(2, "0") + " " + period;
  }

  function withRequestNotification(notifications, recipientId, request, message, type) {
    const key = "request-update-" + request.id + "-" + type + "-" + request.status;
    if (notifications.some((notification) => notification.notificationKey === key)) return notifications;
    return notifications.concat({
      id: "notification-" + key,
      notificationKey: key,
      recipientId,
      recipientRole: "center",
      serviceCenterId: request.serviceCenterId,
      type: type === "owner-service-request" ||
        (type === "owner-response" && request.status === "accepted-by-owner") ? "appointment" : type,
      message,
      relatedId: request.id,
      createdAt: new Date().toISOString(),
      read: false,
      simulated: true
    });
  }

  function initServiceRequestForm() {
    const form = document.getElementById("service-request-form");
    const panel = document.getElementById("service-request-form-panel");
    const dateInput = document.getElementById("request-pickup-date");
    const timeInput = document.getElementById("request-pickup-time");
    dateInput.min = localDateString();

    function openForm(vehicleId) {
      setActiveView("requests");
      document.getElementById("request-confirmation").classList.add("hidden");
      panel.classList.remove("hidden");
      form.reset();
      document.getElementById("request-issue").value = "";
      document.getElementById("request-pickup-address").value = session.address || "";
      document.getElementById("service-request-message").textContent = "";
      updateRequestVehicleChoices(vehicleId);
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    document.getElementById("start-service-request").addEventListener("click", () => openForm(null));
    document.getElementById("request-selected-vehicle-service").addEventListener("click", () => openForm(selectedVehicleId));
    document.getElementById("close-service-request-form").addEventListener("click", () => panel.classList.add("hidden"));
    document.getElementById("cancel-service-request").addEventListener("click", () => panel.classList.add("hidden"));
    document.getElementById("request-vehicle").addEventListener("change", function () {
      renderRequestOptionsForVehicle(this.value);
    });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      document.getElementById("service-request-message").textContent = "";
      const vehicle = ownedVehicles.find((item) => item.id === form.elements.vehicleId.value);
      if (!vehicle) {
        document.getElementById("service-request-message").textContent = "Choose one of your approved vehicles.";
        return;
      }
      if (vehicle.approvalStatus !== "approved" || vehicle.verificationStatus !== "verified") {
        document.getElementById("service-request-message").textContent = "This vehicle is not verified. An administrator must approve it before it can be scheduled.";
        return;
      }
      const pickupAddress = form.elements.pickupAddress.value.trim();
      if (!pickupAddress) {
        document.getElementById("service-request-message").textContent = "Confirm the pickup address.";
        return;
      }
      const selectedPartIds = Array.from(form.querySelectorAll("input[name=\"requestPart\"]:checked")).map((input) => input.value);
      const serviceOptions = Array.from(form.querySelectorAll("input[name=\"serviceOption\"]:checked")).map((input) => input.value);
      const issue = form.elements.issue.value.trim();
      if (!serviceOptions.length) {
        document.getElementById("service-request-message").textContent = "Select at least one available service option.";
        return;
      }
      if (selectedPartIds.some((partId) => !window.CarCareData.get("parts").some((part) => part.id === partId && part.vehicleId === vehicle.id))) {
        document.getElementById("service-request-message").textContent = "Choose part records belonging to the selected vehicle.";
        return;
      }
      const selectedCenter = form.querySelector("input[name=\"serviceCenterId\"]:checked");
      if (!selectedCenter) {
        document.getElementById("service-request-message").textContent = "Choose a service center for this request.";
        return;
      }
      const dateError = validPickupDateTime(dateInput.value, timeInput.value, selectedCenter.value);
      if (dateError) {
        document.getElementById("service-request-message").textContent = dateError;
        return;
      }

      const request = {
        id: "request-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
        orderNumber: requestOrderNumber(),
        ownerId: session.id,
        vehicleId: vehicle.id,
        serviceCenterId: selectedCenter.value,
        initiatedBy: "owner",
        status: "requested",
        requestedParts: selectedPartIds,
        serviceOptions,
        issue,
        pickupDate: dateInput.value,
        pickupTime: timeInput.value,
        pickupAddress,
        createdAt: new Date().toISOString()
      };
      try {
        const notifications = withRequestNotification(
          window.CarCareData.get("notifications"),
          request.serviceCenterId,
          request,
          "New service request " + request.orderNumber + " from " + (session.ownerName || session.name) + ".",
          "owner-service-request"
        );
        window.CarCareData.saveMany({
          serviceRequests: window.CarCareData.get("serviceRequests").concat(request),
          notifications
        });
        panel.classList.add("hidden");
        document.getElementById("request-confirmation").classList.remove("hidden");
        document.getElementById("confirmation-order-number").textContent = request.orderNumber;
        document.getElementById("request-confirmation-copy").textContent = "Your pickup request has been sent to " + (window.CarCareData.getServiceCenterName(request.serviceCenterId) || "the selected service center") + ". Requested pickup: " + window.CarCareUI.formatDate(request.pickupDate) + " at " + formatPickupTime(request.pickupTime) + ".";
        refreshNotificationViews();
        renderServiceRequests();
        document.getElementById("owner-request-count").textContent = String(activeOwnerRequests().length);
      } catch (error) {
        document.getElementById("service-request-message").textContent = "Request could not be submitted: " + error.message;
      }
    });

    document.getElementById("view-request-tracker").addEventListener("click", () => {
      setActiveView("requests");
      renderServiceRequests();
      document.getElementById("owner-request-list").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function activeOwnerRequests() {
    return window.CarCareData.get("serviceRequests").filter((request) =>
      request.ownerId === session.id && !["completed", "service-completed", "paid", "declined", "cancelled"].includes(request.status)
    );
  }

  function updateRequest(requestId, changes, centerUpdate) {
    const requests = window.CarCareData.get("serviceRequests");
    const request = requests.find((item) => item.id === requestId && item.ownerId === session.id);
    if (!request) throw new Error("This service request was not found in your account.");
    const updated = Object.assign({}, request, changes, { updatedAt: new Date().toISOString() });
    const nextRequests = requests.map((item) => item.id === requestId ? updated : item);
    const updates = { serviceRequests: nextRequests };
    if (centerUpdate) {
      updates.notifications = withRequestNotification(
        window.CarCareData.get("notifications"),
        updated.serviceCenterId,
        updated,
        typeof centerUpdate.message === "function" ? centerUpdate.message(request, updated) : centerUpdate.message,
        centerUpdate.type
      );
    }
    window.CarCareData.saveMany(updates);
    return updated;
  }

  function declineCenterRequest(requestId) {
    try {
      const request = updateRequest(
        requestId,
        { status: "declined", ownerRespondedAt: new Date().toISOString() },
        { type: "owner-response", message: (current) => (session.ownerName || session.name) + " declined service request " + (current.orderNumber || current.id) + "." }
      );
      notifyForOwnerActivity();
      renderServiceRequests();
      refreshNotificationViews();
      window.CarCareUI.toast("Request declined. The service center has been notified.", "success");
    } catch (error) {
      window.CarCareUI.toast(error.message, "error");
    }
  }

  function cancelOwnerRequest(requestId) {
    try {
      const request = updateRequest(
        requestId,
        { status: "cancelled", cancelledAt: new Date().toISOString() },
        { type: "owner-response", message: (current) => (session.ownerName || session.name) + " cancelled service request " + (current.orderNumber || current.id) + "." }
      );
      notifyForOwnerActivity();
      renderServiceRequests();
      refreshNotificationViews();
      window.CarCareUI.toast("Service request cancelled.", "success");
    } catch (error) {
      window.CarCareUI.toast(error.message, "error");
    }
  }

  function withOwnerEventNotification(notifications, key, type, message, relatedId) {
    if (notifications.some((item) => item.notificationKey === key)) return notifications;
    return notifications.concat({
      id: "notification-" + key,
      notificationKey: key,
      recipientId: session.id,
      type,
      message,
      relatedId,
      createdAt: new Date().toISOString(),
      read: false,
      simulated: true
    });
  }

  function handlePaymentMethodClick(event) {
    const tab = event.target.closest("[data-payment-method-tab]");
    if (!tab) return false;
    const tabs = tab.closest(".payment-method-tabs");
    const panel = tabs.closest("[data-payment-panel]");
    const form = panel.querySelector("[data-payment-form]");
    const method = tab.dataset.paymentMethodTab;
    form.elements.paymentMethod.value = method;
    tabs.querySelectorAll("[data-payment-method-tab]").forEach((button) => {
      const active = button === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    panel.querySelectorAll("[data-payment-method-panel]").forEach((section) => {
      section.classList.toggle("hidden", section.dataset.paymentMethodPanel !== method);
    });
    form.querySelector("[data-payment-message]").textContent = "";
    return true;
  }

  function processPayment(form) {
    const requestId = form.dataset.paymentForm;
    const message = form.querySelector("[data-payment-message]");
    if (form.dataset.processing === "true") {
      message.textContent = "A simulated payment attempt is already processing. Please wait.";
      return;
    }
    const request = window.CarCareData.get("serviceRequests").find((item) =>
      item.id === requestId && item.ownerId === session.id && ["completed", "service-completed"].includes(item.status)
    );
    if (!request) {
      message.textContent = "This invoice is no longer due or is not available in your account.";
      return;
    }
    if (window.CarCareData.get("payments").some((payment) => payment.paymentSuccessful &&
        (payment.serviceRequestId === request.id ||
          (request.serviceHistoryId && payment.serviceHistoryId === request.serviceHistoryId)))) {
      message.textContent = "A successful payment is already recorded for this invoice. Duplicate payments are blocked.";
      return;
    }
    const amount = Number(form.dataset.paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      message.textContent = "The invoice total must be greater than zero before payment.";
      return;
    }
    const method = form.elements.paymentMethod.value;
    let methodLabel = "";
    if (method === "banking") {
      if (!form.elements.bank.value || !form.elements.bankUserId.value.trim()) {
        message.textContent = "Choose a bank and enter a simulated user ID.";
        return;
      }
      methodLabel = "Net Banking · " + form.elements.bank.value;
    } else if (method === "upi") {
      const upiId = form.elements.upiId.value.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z][A-Za-z0-9.-]*$/.test(upiId)) {
        message.textContent = "Enter a valid UPI ID in the format name@bank.";
        return;
      }
      methodLabel = "UPI · " + upiId;
    } else if (method === "card") {
      const digits = form.elements.cardNumber.value.replace(/\D/g, "");
      if (!form.elements.cardName.value.trim() || digits.length < 12 || digits.length > 19) {
        message.textContent = "Enter a simulated cardholder name and a card number containing 12–19 digits.";
        return;
      }
      methodLabel = "Card";
    } else {
      message.textContent = "Choose a payment method.";
      return;
    }
    const submitButton = form.querySelector("button[type=submit]");
    const originalText = submitButton.textContent;
    submitButton.disabled = true;
    submitButton.classList.add("payment-processing");
    submitButton.textContent = "Processing simulated payment…";
    form.dataset.processing = "true";
    message.textContent = "";
    window.setTimeout(() => {
      if (!form.isConnected) {
        form.dataset.processing = "false";
        return;
      }
      try {
        if (form.elements.simulateFailure.checked) {
          message.textContent = "Simulated payment failed. No payment was recorded and the invoice remains due. Uncheck failure simulation and retry.";
          window.CarCareUI.toast("Simulated payment failed. The invoice is still due.", "error");
          return;
        }
        const requests = window.CarCareData.get("serviceRequests");
        const currentRequest = requests.find((item) =>
          item.id === requestId && item.ownerId === session.id && ["completed", "service-completed"].includes(item.status)
        );
        const payments = window.CarCareData.get("payments");
        const duplicatePayment = payments.some((payment) => payment.paymentSuccessful &&
          (payment.serviceRequestId === requestId ||
            (currentRequest && currentRequest.serviceHistoryId && payment.serviceHistoryId === currentRequest.serviceHistoryId)));
        if (duplicatePayment) throw new Error("A successful payment is already recorded for this invoice.");
        if (!currentRequest) throw new Error("This invoice is no longer due. Refresh the request to see its current status.");
        const latestItems = selectedEstimateItems(currentRequest, true);
        const latestAmount = paymentAmount(currentRequest, latestItems);
        if (Math.round(latestAmount * 100) !== Math.round(amount * 100)) {
          throw new Error("The invoice changed before payment. Refresh the request and review the updated total.");
        }
        const transactionId = "TXN-DEMO-" + Date.now().toString(36).toUpperCase();
        const payment = {
          id: "payment-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
          providerId: "demo-psp",
          transactionId,
          amount: Number(latestAmount.toFixed(2)),
          paymentSuccessful: true,
          method,
          methodLabel,
          serviceRequestId: currentRequest.id,
          serviceHistoryId: currentRequest.serviceHistoryId || null,
          ownerId: session.id,
          date: new Date().toISOString()
        };
        const updatedRequest = Object.assign({}, currentRequest, {
          status: "paid",
          paymentId: payment.id,
          paymentStatus: "paid",
          paidAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        const history = window.CarCareData.get("serviceHistory").map((entry) =>
          entry.id === updatedRequest.serviceHistoryId
            ? Object.assign({}, entry, { paymentStatus: "Paid", paymentId: payment.id })
            : entry
        );
        const notifications = withOwnerEventNotification(
          window.CarCareData.get("notifications"),
          "payment-receipt-" + payment.id,
          "payment-receipt",
          "Payment receipt: $" + payment.amount.toFixed(2) + " for order " + (currentRequest.orderNumber || currentRequest.id) + " via " + method + ".",
          payment.id
        );
        window.CarCareData.saveMany({
          payments: payments.concat(payment),
          serviceRequests: requests.map((item) => item.id === request.id ? updatedRequest : item),
          serviceHistory: history,
          notifications
        });
        renderServiceRequests();
        refreshNotificationViews();
        document.getElementById("owner-request-count").textContent = String(activeOwnerRequests().length);
        window.CarCareUI.toast("Payment successful. Your receipt is ready.", "success");
      } catch (error) {
        console.error("Unable to complete simulated payment.", error);
        message.textContent = "Payment could not be recorded: " + error.message;
        window.CarCareUI.toast("Payment could not be recorded.", "error");
      } finally {
        form.dataset.processing = "false";
        if (form.isConnected) {
          submitButton.disabled = false;
          submitButton.classList.remove("payment-processing");
          submitButton.textContent = originalText;
        }
      }
    }, 850);
  }

  function submitReport(form) {
    const requestId = form.dataset.reportForm;
    const request = window.CarCareData.get("serviceRequests").find((item) =>
      item.id === requestId && item.ownerId === session.id && item.status === "paid"
    );
    const message = form.querySelector("[data-report-message]");
    message.textContent = "";
    if (!request) throw new Error("Feedback can be submitted only for a paid service.");
    if (window.CarCareData.get("reports").some((report) => report.serviceRequestId === request.id && report.ownerId === session.id)) {
      throw new Error("Feedback has already been submitted for this service.");
    }
    const type = form.elements.reportType.value;
    const rating = Number(form.elements.rating.value);
    const body = form.elements.message.value.trim();
    if (!["complaint", "positive-feedback"].includes(type)) {
      message.textContent = "Choose Complaint or Positive Feedback.";
      return;
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      message.textContent = "Choose a rating from 1 to 5 stars.";
      return;
    }
    if (!body) {
      message.textContent = "Write a message before submitting your report.";
      return;
    }
    const report = {
      id: "report-" + Date.now(),
      ownerId: session.id,
      serviceRequestId: request.id,
      serviceHistoryId: request.serviceHistoryId || null,
      serviceCenterId: request.serviceCenterId,
      orderNumber: request.orderNumber || request.id,
      type,
      rating,
      message: body,
      createdAt: new Date().toISOString()
    };
    try {
      window.CarCareData.save("reports", window.CarCareData.get("reports").concat(report));
      renderServiceRequests();
      window.CarCareUI.toast("Report submitted to the Admin team.", "success");
    } catch (error) {
      message.textContent = "Report could not be saved: " + error.message;
    }
  }

  function initRequestActions() {
    const requestList = document.getElementById("owner-request-list");
    requestList.addEventListener("change", function (event) {
      const form = event.target.closest("[data-estimate-confirm]");
      if (!form) return;
      const selected = new Set(Array.from(form.querySelectorAll("input[name=\"approvedEstimateItem\"]:checked")).map((input) => input.value));
      const requests = window.CarCareData.get("serviceRequests");
      const request = requests.find((item) => item.id === form.dataset.estimateConfirm && item.ownerId === session.id);
      const total = request && Array.isArray(request.estimateItems)
        ? request.estimateItems.filter((item) => selected.has(item.id)).reduce((sum, item) => sum + Number(item.partCost || 0) + Number(item.laborCost || 0), 0)
        : 0;
      form.querySelector("[data-owner-estimate-total]").textContent = "$" + total.toFixed(2);
    });
    requestList.addEventListener("click", function (event) {
      if (handlePaymentMethodClick(event)) return;
      const cancelServiceButton = event.target.closest("[data-cancel-service]");
      if (cancelServiceButton) {
        cancelOwnerRequest(cancelServiceButton.dataset.cancelService);
        return;
      }
      const acceptButton = event.target.closest("[data-accept-request]");
      if (acceptButton) {
        const form = this.querySelector("[data-accept-form=\"" + CSS.escape(acceptButton.dataset.acceptRequest) + "\"]");
        if (form) {
          form.classList.toggle("hidden");
          const date = form.elements.pickupDate;
          date.min = localDateString();
          form.elements.pickupAddress.value = session.address || "";
        }
        return;
      }
      const declineButton = event.target.closest("[data-decline-request]");
      if (declineButton) {
        declineCenterRequest(declineButton.dataset.declineRequest);
        return;
      }
      const cancelButton = event.target.closest("[data-cancel-request]");
      if (cancelButton) cancelOwnerRequest(cancelButton.dataset.cancelRequest);
    });
    document.getElementById("owner-request-list").addEventListener("submit", function (event) {
      const paymentForm = event.target.closest("[data-payment-form]");
      if (paymentForm) {
        event.preventDefault();
        processPayment(paymentForm);
        return;
      }
      const reportForm = event.target.closest("[data-report-form]");
      if (reportForm) {
        event.preventDefault();
        try {
          submitReport(reportForm);
        } catch (error) {
          reportForm.querySelector("[data-report-message]").textContent = error.message;
        }
        return;
      }
      const estimateForm = event.target.closest("[data-estimate-confirm]");
      if (estimateForm) {
        event.preventDefault();
        const selectedPartsForService = Array.from(estimateForm.querySelectorAll("input[name=\"approvedEstimateItem\"]:checked")).map((input) => input.value);
        const message = estimateForm.querySelector("[data-estimate-message]");
        if (!selectedPartsForService.length) {
          message.textContent = "Select at least one part to confirm.";
          return;
        }
        try {
          const request = updateRequest(estimateForm.dataset.estimateConfirm, {
            status: "parts-confirmed",
            selectedPartsForService,
            ownerConfirmedAt: new Date().toISOString()
          }, {
            type: "owner-response",
            message: (current) => (session.ownerName || session.name) + " confirmed " + selectedPartsForService.length + " estimate item(s) for " + (current.orderNumber || current.id) + "."
          });
          renderServiceRequests();
          refreshNotificationViews();
          window.CarCareUI.toast("Selected parts confirmed. The service center can now start work.", "success");
        } catch (error) {
          message.textContent = error.message;
        }
        return;
      }
      const form = event.target.closest("[data-accept-form]");
      if (!form) return;
      event.preventDefault();
      const message = form.querySelector("[data-accept-message]");
      const date = form.elements.pickupDate.value;
      const time = form.elements.pickupTime.value;
      const address = form.elements.pickupAddress.value.trim();
      const currentRequest = window.CarCareData.get("serviceRequests").find((request) =>
        request.id === form.dataset.acceptForm && request.ownerId === session.id && request.status === "requested"
      );
      if (!currentRequest || currentRequest.initiatedBy !== "center") {
        message.textContent = "This service request is no longer waiting for a pickup selection.";
        return;
      }
      const dateError = validPickupDateTime(date, time, currentRequest.serviceCenterId, currentRequest.id);
      if (dateError) {
        message.textContent = dateError;
        return;
      }
      if (!address) {
        message.textContent = "Confirm the pickup address.";
        return;
      }
      try {
        const request = updateRequest(form.dataset.acceptForm, {
          status: "accepted-by-owner",
          pickupDate: date,
          pickupTime: time,
          pickupAddress: address,
          ownerRespondedAt: new Date().toISOString()
        }, {
          type: "owner-response",
          message: (current) => (session.ownerName || session.name) + " accepted " + (current.orderNumber || current.id) + " and selected a pickup time."
        });
        notifyForOwnerActivity();
        renderServiceRequests();
        refreshNotificationViews();
        window.CarCareUI.toast("Service request accepted. The pickup is scheduled.", "success");
      } catch (error) {
        message.textContent = error.message;
      }
    });
  }

  function initVehicleForm() {
    const form = document.getElementById("add-vehicle-form");
    const vinField = document.getElementById("vehicle-vin-input");
    const manualToggle = document.getElementById("unlisted-model");
    const manualFields = document.getElementById("manual-model-fields");
    const catalogFields = document.getElementById("catalog-model-fields");
    const catalogMake = document.getElementById("catalog-make");
    const catalogModel = document.getElementById("catalog-model");
    const catalogYear = document.getElementById("catalog-year");
    const manualMake = document.getElementById("manual-make");
    const manualModel = document.getElementById("manual-model");
    const manualYear = document.getElementById("manual-year");
    const formMessage = document.getElementById("add-vehicle-message");

    populateCatalogSelects();
    catalogMake.addEventListener("change", updateModels);
    catalogModel.addEventListener("change", updateYears);
    vinField.addEventListener("input", function () {
      document.getElementById("owner-vin-message").textContent = "";
    });
    document.getElementById("owner-vin-lookup").addEventListener("click", function () {
      const vin = vinField.value.trim().toUpperCase();
      vinField.value = vin;
      const message = document.getElementById("owner-vin-message");
      if (!window.CarCareData.isValidVin(vin)) {
        message.textContent = "Enter a valid 17-character VIN before running the simulated lookup.";
        return;
      }
      const result = window.CarCareData.lookupVin(vin);
      if (!result) {
        manualToggle.checked = true;
        manualToggle.dispatchEvent(new Event("change"));
        manualMake.value = "";
        manualModel.value = "";
        manualYear.value = "";
        message.textContent = "No fictional sample record matched. Enter make, model, and year manually; the vehicle will remain pending until admin approval.";
        return;
      }
      manualToggle.checked = false;
      manualToggle.dispatchEvent(new Event("change"));
      catalogMake.value = result.vehicleMake;
      updateModels();
      catalogModel.value = result.carModel;
      updateYears();
      catalogYear.value = String(result.year);
      if (!catalogMake.value || !catalogModel.value || !catalogYear.value) {
        manualToggle.checked = true;
        manualToggle.dispatchEvent(new Event("change"));
        manualMake.value = result.vehicleMake;
        manualModel.value = result.carModel;
        manualYear.value = String(result.year);
      }
      message.textContent = "Fictional sample match: " + result.year + " " + result.vehicleMake + " " + result.carModel + ". Verify the details and submit for admin approval.";
    });
    manualToggle.addEventListener("change", function () {
      const unlisted = manualToggle.checked;
      manualFields.classList.toggle("hidden", !unlisted);
      catalogFields.classList.toggle("hidden", unlisted);
      catalogMake.required = !unlisted;
      catalogModel.required = !unlisted;
      catalogYear.required = !unlisted;
      manualMake.required = unlisted;
      manualModel.required = unlisted;
      manualYear.required = unlisted;
    });

    document.getElementById("show-add-vehicle").addEventListener("click", function () {
      formMessage.textContent = "";
      document.getElementById("add-vehicle-panel").classList.remove("hidden");
      document.getElementById("add-vehicle-panel").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.getElementById("cancel-add-vehicle").addEventListener("click", function () {
      form.reset();
      document.getElementById("add-vehicle-panel").classList.add("hidden");
      manualToggle.dispatchEvent(new Event("change"));
      populateCatalogSelects();
      document.getElementById("add-vehicle-message").textContent = "";
      document.getElementById("owner-vin-message").textContent = "";
    });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      formMessage.textContent = "";
      const registrationNumber = form.elements.registrationNumber.value.trim();
      const vin = vinField.value.trim().toUpperCase();
      const mileageValue = form.elements.currentMileage.value.trim();
      const currentMileage = Number(mileageValue);
      const unlisted = manualToggle.checked;
      const make = unlisted ? manualMake.value.trim() : catalogMake.value;
      const model = unlisted ? manualModel.value.trim() : catalogModel.value;
      const year = Number(unlisted ? manualYear.value : catalogYear.value);
      if (!window.CarCareData.isValidVin(vin)) {
        document.getElementById("add-vehicle-message").textContent = "Enter a valid 17-character VIN.";
        return;
      }
      if (!registrationNumber || !make || !model || !Number.isInteger(year)) {
        document.getElementById("add-vehicle-message").textContent = "Complete the registration number, make, model, and year.";
        return;
      }
      if (year < 1900 || year > new Date().getFullYear() + 1) {
        document.getElementById("add-vehicle-message").textContent = "Enter a valid vehicle year.";
        return;
      }
      if (!mileageValue || !Number.isSafeInteger(currentMileage) || currentMileage < 0 || currentMileage > 9999999) {
        document.getElementById("add-vehicle-message").textContent = "Enter a whole odometer reading from 0 to 9,999,999.";
        return;
      }
      const vehicle = {
        id: "vehicle-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
        ownerId: session.id,
        vin,
        registrationNumber,
        vehicleNumber: registrationNumber,
        vehicleMake: make,
        carModel: model,
        year,
        currentMileage,
        approvalStatus: "pending",
        verificationStatus: "pending"
      };
      try {
        const savedVehicle = window.CarCareData.addVehicle(vehicle);
        ownedVehicles.push(savedVehicle);
        renderVehicles();
        form.reset();
        manualToggle.dispatchEvent(new Event("change"));
        populateCatalogSelects();
        document.getElementById("add-vehicle-panel").classList.add("hidden");
        document.getElementById("owner-vehicle-count").textContent = String(ownedVehicles.length);
        document.getElementById("owner-vin-message").textContent = "";
        window.CarCareUI.toast("Vehicle saved as Pending admin verification. It cannot be scheduled until an administrator approves it.", "success");
      } catch (error) {
        formMessage.textContent = error.message;
      }
    });
  }

  function init() {
    session = window.CarCareAuth.requireRole("owner");
    if (!session) return;
    const account = window.CarCareData.getOwnerProfile(session.id);
    if (!account || account.role !== "owner") return;
    session = Object.assign({}, session, account);
    ownedVehicles = window.CarCareData.get("vehicles").filter((vehicle) => vehicle.ownerId === session.id);
    vehicleCatalog = window.CarCareData.get("vehicleModels");

    document.getElementById("owner-welcome-name").textContent = session.ownerName || session.name.split(" ")[0];
    document.getElementById("owner-vehicle-count").textContent = String(ownedVehicles.length);
    notifyForOwnerActivity();
    refreshNotificationViews();
    renderVehicles();
    initVehicleForm();
    initMileageForm();
    initServiceRequestForm();
    initRequestActions();
    renderReminderBanner();

    document.querySelectorAll("[data-owner-tab]").forEach((control) => {
      control.addEventListener("click", function () {
        setActiveView(control.dataset.ownerTab);
      });
    });
    document.addEventListener("click", function (event) {
      const vehicleButton = event.target.closest("[data-open-vehicle]");
      if (vehicleButton) {
        setActiveView("vehicles");
        renderVehicleDetails(vehicleButton.dataset.openVehicle);
        document.getElementById("vehicle-details-panel").scrollIntoView({ behavior: "smooth", block: "start" });
      }
      const readButton = event.target.closest("[data-mark-read]");
      if (readButton) markNotificationRead(readButton.dataset.markRead);
      const openThread = event.target.closest("[data-open-thread]");
      if (openThread) {
        selectedConversationId = openThread.dataset.openThread;
        setActiveView("messages");
        return;
      }
      if (event.target.closest("[data-close-thread]")) {
        selectedConversationId = null;
        renderOwnerConversations(null);
      }
    });
    document.addEventListener("submit", function (event) {
      const form = event.target.closest("[data-message-form]");
      if (!form) return;
      event.preventDefault();
      const message = form.querySelector("[data-message-error]");
      try {
        window.CarCareMessaging.send(form.dataset.messageForm, session, form.elements.body.value);
        renderOwnerConversations(form.dataset.messageForm);
        refreshNotificationViews();
      } catch (error) {
        message.textContent = error.message;
      }
    });
    document.getElementById("close-vehicle-details").addEventListener("click", function () {
      selectedVehicleId = null;
      document.getElementById("vehicle-details-panel").classList.add("hidden");
    });
    document.getElementById("mark-all-read").addEventListener("click", markAllNotificationsRead);
    document.getElementById("mute-maintenance-reminders").addEventListener("change", function () {
      try {
        const users = window.CarCareData.get("users").map((user) =>
          user.id === session.id ? Object.assign({}, user, { maintenanceRemindersMuted: this.checked }) : user
        );
        window.CarCareData.save("users", users);
        session.maintenanceRemindersMuted = this.checked;
        if (!this.checked) notifyForOwnerActivity();
        refreshNotificationViews();
        window.CarCareUI.toast(this.checked ? "Optional maintenance reminders muted." : "Maintenance reminders enabled.", "success");
      } catch (error) {
        this.checked = !this.checked;
        window.CarCareUI.toast("Reminder preference could not be saved: " + error.message, "error");
      }
    });
    window.addEventListener("storage", function (event) {
      if (event.key !== "carcare.prototype.data.v2") return;
      ownedVehicles = window.CarCareData.get("vehicles").filter((vehicle) => vehicle.ownerId === session.id);
      const account = window.CarCareData.get("users").find((user) => user.id === session.id);
      if (account) session = Object.assign({}, session, account);
      renderVehicles();
      if (selectedVehicleId) renderVehicleDetails(selectedVehicleId);
      notifyForOwnerActivity();
      refreshNotificationViews();
      renderReminderBanner();
      if (!document.getElementById("owner-messages").hidden) renderOwnerConversations(selectedConversationId);
      if (!document.getElementById("owner-requests").hidden) renderServiceRequests();
    });
    setActiveView("dashboard");
  }

  function markNotificationRead(notificationId) {
    try {
      const notifications = window.CarCareData.get("notifications").map((notification) =>
        notification.id === notificationId && notification.recipientId === session.id
          ? Object.assign({}, notification, { read: true })
          : notification
      );
      window.CarCareData.save("notifications", notifications);
      refreshNotificationViews();
    } catch (error) {
      window.CarCareUI.toast(error.message, "error");
    }
  }

  function markAllNotificationsRead() {
    try {
      const notifications = window.CarCareData.get("notifications").map((notification) =>
        notification.recipientId === session.id ? Object.assign({}, notification, { read: true }) : notification
      );
      window.CarCareData.save("notifications", notifications);
      refreshNotificationViews();
    } catch (error) {
      window.CarCareUI.toast(error.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    try {
      init();
    } catch (error) {
      console.error("Unable to load the owner portal.", error);
      const errorBox = document.getElementById("owner-page-error");
      if (errorBox) {
        errorBox.textContent = "The owner portal could not load your data. " + error.message;
        errorBox.classList.remove("hidden");
      }
    }
  });
}());
