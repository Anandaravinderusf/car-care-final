(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    const session = window.CarCareAuth.requireRole("center");
    if (!session) return;

    const centerId = session.serviceCenterId;
    const escape = window.CarCareUI.escapeHtml;
    let activeRequestId = null;
    let activeConversationId = null;

    function getData(collection) {
      return window.CarCareData.get(collection);
    }

    function saveData(collection, records) {
      window.CarCareData.save(collection, records);
    }

    function centerUsers() {
      return getData("users").filter((user) => user.serviceCenterId === centerId && ["center", "manager", "technician"].includes(user.role));
    }

    function centerVehicles() {
      const ownerIds = new Set(getData("users")
        .filter((user) => user.role === "owner")
        .map((user) => String(user.id)));
      const requests = getData("serviceRequests");
      const centerKey = String(centerId);
      return getData("vehicles").filter((vehicle) => {
        const verified = vehicle.approvalStatus === "approved" && vehicle.verificationStatus === "verified";
        const assignedToCenter = String(vehicle.assignedCenterId) === centerKey;
        const linkedRequest = ownerIds.has(String(vehicle.ownerId)) && requests.some((request) =>
          String(request.serviceCenterId) === centerKey &&
          String(request.vehicleId) === String(vehicle.id) &&
          String(request.ownerId) === String(vehicle.ownerId)
        );
        return verified && (assignedToCenter || linkedRequest);
      });
    }

    function requestsForCenter() {
      return getData("serviceRequests").filter((request) => request.serviceCenterId === centerId);
    }

    function ownerFor(id) {
      const owner = getData("users").find((user) => user.id === id && user.role === "owner");
      if (!owner) return null;
      return {
        name: owner.ownerName || owner.name || "Vehicle owner",
        phone: owner.phone || "Not provided",
        address: owner.address || "Not provided",
        vehicles: centerVehicles().filter((vehicle) => vehicle.ownerId === owner.id).map(vehicleLabel)
      };
    }

    function vehicleFor(id) {
      return centerVehicles().find((vehicle) => String(vehicle.id) === String(id));
    }

    function vehicleLabel(vehicle) {
      return vehicle ? vehicle.year + " " + vehicle.vehicleMake + " " + vehicle.carModel : "Vehicle unavailable";
    }

    function localDate(date) {
      return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
    }

    function todayString() {
      return localDate(new Date());
    }

    function dateDiff(value) {
      if (!value) return null;
      const parsed = new Date(value + "T00:00:00");
      if (Number.isNaN(parsed.getTime())) return null;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return Math.ceil((parsed.getTime() - today.getTime()) / 86400000);
    }

    function partState(part) {
      const state = window.CarCareData.maintenanceStatus(part, vehicleFor(part.vehicleId));
      return Object.assign({}, state, {
        days: state.daysRemaining,
        status: state.status,
        className: state.className
      });
    }

    function statusLabel(status) {
      return ({
        requested: "Requested",
        "accepted-by-owner": "Accepted by Owner",
        "car-picked-up": "Car Picked Up",
        "inspection-pending": "Car Picked Up",
        "estimate-ready": "Estimate Sent",
        "estimate-sent": "Estimate Sent",
        "parts-confirmed": "Parts Confirmed",
        "in-service": "In Service",
        completed: "Completed",
        "service-completed": "Completed",
        paid: "Paid",
        declined: "Declined",
        cancelled: "Cancelled"
      })[status] || "Requested";
    }

    function isManager() {
      return session.role === "manager";
    }

    function inventoryForCenter() {
      return getData("inventory").filter((item) => item.serviceCenterId === centerId);
    }

    function inventoryMatch(partName) {
      const name = String(partName || "").toLowerCase();
      const keywords = name.includes("oil") ? ["oil"] :
        name.includes("brake") ? ["brake"] :
          name.includes("tire") ? ["tire"] :
            name.includes("battery") ? ["battery"] :
              name.includes("filter") ? ["filter"] :
                name.includes("belt") ? ["belt"] : [name];
      return inventoryForCenter().find((item) => keywords.some((keyword) => item.partName.toLowerCase().includes(keyword))) || null;
    }

    function inventoryActivityEntry(item, quantityChange, reservedChange, reason, orderNumber) {
      return {
        id: "inventory-activity-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
        serviceCenterId: centerId,
        date: new Date().toISOString(),
        inventoryId: item.id,
        part: item.partName,
        change: (quantityChange ? "On hand " + (quantityChange > 0 ? "+" : "") + quantityChange : "") +
          (quantityChange && reservedChange ? " · " : "") +
          (reservedChange ? "Reserved " + (reservedChange > 0 ? "+" : "") + reservedChange : ""),
        quantityChange,
        reservedChange,
        reason,
        orderNumber: orderNumber || ""
      };
    }

    function saveInventoryChanges(inventory, activities) {
      saveData("inventory", inventory);
      if (activities.length) saveData("inventoryActivity", getData("inventoryActivity").concat(activities));
    }

    function reservationsFor(request) {
      return Array.isArray(request.inventoryReservations) ? request.inventoryReservations : [];
    }

    function reservationShortages(request) {
      return reservationsFor(request).filter((reservation) => reservation.status !== "reserved");
    }

    function syncConfirmedReservations(retryShortages) {
      const requests = getData("serviceRequests");
      const inventory = getData("inventory");
      const activities = [];
      let requestsChanged = false;
      const updatedRequests = requests.map((request) => {
        if (request.serviceCenterId !== centerId || !["parts-confirmed", "in-service"].includes(request.status)) return request;
        const selectedItems = selectedEstimateItems(request);
        const reservations = reservationsFor(request).slice();
        let changed = false;
        selectedItems.forEach((estimateItem) => {
          const previous = reservations.find((entry) => entry.estimateItemId === estimateItem.id);
          if (previous && (previous.status === "reserved" || !retryShortages)) return;
          const item = inventoryMatch(estimateItem.partName);
          const record = item && inventory.find((entry) => entry.id === item.id);
          if (!record) {
            if (!previous) {
              reservations.push({ estimateItemId: estimateItem.id, inventoryId: null, partName: estimateItem.partName, quantity: 1, status: "out-of-stock" });
              changed = true;
            }
            return;
          }
          const available = Math.max(0, Number(record.quantity || 0) - Number(record.quantityReserved || 0));
          if (available < 1) {
            if (!previous || previous.status !== "out-of-stock" || previous.inventoryId !== record.id) {
              const shortage = { estimateItemId: estimateItem.id, inventoryId: record.id, partName: record.partName, quantity: 1, status: "out-of-stock" };
              if (previous) reservations[reservations.indexOf(previous)] = shortage;
              else reservations.push(shortage);
              changed = true;
            }
            return;
          }
          record.quantityReserved = Number(record.quantityReserved || 0) + 1;
          const reservation = { estimateItemId: estimateItem.id, inventoryId: record.id, partName: record.partName, quantity: 1, status: "reserved" };
          if (previous) reservations[reservations.indexOf(previous)] = reservation;
          else reservations.push(reservation);
          activities.push(inventoryActivityEntry(record, 0, 1, "Reserved for confirmed service", request.orderNumber));
          changed = true;
        });
        if (!changed) return request;
        requestsChanged = true;
        return Object.assign({}, request, { inventoryReservations: reservations, updatedAt: new Date().toISOString() });
      });
      if (activities.length) saveData("inventory", inventory);
      if (activities.length) saveData("inventoryActivity", getData("inventoryActivity").concat(activities));
      if (requestsChanged) saveData("serviceRequests", updatedRequests);
    }

    function statusClass(status) {
      if (["completed", "service-completed", "paid"].includes(status)) return "ok";
      if (["declined", "cancelled"].includes(status)) return "expired";
      if (["requested", "accepted-by-owner", "car-picked-up", "inspection-pending"].includes(status)) return "due";
      return "due";
    }

    function formatTime(value) {
      if (!value) return "Not scheduled";
      const match = /^(\d{2}):(\d{2})$/.exec(value);
      if (!match) return value;
      const hours = Number(match[1]);
      return (hours % 12 || 12) + ":" + match[2] + " " + (hours >= 12 ? "PM" : "AM");
    }

    function customerMarkup(owner) {
      if (!owner) return "<div class=\"center-customer\"><strong>Vehicle owner</strong><small>Customer profile unavailable</small></div>";
      return "<div class=\"center-customer\"><strong>" + escape(owner.name) + "</strong><small>" + escape(owner.phone) + "</small><small>" + escape(owner.address) + "</small>" +
        (owner.vehicles.length ? "<small>Vehicles: " + escape(owner.vehicles.join(", ")) + "</small>" : "") + "</div>";
    }

    function withOwnerNotification(notifications, ownerId, request, type, message) {
      const notificationKey = "center-" + type + "-" + request.id + "-" + (request.updatedAt || request.status);
      if (notifications.some((item) => item.notificationKey === notificationKey)) return notifications;
      return notifications.concat({
        id: "notification-" + notificationKey,
        notificationKey,
        recipientId: ownerId,
        recipientRole: "owner",
        type,
        message,
        relatedId: request.id,
        createdAt: new Date().toISOString(),
        read: false,
        simulated: true
      });
    }

    function writeRequest(requestId, update, ownerNotification) {
      const requests = getData("serviceRequests");
      const current = requests.find((request) => request.id === requestId && request.serviceCenterId === centerId);
      if (!current) throw new Error("This service request is no longer available to your center.");
      const next = Object.assign({}, current, update, { updatedAt: new Date().toISOString() });
      const updates = {
        serviceRequests: requests.map((request) => request.id === requestId ? next : request)
      };
      if (ownerNotification) {
        updates.notifications = withOwnerNotification(
          getData("notifications"),
          next.ownerId,
          next,
          ownerNotification.type,
          ownerNotification.message
        );
      }
      window.CarCareData.saveMany(updates);
      return next;
    }

    function allActiveRequests() {
      return requestsForCenter().filter((request) => !["completed", "service-completed", "paid", "declined", "cancelled"].includes(request.status));
    }

    function statusCountMarkup() {
      const requests = allActiveRequests();
      const statuses = [
        ["requested", "Awaiting owner"],
        ["accepted-by-owner", "Accepted"],
        ["car-picked-up", "Picked up"],
        ["estimate-ready", "Estimate sent"],
        ["parts-confirmed", "Confirmed"],
        ["in-service", "In service"]
      ];
      document.getElementById("request-status-counts").innerHTML = statuses.map(([status, label]) => {
        const count = requests.filter((request) => request.status === status || (status === "car-picked-up" && request.status === "inspection-pending") || (status === "estimate-ready" && request.status === "estimate-sent")).length;
        return "<article class=\"center-summary-card\"><small>" + label + "</small><strong>" + count + "</strong></article>";
      }).join("");
      document.getElementById("request-nav-count").textContent = String(requests.length);
    }

    function urgencyItems() {
      const vehicles = centerVehicles();
      const parts = getData("parts");
      return vehicles.map((vehicle) => {
        const attention = parts.filter((part) => part.vehicleId === vehicle.id).map((part) => ({ part, state: partState(part) }))
          .filter((item) => item.state.needsAttention)
          .sort((left, right) => Number(right.state.overdue) - Number(left.state.overdue));
        return { vehicle, owner: ownerFor(vehicle.ownerId), attention };
      }).filter((item) => item.attention.length)
        .sort((left, right) => Number(right.attention[0].state.overdue) - Number(left.attention[0].state.overdue));
    }

    function renderFollowups() {
      const items = urgencyItems();
      document.getElementById("follow-up-count").textContent = String(items.length);
      document.getElementById("center-followups").innerHTML = items.length ? items.map(({ vehicle, owner, attention }) => {
        const urgency = attention.some(({ state }) => state.overdue);
        const openRequest = requestsForCenter().some((request) =>
          request.vehicleId === vehicle.id && !["completed", "service-completed", "paid", "declined", "cancelled"].includes(request.status)
        );
        return "<article class=\"center-followup-card\"><div class=\"center-followup-main\"><div><span class=\"table-status " + (urgency ? "expired" : "due") + "\">" + (urgency ? "Needs attention now" : "Due within 30 days") + "</span><h3>" + escape(vehicleLabel(vehicle)) + " <small>" + escape(vehicle.vehicleNumber) + "</small></h3>" + customerMarkup(owner) + "</div><div class=\"center-due-parts\">" + attention.map(({ part, state }) =>
          "<span class=\"center-part-chip " + state.className + "\">" + escape(part.partName) + " · " + (state.overdue
            ? (state.daysRemaining !== null && state.daysRemaining < 0 ? Math.abs(state.daysRemaining) + "d overdue" : state.milesRemaining !== null ? Math.abs(state.milesRemaining) + " mi overdue" : "overdue")
            : state.daysRemaining !== null && state.daysRemaining <= 30 ? state.daysRemaining + "d"
              : state.milesRemaining !== null ? state.milesRemaining + " mi" : "due soon") + "</span>"
        ).join("") + "</div></div><div class=\"center-followup-actions\">" + (openRequest
          ? "<span class=\"center-inline-note\">An open request already exists for this vehicle.</span>"
          : "<button class=\"button button-primary button-small\" type=\"button\" data-send-request=\"" + escape(vehicle.id) + "\">Send Service Request</button>") + "</div></article>";
      }).join("") : "<div class=\"center-empty-state\">No assigned vehicles have maintenance due by date or mileage.</div>";
    }

    function requestRows(requests, compact) {
      if (!requests.length) return "<tr><td colspan=\"" + (compact ? "5" : "6") + "\" class=\"center-table-empty\">No service requests for this center yet.</td></tr>";
      return requests.map((request) => {
        const vehicle = vehicleFor(request.vehicleId);
        const owner = ownerFor(request.ownerId);
        const pickup = request.pickupDate ? window.CarCareUI.formatDate(request.pickupDate) + " · " + formatTime(request.pickupTime) : "Not scheduled";
        return "<tr><td><strong>" + escape(request.orderNumber || request.id) + "</strong></td><td>" + escape(owner ? owner.name : "Vehicle owner") + "</td><td>" + escape(vehicleLabel(vehicle)) + "</td>" +
          (compact ? "" : "<td>" + escape(pickup) + "</td>") +
          "<td><span class=\"table-status " + statusClass(request.status) + "\">" + escape(statusLabel(request.status)) + "</span></td><td><button class=\"link-button\" type=\"button\" data-open-request=\"" + escape(request.id) + "\">Open details</button></td></tr>";
      }).join("");
    }

    function sortRequests(requests) {
      return requests.slice().sort((left, right) => new Date(right.updatedAt || right.createdAt || 0) - new Date(left.updatedAt || left.createdAt || 0));
    }

    function renderRequests() {
      syncConfirmedReservations(false);
      const requests = sortRequests(requestsForCenter());
      document.getElementById("center-requests-table").innerHTML = requestRows(requests, false);
      document.getElementById("dashboard-requests").innerHTML = requestRows(requests.slice(0, 5), true);
      statusCountMarkup();
      if (activeRequestId && requests.some((request) => request.id === activeRequestId)) renderRequestDetail(activeRequestId);
    }

    function inventoryPrice(partName) {
      const match = inventoryMatch(partName);
      return match ? Number(match.unitPrice) || 0 : 0;
    }

    function estimateItemsFor(request) {
      return Array.isArray(request.estimateItems) ? request.estimateItems : [];
    }

    function estimateTable(items, interactive) {
      if (!items.length) return "<p class=\"center-empty-state\">No damaged parts have been added to this estimate.</p>";
      return "<div class=\"center-table-wrap\"><table class=\"center-table\"><thead><tr><th>Part</th><th>Part cost</th><th>Labor</th><th>Total</th>" + (interactive ? "<th></th>" : "") + "</tr></thead><tbody>" +
        items.map((item) => "<tr><td>" + escape(item.partName) + "</td><td>$" + Number(item.partCost || 0).toFixed(2) + "</td><td>$" + Number(item.laborCost || 0).toFixed(2) + "</td><td><strong>$" + (Number(item.partCost || 0) + Number(item.laborCost || 0)).toFixed(2) + "</strong></td>" +
          (interactive ? "<td><button type=\"button\" class=\"link-button\" data-remove-estimate=\"" + escape(item.id) + "\">Remove</button></td>" : "") + "</tr>").join("") +
        "</tbody></table></div>";
    }

    function requestActionMarkup(request) {
      if (request.status === "requested") {
        if (request.initiatedBy !== "center") {
          return "<div class=\"center-action-box\"><strong>Owner requested service</strong><p>" + (request.pickupDate ? escape(window.CarCareUI.formatDate(request.pickupDate) + " at " + formatTime(request.pickupTime)) : "Coordinate a pickup with the owner.") + "</p><button class=\"button button-primary\" type=\"button\" data-pickup=\"" + escape(request.id) + "\">Mark Car Picked Up</button></div>";
        }
        return "<div class=\"center-action-box\"><strong>Waiting for customer response</strong><p>The owner has not accepted this service request yet.</p></div>";
      }
      if (request.status === "accepted-by-owner" || request.status === "inspection-pending") {
        return "<div class=\"center-action-box\"><strong>Pickup is scheduled</strong><p>" + (request.pickupDate ? escape(window.CarCareUI.formatDate(request.pickupDate) + " at " + formatTime(request.pickupTime)) : "Confirm the pickup with the customer.") + "</p><button class=\"button button-primary\" type=\"button\" data-pickup=\"" + escape(request.id) + "\">Mark Car Picked Up</button></div>";
      }
      if (request.status === "car-picked-up") {
        return "<div class=\"center-action-box\"><strong>Vehicle picked up</strong><p>Inspect the vehicle and prepare an itemized estimate for the owner.</p><button class=\"button button-primary\" type=\"button\" data-start-estimate=\"" + escape(request.id) + "\">Create Cost Estimate</button></div>";
      }
      if (request.status === "estimate-ready" || request.status === "estimate-sent") {
        return "<div class=\"center-action-box\"><strong>Estimate sent to owner</strong><p>Waiting for the owner to confirm which items to service.</p>" + estimateTable(estimateItemsFor(request), false) + "</div>";
      }
      if (request.status === "parts-confirmed") {
        const shortages = reservationShortages(request);
        const warning = shortages.length
          ? "<div class=\"center-stock-warning\"><strong>Parts out of stock</strong><p>" + escape(shortages.map((item) => item.partName).join(", ")) + " cannot be reserved yet. Schedule a shipment and receive it before starting service.</p><button class=\"button button-outline button-small\" type=\"button\" data-open-tab=\"shipments\">View Part Shipments</button></div>"
          : "";
        return "<div class=\"center-action-box\"><strong>Owner confirmed parts for service</strong><p>Only the selected parts will be completed and logged.</p>" + estimateTable(selectedEstimateItems(request), false) + warning +
          (shortages.length ? "<button class=\"button button-primary\" type=\"button\" data-start-service=\"" + escape(request.id) + "\" disabled>Start Service</button>" : "<button class=\"button button-primary\" type=\"button\" data-start-service=\"" + escape(request.id) + "\">Start Service</button>") + "</div>";
      }
      if (request.status === "in-service") {
        return completionForm(request);
      }
      if (["completed", "service-completed", "paid"].includes(request.status)) {
        return "<div class=\"center-action-box\"><strong>Service complete</strong><p>Service history has been recorded and the owner has been notified that payment is due.</p>" + (request.serviceHistoryId ? "<p>History record: " + escape(request.serviceHistoryId) + "</p>" : "") + "</div>";
      }
      return "<div class=\"center-action-box\"><strong>Request " + escape(statusLabel(request.status).toLowerCase()) + "</strong></div>";
    }

    function selectedEstimateItems(request) {
      const selected = new Set(request.selectedPartsForService || []);
      return estimateItemsFor(request).filter((item) => selected.has(item.id));
    }

    function completionForm(request) {
      const items = selectedEstimateItems(request);
      if (!items.length) return "<div class=\"center-action-box\"><strong>No confirmed parts are selected.</strong><p>Ask the owner to confirm estimate items before completing service.</p></div>";
      const today = todayString();
      const vehicle = vehicleFor(request.vehicleId);
      return "<div class=\"center-action-box\"><strong>Record completed parts and expiry dates</strong><p>Suggested expiry dates can be adjusted to match the installed part.</p><form class=\"center-completion-form\" data-complete-form=\"" + escape(request.id) + "\" novalidate>" +
        items.map((item) => {
          const part = getData("parts").find((record) => record.id === item.partId && record.vehicleId === request.vehicleId);
          const defaults = window.CarCareData.defaultMaintenanceIntervals(item.partName);
          const intervalMonths = part ? part.maintenanceIntervalMonths : defaults.maintenanceIntervalMonths;
          const intervalMiles = part ? part.maintenanceIntervalMiles : defaults.maintenanceIntervalMiles;
          const dueDate = intervalMonths > 0 ? addMonths(new Date(today + "T00:00:00"), intervalMonths) : "";
          return "<fieldset class=\"center-completion-part\" data-completion-part><legend>" + escape(item.partName) + " · $" + (Number(item.partCost || 0) + Number(item.laborCost || 0)).toFixed(2) +
            "</legend><input type=\"hidden\" name=\"itemId\" value=\"" + escape(item.id) + "\"><label>Install date<input type=\"date\" name=\"installDate\" value=\"" + today + "\" required></label>" +
            "<label>Next date due<input type=\"date\" name=\"expiryDate\" value=\"" + dueDate + "\"></label><label>Next interval (months)<input type=\"number\" name=\"intervalMonths\" min=\"0\" max=\"120\" step=\"1\" value=\"" + escape(intervalMonths) + "\" required></label>" +
            "<label>Next interval (miles)<input type=\"number\" name=\"intervalMiles\" min=\"0\" max=\"500000\" step=\"1\" value=\"" + escape(intervalMiles) + "\" required></label>" +
            "<small class=\"center-inline-note\">Installed at current odometer: " + (vehicle && Number.isSafeInteger(vehicle.currentMileage) ? vehicle.currentMileage.toLocaleString() + " mi" : "not recorded") +
            ". Sample intervals must be confirmed with vehicle guidance.</small></fieldset>";
        }).join("") + "<div class=\"form-message\" data-complete-message role=\"status\"></div><button class=\"button button-primary\" type=\"submit\">Complete Service</button></form></div>";
    }

    function addMonths(date, months) {
      const result = new Date(date.getFullYear(), date.getMonth() + months, date.getDate());
      if (result.getDate() !== date.getDate()) result.setDate(0);
      return localDate(result);
    }

    function renderRequestDetail(requestId) {
      const request = requestsForCenter().find((item) => item.id === requestId);
      const panel = document.getElementById("request-detail-panel");
      if (!request) {
        panel.classList.add("hidden");
        panel.innerHTML = "";
        return;
      }
      activeRequestId = requestId;
      const vehicle = vehicleFor(request.vehicleId);
      const owner = ownerFor(request.ownerId);
      const parts = getData("parts").filter((part) => part.vehicleId === request.vehicleId);
      const requestedParts = (request.requestedParts || []).map((id) => parts.find((part) => part.id === id)?.partName || id);
      const estimate = estimateItemsFor(request);
      const total = estimate.reduce((sum, item) => sum + Number(item.partCost || 0) + Number(item.laborCost || 0), 0);
      panel.classList.remove("hidden");
      panel.innerHTML = "<div class=\"center-detail-heading\"><div><p class=\"eyebrow\">REQUEST DETAILS</p><h2>" + escape(request.orderNumber || request.id) + "</h2><p>" + escape(vehicleLabel(vehicle)) + (vehicle ? " · " + escape(vehicle.registrationNumber || vehicle.vehicleNumber) : "") + "</p></div><div class=\"center-detail-tools\"><span class=\"table-status " + statusClass(request.status) + "\">" + escape(statusLabel(request.status)) + "</span><button class=\"button button-outline button-small\" type=\"button\" data-center-open-thread=\"" + escape(request.id) + "\">Message owner</button><button class=\"button button-outline button-small\" type=\"button\" data-close-detail>Close</button></div></div>" +
        "<div class=\"center-customer-detail\"><div><small>CUSTOMER</small>" + customerMarkup(owner) + "</div><div><small>VEHICLE</small><strong>" + escape(vehicleLabel(vehicle)) + "</strong><span>Registration: " + escape(vehicle ? vehicle.registrationNumber || vehicle.vehicleNumber : "Not available") + "</span><span>VIN: " + escape(vehicle ? vehicle.vin : "Not available") + "</span></div><div><small>PICKUP</small><strong>" + escape(request.pickupDate ? window.CarCareUI.formatDate(request.pickupDate) : "Not scheduled") + "</strong><span>" + escape(formatTime(request.pickupTime)) + "</span></div></div>" +
        ((request.serviceOptions || []).length ? "<p class=\"center-requested-parts\"><strong>Service options:</strong> " + escape(request.serviceOptions.join(", ")) + "</p>" : "") +
        (requestedParts.length ? "<p class=\"center-requested-parts\"><strong>Owner requested checks:</strong> " + escape(requestedParts.join(", ")) + "</p>" : "") +
        (request.reason ? "<p class=\"center-requested-parts\"><strong>Request note:</strong> " + escape(request.reason) + "</p>" : "") +
        "<div class=\"center-workflow-content\">" + requestActionMarkup(request) + "</div>" +
        ((request.status === "car-picked-up" || request.status === "estimate-ready" || request.status === "estimate-sent" || request.status === "parts-confirmed" || request.status === "in-service") ?
          "<div class=\"center-estimate-summary\"><span>Estimate total</span><strong>$" + total.toFixed(2) + "</strong></div>" : "");
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function renderCenterNotifications() {
      const users = new Set(centerUsers().map((user) => user.id));
      const notifications = getData("notifications")
        .filter((item) => item.serviceCenterId === centerId &&
          (item.recipientRole === "center" || item.recipientId === centerId || users.has(item.recipientId)))
        .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
      const unread = notifications.filter((item) => !item.read).length;
      document.getElementById("center-notification-unread").textContent = String(unread);
      const target = document.getElementById("center-notification-list");
      target.innerHTML = notifications.length ? notifications.map((item) =>
        "<article class=\"center-notification " + (item.read ? "" : "unread") + "\"><div><strong>" +
        escape(({ "maintenance-overdue": "Overdue maintenance", "maintenance-upcoming": "Upcoming maintenance", appointment: "Appointment update", message: "New message", estimate: "Estimate update", "service-completed": "Repair completed" })[item.type] || "Service update") +
        "</strong><p>" + escape(item.message) + "</p><small>" + escape(new Date(item.createdAt).toLocaleString()) +
        " · In-app · Email/SMS simulated</small></div>" +
        (item.read ? "<span class=\"read-label\">Read</span>" : "<button class=\"link-button\" type=\"button\" data-center-notification-read=\"" + escape(item.id) + "\">Mark as read</button>") + "</article>"
      ).join("") : "<div class=\"center-empty-state\">No notifications yet. Maintenance and request updates will appear here.</div>";
    }

    function notifyCenterMaintenance() {
      const notifications = getData("notifications");
      const existing = new Set(notifications.map((item) => item.notificationKey).filter(Boolean));
      const updates = [];
      centerVehicles().forEach((vehicle) => {
        getData("parts").filter((part) => part.vehicleId === vehicle.id).forEach((part) => {
          const state = partState(part);
          if (!state.needsAttention) return;
          const key = "maintenance-center-" + centerId + "-" + part.id + "-" + part.expiryDate + "-" + part.nextDueAtMileage;
          if (existing.has(key)) return;
          existing.add(key);
          const reasons = [];
          if (state.daysRemaining !== null && state.daysRemaining <= 30) {
            reasons.push(state.daysRemaining < 0 ? Math.abs(state.daysRemaining) + " days overdue" : "due in " + state.daysRemaining + " days");
          }
          if (state.milesRemaining !== null && state.milesRemaining <= 500) {
            reasons.push(state.milesRemaining < 0 ? Math.abs(state.milesRemaining) + " miles overdue" : "due in " + state.milesRemaining + " miles");
          }
          updates.push({
            id: "notification-" + key,
            notificationKey: key,
            recipientId: centerId,
            recipientRole: "center",
            serviceCenterId: centerId,
            type: state.overdue ? "maintenance-overdue" : "maintenance-upcoming",
            message: vehicleLabel(vehicle) + " · " + part.partName + " maintenance is " + reasons.join(" or ") + ".",
            relatedId: vehicle.id,
            createdAt: new Date().toISOString(),
            read: false,
            simulated: true
          });
        });
      });
      if (updates.length) saveData("notifications", notifications.concat(updates));
    }

    function renderCenterConversations(activeRequestId) {
      const list = document.getElementById("center-conversation-list");
      const panel = document.getElementById("center-conversation-panel");
      const requests = window.CarCareMessaging.threadsFor(session);
      if (!requests.length) {
        list.innerHTML = "<div class=\"center-panel\"><div class=\"center-empty-state\">Customer conversations appear when a service request is created.</div></div>";
        panel.classList.add("hidden");
        return;
      }
      list.innerHTML = requests.map((request) => {
        const vehicle = vehicleFor(request.vehicleId);
        const unread = window.CarCareMessaging.messagesFor(request.id, session).some((message) =>
          message.recipientRole === "center" && message.serviceCenterId === centerId && !message.readAt
        );
        return "<article class=\"center-conversation-card\"><div><strong>" + escape(ownerFor(request.ownerId)?.name || "Vehicle owner") +
          "</strong><small>" + escape(vehicleLabel(vehicle)) + " · " + escape(request.orderNumber || request.id) + (unread ? " · Unread" : "") +
          "</small></div><button class=\"button button-outline button-small\" type=\"button\" data-center-open-thread=\"" + escape(request.id) + "\">Open conversation</button></article>";
      }).join("");
      if (!activeRequestId || !requests.some((request) => request.id === activeRequestId)) {
        panel.classList.add("hidden");
        panel.innerHTML = "";
        return;
      }
      window.CarCareMessaging.markRead(activeRequestId, session);
      const request = requests.find((item) => item.id === activeRequestId);
      const owner = ownerFor(request.ownerId);
      const messages = window.CarCareMessaging.messagesFor(activeRequestId, session);
      panel.classList.remove("hidden");
      panel.innerHTML = "<div class=\"center-panel-heading\"><div><p class=\"eyebrow\">CONVERSATION · " + escape(request.orderNumber || request.id) +
        "</p><h2>" + escape(owner ? owner.name : "Vehicle owner") + "</h2><p>" + escape(vehicleLabel(vehicleFor(request.vehicleId))) +
        "</p></div><button class=\"button button-quiet button-small\" type=\"button\" data-center-close-thread>Close</button></div>" +
        "<div class=\"conversation-history\">" + (messages.length ? messages.map((message) =>
          "<article class=\"conversation-message " + (message.senderRole === "center" ? "sent" : "received") + "\"><strong>" + escape(message.senderName) +
          "</strong><p>" + escape(message.body) + "</p><small>" + escape(new Date(message.createdAt).toLocaleString()) + "</small></article>"
        ).join("") : "<div class=\"center-empty-state\">No messages yet. Send a message to start the conversation.</div>") + "</div>" +
        "<form class=\"conversation-compose\" data-message-form=\"" + escape(activeRequestId) + "\"><label for=\"center-message-input\">Message</label><textarea id=\"center-message-input\" name=\"body\" maxlength=\"2000\" rows=\"3\" required></textarea><p class=\"form-message\" data-message-error role=\"status\" aria-live=\"polite\"></p><button class=\"button button-primary button-small\" type=\"submit\">Send message</button></form>";
      document.getElementById("center-message-unread").textContent = String(window.CarCareMessaging.unreadCount(session));
    }

    function renderManagerReports() {
      if (!isManager()) return;
      const requests = requestsForCenter();
      const requestIds = new Set(requests.map((request) => request.id));
      const history = getData("serviceHistory").filter((entry) => entry.serviceCenterId === centerId);
      const historyIds = new Set(history.map((entry) => entry.id));
      const payments = getData("payments").filter((payment) => payment.paymentSuccessful &&
        (historyIds.has(payment.serviceHistoryId) || requestIds.has(payment.serviceRequestId)));
      const inventory = inventoryForCenter();
      const lowStock = inventory.filter((item) =>
        Number(item.quantity || 0) - Number(item.quantityReserved || 0) <= Number(item.reorderLevel || 0)
      );
      const activeStatuses = ["requested", "accepted-by-owner", "car-picked-up", "inspection-pending", "estimate-ready", "estimate-sent", "parts-confirmed", "in-service"];
      const scheduledAppointments = requests.filter((request) => request.pickupDate && activeStatuses.includes(request.status));
      const unpaid = requests.filter((request) => ["completed", "service-completed"].includes(request.status));
      const totalPaid = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      const dueTotal = unpaid.reduce((sum, request) => sum + Number(request.serviceCost || 0), 0);
      const money = (value) => "$" + Number(value || 0).toFixed(2);
      const summary = [
        ["Appointments", scheduledAppointments.length, "Scheduled or active"],
        ["Service requests", requests.length, "All recorded orders"],
        ["Completed services", history.filter((entry) => entry.serviceCompleted).length, "From service history"],
        ["Successful payments", payments.length, "Simulated transactions"],
        ["Payment total", money(totalPaid), "Successful payments only"],
        ["Unpaid invoices", unpaid.length, money(dueTotal) + " due"],
        ["Low-stock items", lowStock.length, "Available stock at/below reorder"]
      ];
      document.getElementById("manager-report-summary").innerHTML = summary.map(([label, value, note]) =>
        "<article class=\"center-summary-card\"><small>" + escape(label) + "</small><strong>" + escape(value) + "</strong><small>" + escape(note) + "</small></article>"
      ).join("");

      document.getElementById("manager-report-orders").innerHTML = requests.length ? requests
        .slice().sort((left, right) => new Date(right.updatedAt || right.createdAt || 0) - new Date(left.updatedAt || left.createdAt || 0))
        .map((request) => {
          const vehicle = vehicleFor(request.vehicleId);
          const total = Number.isFinite(Number(request.serviceCost))
            ? Number(request.serviceCost)
            : Number(request.estimateTotal || 0);
          return "<tr><td><strong>" + escape(request.orderNumber || request.id) + "</strong></td><td>" + escape(vehicleLabel(vehicle)) +
            "</td><td>" + escape(request.pickupDate ? window.CarCareUI.formatDate(request.pickupDate) + " · " + formatTime(request.pickupTime) : "—") +
            "</td><td>" + escape(statusLabel(request.status)) + "</td><td>" + (total > 0 ? money(total) + (request.status === "paid" ? " · paid" : " · due") : "—") + "</td></tr>";
        }).join("") : "<tr><td colspan=\"5\" class=\"center-table-empty\">No appointments or service orders have been recorded.</td></tr>";

      const requestByHistory = new Map(history.map((entry) => [entry.id, entry.serviceRequestId]));
      const orderForPayment = (payment) => {
        const requestId = payment.serviceRequestId || requestByHistory.get(payment.serviceHistoryId);
        const request = requests.find((entry) => entry.id === requestId);
        return request ? request.orderNumber || request.id : "Historical service";
      };
      document.getElementById("manager-report-payments").innerHTML = payments.length
        ? payments.slice().sort((left, right) => new Date(right.date || 0) - new Date(left.date || 0)).map((payment) =>
          "<tr><td>" + escape(payment.date ? window.CarCareUI.formatDate(String(payment.date).slice(0, 10)) : "—") +
          "</td><td>" + escape(orderForPayment(payment)) + "</td><td>" + escape(payment.methodLabel || payment.method || "Online") +
          "</td><td>" + money(payment.amount) + "</td></tr>"
        ).join("")
        : "<tr><td colspan=\"4\" class=\"center-table-empty\">No successful payments are recorded for this center.</td></tr>";
      document.getElementById("manager-report-inventory").innerHTML = lowStock.length
        ? lowStock.map((item) => "<tr><td><strong>" + escape(item.partName) + "</strong></td><td>" + escape(item.sku || "—") +
          "</td><td>" + Number(item.quantity || 0) + "</td><td>" + Number(item.quantityReserved || 0) + "</td><td>" + Number(item.reorderLevel || 0) + "</td></tr>"
        ).join("")
        : "<tr><td colspan=\"5\" class=\"center-table-empty\">No inventory items are at or below their reorder threshold.</td></tr>";
    }

    function renderDashboard() {
      document.getElementById("center-title").textContent = (session.name ? "Welcome back, " + session.name + "." : "Service Center Dashboard.");
      document.getElementById("center-role").textContent = session.role === "manager" ? "Manager" : session.role === "technician" ? "Technician" : "Service Center";
      const centerUser = centerUsers()[0];
      if (centerUser && centerUser.serviceCenterName) document.title = centerUser.serviceCenterName + " | Car Care";
      renderFollowups();
      renderRequests();
      renderInventory();
      renderShipmentForm();
      renderShipments();
      notifyCenterMaintenance();
      renderCenterNotifications();
      renderManagerReports();
      document.getElementById("center-message-unread").textContent = String(window.CarCareMessaging.unreadCount(session));
    }

    window.addEventListener("storage", (event) => {
      if (event.key !== "carcare.prototype.data.v2") return;
      syncConfirmedReservations(false);
      renderDashboard();
      if (activeRequestId) renderRequestDetail(activeRequestId);
      if (!document.getElementById("center-messages").classList.contains("hidden")) renderCenterConversations(activeConversationId);
      if (!document.getElementById("center-notifications").classList.contains("hidden")) renderCenterNotifications();
    });

    function openTab(tab) {
      if (tab === "reports" && !isManager()) {
        window.CarCareUI.toast("Management reports are available to service-center managers only.", "error");
        return;
      }
      document.querySelectorAll("[data-center-tab]").forEach((button) => button.classList.toggle("active", button.dataset.centerTab === tab));
      document.querySelectorAll("[data-center-view]").forEach((section) => {
        const isActive = section.dataset.centerView === tab;
        section.classList.toggle("hidden", !isActive);
      });
      if (tab === "messages") renderCenterConversations(activeConversationId);
      if (tab === "notifications") renderCenterNotifications();
      if (tab === "reports") renderManagerReports();
    }

    function createCenterRequest(vehicleId) {
      const vehicle = vehicleFor(vehicleId);
      if (!vehicle) {
        window.CarCareUI.toast("This vehicle is not available to your center.", "error");
        return;
      }
      if (vehicle.approvalStatus !== "approved" || vehicle.verificationStatus !== "verified") {
        window.CarCareUI.toast("Only administrator-approved, verified vehicles can be scheduled.", "error");
        return;
      }
      if (requestsForCenter().some((request) => request.vehicleId === vehicle.id && !["completed", "service-completed", "paid", "declined", "cancelled"].includes(request.status))) {
        window.CarCareUI.toast("An open service request already exists for this vehicle.", "error");
        return;
      }
      const urgency = urgencyItems().find((item) => item.vehicle.id === vehicle.id);
      const requestedParts = urgency ? urgency.attention.map((item) => item.part.id) : [];
      const orderNumber = nextOrderNumber();
      const request = {
        id: "request-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
        orderNumber,
        ownerId: vehicle.ownerId,
        vehicleId: vehicle.id,
        serviceCenterId: centerId,
        initiatedBy: "center",
        status: "requested",
        requestedParts,
        reason: "Parts are due or past their estimated expiry date.",
        createdAt: new Date().toISOString()
      };
      try {
        const notifications = withOwnerNotification(
          getData("notifications"),
          request.ownerId,
          request,
          "service-request",
          (centerUsers()[0]?.serviceCenterName || "Your service center") + " sent you a service request for " + vehicleLabel(vehicle) + "."
        );
        window.CarCareData.saveMany({
          serviceRequests: getData("serviceRequests").concat(request),
          notifications
        });
        renderDashboard();
        window.CarCareUI.toast("Service request " + orderNumber + " sent to " + (ownerFor(request.ownerId)?.name || "the owner") + ".", "success");
      } catch (error) {
        window.CarCareUI.toast("Service request could not be saved: " + error.message, "error");
      }
    }

    function nextOrderNumber() {
      const prefix = "CC-" + new Date().getFullYear() + "-";
      const numbers = getData("serviceRequests").map((request) => request.orderNumber)
        .filter((value) => typeof value === "string" && value.startsWith(prefix))
        .map((value) => Number(value.slice(prefix.length))).filter(Number.isFinite);
      return prefix + String((numbers.length ? Math.max(...numbers) : 0) + 1).padStart(5, "0");
    }

    function markPickedUp(requestId) {
      try {
        writeRequest(requestId, { status: "car-picked-up", pickedUpAt: new Date().toISOString() }, {
          type: "pickup-update",
          message: "Your car has been picked up by the service center."
        });
        renderDashboard();
        renderRequestDetail(requestId);
        window.CarCareUI.toast("Vehicle marked as picked up.", "success");
      } catch (error) {
        window.CarCareUI.toast(error.message, "error");
      }
    }

    function renderEstimateEditor(requestId) {
      const request = requestsForCenter().find((item) => item.id === requestId);
      if (!request || request.status !== "car-picked-up") return;
      const vehicleParts = getData("parts").filter((part) => part.vehicleId === request.vehicleId);
      const existing = estimateItemsFor(request);
      const panel = document.getElementById("request-detail-panel");
      const options = vehicleParts.map((part) => "<option value=\"" + escape(part.id) + "\">" + escape(part.partName) + "</option>").join("");
      panel.innerHTML += "<form class=\"center-estimate-form\" data-estimate-form=\"" + escape(requestId) + "\"><div class=\"center-subheading\"><div><h3>Damaged parts and costs</h3><p>Part prices are suggested from this center’s inventory and can be adjusted.</p></div><button class=\"button button-outline button-small\" type=\"button\" data-add-estimate-line>Add damaged part</button></div><div class=\"center-estimate-lines\" data-estimate-lines></div><div class=\"center-estimate-total\">Running total <strong data-estimate-total>$0.00</strong></div><div class=\"form-message\" data-estimate-message role=\"status\"></div><div class=\"center-form-actions\"><button class=\"button button-primary\" type=\"submit\">Send Estimate to Owner</button><button class=\"button button-quiet\" type=\"button\" data-cancel-estimate>Cancel</button></div></form>";
      const form = panel.querySelector("[data-estimate-form]");
      const lines = form.querySelector("[data-estimate-lines]");

      function addLine(item) {
        const row = document.createElement("div");
        row.className = "center-estimate-line";
        row.innerHTML = "<label>Damaged part<select name=\"partId\" required><option value=\"\">Choose a vehicle part</option>" + options + "<option value=\"__other__\">Other / not listed</option></select><input class=\"hidden\" name=\"customPartName\" type=\"text\" placeholder=\"Enter part name\"></label><label>Part cost<input name=\"partCost\" type=\"number\" min=\"0\" step=\"0.01\" value=\"0\" required></label><label>Labor cost<input name=\"laborCost\" type=\"number\" min=\"0\" step=\"0.01\" value=\"0\" required></label><button class=\"link-button\" type=\"button\" data-delete-line aria-label=\"Remove estimate line\">Remove</button>";
        lines.appendChild(row);
        if (item) {
          row.querySelector("[name=partId]").value = item.partId || "";
          if (!item.partId) {
            row.querySelector("[name=partId]").value = "__other__";
            row.querySelector("[name=customPartName]").classList.remove("hidden");
            row.querySelector("[name=customPartName]").value = item.partName;
          }
          row.querySelector("[name=partCost]").value = Number(item.partCost || 0).toFixed(2);
          row.querySelector("[name=laborCost]").value = Number(item.laborCost || 0).toFixed(2);
        }
        return row;
      }

      function updateTotal() {
        const total = Array.from(lines.querySelectorAll(".center-estimate-line")).reduce((sum, row) =>
          sum + Number(row.querySelector("[name=partCost]").value || 0) + Number(row.querySelector("[name=laborCost]").value || 0), 0);
        form.querySelector("[data-estimate-total]").textContent = "$" + total.toFixed(2);
      }

      if (existing.length) existing.forEach(addLine);
      else addLine();
      lines.addEventListener("change", (event) => {
        if (event.target.name === "partId") {
          const other = event.target.value === "__other__";
          const customName = event.target.closest(".center-estimate-line").querySelector("[name=customPartName]");
          customName.classList.toggle("hidden", !other);
          customName.required = other;
          const part = vehicleParts.find((item) => item.id === event.target.value);
          const row = event.target.closest(".center-estimate-line");
          row.querySelector("[name=partCost]").value = (part ? inventoryPrice(part.partName) : 0).toFixed(2);
        } else if (event.target.name === "customPartName") {
          const row = event.target.closest(".center-estimate-line");
          row.querySelector("[name=partCost]").value = inventoryPrice(event.target.value).toFixed(2);
        }
        updateTotal();
      });
      lines.addEventListener("input", (event) => {
        if (event.target.name === "customPartName") {
          event.target.closest(".center-estimate-line").querySelector("[name=partCost]").value = inventoryPrice(event.target.value).toFixed(2);
        }
        updateTotal();
      });
      form.querySelector("[data-add-estimate-line]").addEventListener("click", () => addLine());
      lines.addEventListener("click", (event) => {
        if (event.target.matches("[data-delete-line]")) {
          event.target.closest(".center-estimate-line").remove();
          updateTotal();
        }
      });
      form.querySelector("[data-cancel-estimate]").addEventListener("click", () => renderRequestDetail(requestId));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const rows = Array.from(lines.querySelectorAll(".center-estimate-line"));
        if (!rows.length) {
          form.querySelector("[data-estimate-message]").textContent = "Add at least one damaged part to the estimate.";
          return;
        }
        const items = [];
        for (const row of rows) {
          const partId = row.querySelector("[name=partId]").value;
          const part = vehicleParts.find((item) => item.id === partId);
          const partName = partId === "__other__" ? row.querySelector("[name=customPartName]").value.trim() : part && part.partName;
          const partCost = Number(row.querySelector("[name=partCost]").value);
          const laborCost = Number(row.querySelector("[name=laborCost]").value);
          if (!partName || (partId !== "__other__" && !part) || !Number.isFinite(partCost) || partCost < 0 || !Number.isFinite(laborCost) || laborCost < 0) {
            form.querySelector("[data-estimate-message]").textContent = "Choose or name each damaged part and enter valid non-negative costs.";
            return;
          }
          items.push({ id: "estimate-item-" + Date.now() + "-" + items.length, partId: part ? part.id : null, partName, partCost, laborCost });
        }
        const total = items.reduce((sum, item) => sum + item.partCost + item.laborCost, 0);
        try {
          writeRequest(requestId, {
            status: "estimate-ready",
            estimateItems: items,
            estimateTotal: Number(total.toFixed(2)),
            estimateSentAt: new Date().toISOString(),
            selectedPartsForService: []
          }, {
            type: "estimate-ready",
            message: (centerUsers()[0]?.serviceCenterName || "Your service center") + " has sent a service estimate for " + (vehicleLabel(vehicleFor(request.vehicleId)) + ". Review and confirm the parts you want serviced.")
          });
          renderRequests();
          renderRequestDetail(requestId);
          window.CarCareUI.toast("Estimate sent to the owner for confirmation.", "success");
        } catch (error) {
          form.querySelector("[data-estimate-message]").textContent = "Estimate could not be saved: " + error.message;
        }
      });
      updateTotal();
      form.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function renderVehicleInfo(vehicle) {
      if (!vehicle) return "";
      const owner = ownerFor(vehicle.ownerId);
      const parts = getData("parts").filter((part) => part.vehicleId === vehicle.id);
      const history = getData("serviceHistory").filter((entry) => entry.vehicleId === vehicle.id)
        .sort((left, right) => new Date(right.date) - new Date(left.date));
      return "<section class=\"center-panel center-vehicle-result\"><div class=\"center-panel-heading\"><div><p class=\"eyebrow\">CUSTOMER VEHICLE</p><h2>" + escape(vehicleLabel(vehicle)) + "</h2><p>Registration: " + escape(vehicle.registrationNumber || vehicle.vehicleNumber) + " · VIN: " + escape(vehicle.vin) + "</p></div></div>" +
        "<div class=\"center-customer-detail\"><div><small>CUSTOMER</small>" + customerMarkup(owner) + "</div><div><small>VEHICLE</small><strong>" + escape(vehicleLabel(vehicle)) + "</strong><span>Registration: " + escape(vehicle.registrationNumber || vehicle.vehicleNumber) + "</span><span>VIN: " + escape(vehicle.vin) + "</span></div></div>" +
        "<div class=\"center-mileage-panel\"><div><strong>Current odometer</strong><span>" + (Number.isSafeInteger(vehicle.currentMileage) ? vehicle.currentMileage.toLocaleString() + " mi" : "Not recorded") +
        "</span><small>Last updated " + (vehicle.mileageUpdatedAt ? escape(new Date(vehicle.mileageUpdatedAt).toLocaleString()) : "not recorded") + "</small></div><form data-mileage-form=\"" + escape(vehicle.id) +
        "\" novalidate><label>Update mileage<input name=\"mileage\" type=\"number\" min=\"0\" max=\"9999999\" step=\"1\" value=\"" + (Number.isSafeInteger(vehicle.currentMileage) ? vehicle.currentMileage : "") + "\" required></label>" +
        "<button class=\"button button-outline button-small\" type=\"submit\">Save mileage</button><p class=\"form-message\" data-mileage-message role=\"status\" aria-live=\"polite\"></p></form></div>" +
        (!vehicle.assignedCenterId ? "<p class=\"center-inline-note\">Saving these initial part records will assign this customer vehicle to your service center.</p>" : "") +
        "<form class=\"center-parts-form\" data-parts-form=\"" + escape(vehicle.id) + "\"><div class=\"center-subheading\"><div><h3>Parts and maintenance intervals</h3><p>Sample intervals are editable; confirm intervals with vehicle guidance.</p></div><button type=\"button\" class=\"button button-outline button-small\" data-add-vehicle-part>Add part</button></div><div class=\"center-part-edit-list\">" +
        parts.map((part) => partEditRow(part, vehicle.id)).join("") +
        "</div><div class=\"form-message\" data-parts-message role=\"status\"></div><button class=\"button button-primary button-small\" type=\"submit\">Save part records</button></form>" +
        "<div class=\"center-history\"><h3>Service History</h3>" + (history.length ? history.map((entry) =>
          "<article class=\"center-history-row\"><div><strong>" + escape(window.CarCareUI.formatDate(entry.date)) + " · " + escape(entry.serviceCenterName || "Service center") + "</strong><small>" + escape((entry.partsChanged || []).join(", ")) + " · Technician: " + escape(entry.technician || "Not recorded") + "</small></div><strong>$" + Number(entry.cost || 0).toFixed(2) + "</strong></article>"
        ).join("") : "<p class=\"center-empty-state\">No service history recorded for this vehicle.</p>") + "</div></section>";
    }

    function renderInventory() {
      const inventory = inventoryForCenter().sort((left, right) => left.partName.localeCompare(right.partName));
      document.getElementById("center-inventory-table").innerHTML = inventory.length ? inventory.map((item) => {
        const low = Number(item.quantity || 0) <= Number(item.reorderLevel || 0);
        const reorderControl = isManager()
          ? "<td><div class=\"center-reorder-control\"><input type=\"number\" min=\"0\" step=\"1\" value=\"" + Number(item.reorderLevel || 0) + "\" data-reorder-level=\"" + escape(item.id) + "\" aria-label=\"Reorder level for " + escape(item.partName) + "\"><button type=\"button\" class=\"link-button\" data-save-reorder=\"" + escape(item.id) + "\">Save</button></div></td>"
          : "<td>" + Number(item.reorderLevel || 0) + "</td>";
        return "<tr><td><strong>" + escape(item.partName) + "</strong></td><td>" + escape(item.sku || "—") + "</td><td>" + escape((item.compatibleMakes || []).join(", ") || "Various") + "</td><td>" + Number(item.quantity || 0) + "</td><td>" + Number(item.quantityReserved || 0) + "</td>" + reorderControl + "<td>$" + Number(item.unitPrice || 0).toFixed(2) + "</td><td>" + (low ? "<span class=\"table-status expired\">Low stock</span>" : "<span class=\"table-status ok\">In stock</span>") + "</td></tr>";
      }).join("") : "<tr><td colspan=\"8\" class=\"center-table-empty\">No inventory has been recorded for this service center.</td></tr>";
      document.getElementById("center-inventory-actions").innerHTML = isManager()
        ? "<p>Only managers can edit reorder levels or schedule and approve shipments.</p>"
        : "<p>Need more stock? Use Part Shipments to submit a shipment request to your manager.</p>";
      renderInventoryActivity();
    }

    function renderInventoryActivity() {
      const rows = getData("inventoryActivity").filter((entry) => entry.serviceCenterId === centerId)
        .sort((left, right) => new Date(right.date) - new Date(left.date));
      document.getElementById("center-inventory-activity").innerHTML = rows.length ? rows.map((entry) =>
        "<tr><td>" + escape(window.CarCareUI.formatDate(String(entry.date || "").slice(0, 10))) + "</td><td>" + escape(entry.part || "Part") + "</td><td>" + escape(entry.change || "Updated") + "</td><td>" + escape(entry.reason || "Inventory update") + "</td><td>" + escape(entry.orderNumber || "—") + "</td></tr>"
      ).join("") : "<tr><td colspan=\"5\" class=\"center-table-empty\">No inventory activity has been recorded yet.</td></tr>";
    }

    function renderShipmentForm() {
      const form = document.getElementById("shipment-form");
      const inventory = inventoryForCenter().sort((left, right) => left.partName.localeCompare(right.partName));
      document.getElementById("shipment-role-label").textContent = isManager() ? "Manager controls" : "Technician request";
      document.getElementById("shipment-form-heading").textContent = isManager() ? "Schedule Shipment" : "Request a Shipment";
      document.getElementById("shipment-form-help").textContent = isManager()
        ? "Schedule deliveries and approve technician requests. Received shipments update stock automatically."
        : "Submit a restock request for manager approval. You can track shipment status here.";
      form.innerHTML = "<div class=\"center-shipment-fields\"><label>Part<select name=\"inventoryId\" required><option value=\"\">Choose a warehouse part</option>" +
        inventory.map((item) => "<option value=\"" + escape(item.id) + "\">" + escape(item.partName + " · " + item.sku) + "</option>").join("") +
        "</select></label><label>Quantity<input type=\"number\" name=\"quantity\" min=\"1\" step=\"1\" required></label><label>" + (isManager() ? "Manufacturer / supplier" : "Suggested manufacturer / supplier") + "<input name=\"supplier\" required placeholder=\"Supplier name\"></label><label>Expected delivery date<input type=\"date\" name=\"expectedDate\" min=\"" + todayString() + "\" required></label></div>" +
        "<div class=\"form-message\" data-shipment-message role=\"status\"></div><button class=\"button button-primary\" type=\"submit\">" + (isManager() ? "Schedule Shipment" : "Request Shipment") + "</button>";
      form.elements.expectedDate.min = todayString();
    }

    function shipmentAction(shipment) {
      if (!isManager()) return "<span class=\"center-inline-note\">" + (shipment.status === "Requested" ? "Awaiting manager approval" : "Manager updates shipment status") + "</span>";
      if (shipment.status === "Requested") return "<button type=\"button\" class=\"button button-outline button-small\" data-shipment-status=\"" + escape(shipment.id) + "\" data-next-status=\"Scheduled\">Approve &amp; Schedule</button>";
      if (shipment.status === "Scheduled") return "<button type=\"button\" class=\"button button-outline button-small\" data-shipment-status=\"" + escape(shipment.id) + "\" data-next-status=\"In Transit\">Mark In Transit</button>";
      if (shipment.status === "In Transit") return "<button type=\"button\" class=\"button button-primary button-small\" data-shipment-status=\"" + escape(shipment.id) + "\" data-next-status=\"Received\">Mark Received</button>";
      return "<span class=\"center-inline-note\">Stock received</span>";
    }

    function renderShipments() {
      const shipments = getData("shipments").filter((shipment) => shipment.serviceCenterId === centerId)
        .sort((left, right) => new Date(right.createdAt || right.expectedDate || 0) - new Date(left.createdAt || left.expectedDate || 0));
      document.getElementById("center-shipments-table").innerHTML = shipments.length ? shipments.map((shipment) => {
        const label = shipment.status || "Scheduled";
        const statusClassName = label === "Received" ? "ok" : label === "Requested" ? "due" : "due";
        return "<tr><td><strong>" + escape(shipment.item || "Part") + "</strong></td><td>" + Number(shipment.quantity || 0) + "</td><td>" + escape(shipment.supplier || "Not recorded") + "</td><td>" + escape(shipment.expectedDate ? window.CarCareUI.formatDate(shipment.expectedDate) : "Not set") + "</td><td><span class=\"table-status " + statusClassName + "\">" + escape(label) + "</span></td><td>" + shipmentAction(shipment) + "</td></tr>";
      }).join("") : "<tr><td colspan=\"6\" class=\"center-table-empty\">No part shipments for this service center.</td></tr>";
    }

    function createShipment(form) {
      const item = inventoryForCenter().find((entry) => entry.id === form.elements.inventoryId.value);
      const quantity = Number(form.elements.quantity.value);
      const supplier = form.elements.supplier.value.trim();
      const expectedDate = form.elements.expectedDate.value;
      const message = form.querySelector("[data-shipment-message]");
      if (!item) {
        message.textContent = "Choose a part in this center’s inventory.";
        return;
      }
      if (!Number.isInteger(quantity) || quantity < 1) {
        message.textContent = "Enter a whole quantity greater than zero.";
        return;
      }
      if (!supplier || !expectedDate || expectedDate < todayString()) {
        message.textContent = "Enter a supplier and a delivery date that is today or later.";
        return;
      }
      const shipment = {
        id: "shipment-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        serviceCenterId: centerId,
        inventoryId: item.id,
        item: item.partName,
        quantity,
        supplier,
        expectedDate,
        status: isManager() ? "Scheduled" : "Requested",
        createdAt: new Date().toISOString(),
        requestedBy: isManager() ? null : session.id,
        scheduledBy: isManager() ? session.id : null
      };
      try {
        saveData("shipments", getData("shipments").concat(shipment));
        form.reset();
        form.elements.expectedDate.min = todayString();
        renderShipments();
        window.CarCareUI.toast(isManager() ? "Shipment scheduled." : "Shipment request sent to your manager.", "success");
      } catch (error) {
        message.textContent = "Shipment could not be saved: " + error.message;
      }
    }

    function updateShipmentStatus(shipmentId, nextStatus) {
      if (!isManager()) {
        window.CarCareUI.toast("Only a manager can approve or update shipments.", "error");
        return;
      }
      const shipments = getData("shipments");
      const shipment = shipments.find((item) => item.id === shipmentId && item.serviceCenterId === centerId);
      const transitions = { Requested: "Scheduled", Scheduled: "In Transit", "In Transit": "Received" };
      if (!shipment || transitions[shipment.status] !== nextStatus) {
        window.CarCareUI.toast("This shipment status cannot be changed.", "error");
        return;
      }
      try {
        const updated = Object.assign({}, shipment, {
          status: nextStatus,
          updatedAt: new Date().toISOString(),
          ...(nextStatus === "Scheduled" ? { scheduledBy: session.id } : {}),
          ...(nextStatus === "In Transit" ? { shippedAt: new Date().toISOString() } : {}),
          ...(nextStatus === "Received" ? { receivedAt: new Date().toISOString(), receivedBy: session.id } : {})
        });
        if (nextStatus === "Received") {
          const inventory = getData("inventory");
          const item = inventory.find((entry) => entry.id === shipment.inventoryId && entry.serviceCenterId === centerId) ||
            inventory.find((entry) => entry.serviceCenterId === centerId && entry.partName === shipment.item);
          if (!item) throw new Error("The shipment’s inventory item could not be found.");
          item.quantity = Number(item.quantity || 0) + Number(shipment.quantity || 0);
          saveInventoryChanges(inventory, [
            inventoryActivityEntry(item, Number(shipment.quantity || 0), 0, "Shipment received from " + (shipment.supplier || "supplier"), shipment.orderNumber)
          ]);
        }
        saveData("shipments", shipments.map((item) => item.id === shipmentId ? updated : item));
        if (nextStatus === "Received") syncConfirmedReservations(true);
        renderShipments();
        renderInventory();
        renderRequests();
        if (activeRequestId) renderRequestDetail(activeRequestId);
        window.CarCareUI.toast(nextStatus === "Received" ? "Shipment received. Inventory and reservations updated." : "Shipment status updated to " + nextStatus + ".", "success");
      } catch (error) {
        window.CarCareUI.toast("Shipment could not be updated: " + error.message, "error");
      }
    }

    function updateReorderLevel(inventoryId) {
      if (!isManager()) {
        window.CarCareUI.toast("Only a manager can edit reorder levels.", "error");
        return;
      }
      const input = document.querySelector("[data-reorder-level=\"" + CSS.escape(inventoryId) + "\"]");
      const value = Number(input && input.value);
      if (!Number.isInteger(value) || value < 0) {
        window.CarCareUI.toast("Reorder level must be a whole number zero or greater.", "error");
        return;
      }
      const inventory = getData("inventory");
      const target = inventory.find((item) => item.id === inventoryId && item.serviceCenterId === centerId);
      if (!target) {
        window.CarCareUI.toast("Inventory item not found for this center.", "error");
        return;
      }
      const previous = Number(target.reorderLevel || 0);
      target.reorderLevel = value;
      saveData("inventory", inventory);
      const activity = inventoryActivityEntry(target, 0, 0, "Reorder level changed from " + previous + " to " + value, "");
      saveData("inventoryActivity", getData("inventoryActivity").concat(activity));
      renderInventory();
      window.CarCareUI.toast("Reorder level updated.", "success");
    }

    function partEditRow(part, vehicleId) {
      const vehicle = vehicleFor(vehicleId || (part && part.vehicleId));
      const defaults = window.CarCareData.defaultMaintenanceIntervals(part ? part.partName : "");
      const intervalMonths = part ? part.maintenanceIntervalMonths : defaults.maintenanceIntervalMonths;
      const intervalMiles = part ? part.maintenanceIntervalMiles : defaults.maintenanceIntervalMiles;
      const installedMileage = part && Number.isSafeInteger(part.installedMileage)
        ? part.installedMileage
        : vehicle && Number.isSafeInteger(vehicle.currentMileage) ? vehicle.currentMileage : "";
      return "<div class=\"center-part-edit-row\" data-part-row>" +
        "<input type=\"hidden\" name=\"partId\" value=\"" + escape(part ? part.id : "") + "\">" +
        "<label>Part name<input name=\"partName\" value=\"" + escape(part ? part.partName : "") + "\" required></label>" +
        "<label>Install date<input name=\"installDate\" type=\"date\" value=\"" + escape(part ? part.installDate || "" : todayString()) + "\" required></label>" +
        "<label>Date due<input name=\"expiryDate\" type=\"date\" value=\"" + escape(part ? part.expiryDate || "" : "") + "\"></label>" +
        "<label>Interval (months)<input name=\"intervalMonths\" type=\"number\" min=\"0\" max=\"120\" step=\"1\" value=\"" + escape(intervalMonths) + "\" required></label>" +
        "<label>Interval (miles)<input name=\"intervalMiles\" type=\"number\" min=\"0\" max=\"500000\" step=\"1\" value=\"" + escape(intervalMiles) + "\" required></label>" +
        "<label>Installed at mileage<input name=\"installedMileage\" type=\"number\" min=\"0\" max=\"9999999\" step=\"1\" value=\"" + escape(installedMileage) + "\"></label>" +
        (part ? "<span class=\"table-status " + partState(part).className + "\">" + escape(partState(part).status) + "</span>" : "<span class=\"center-inline-note\">New record</span>") +
        "</div>";
    }

    function searchVehicles(query) {
      const value = query.trim().toLowerCase();
      const target = document.getElementById("vehicle-search-results");
      if (!value) {
        target.innerHTML = "<div class=\"center-panel\"><div class=\"center-empty-state\">Enter a vehicle number to search customer vehicles.</div></div>";
        return;
      }
      const visibleIds = new Set(centerVehicles().map((vehicle) => vehicle.id));
      const results = getData("vehicles").filter((vehicle) =>
        (vehicle.registrationNumber || vehicle.vehicleNumber).toLowerCase().includes(value) &&
        vehicle.approvalStatus === "approved" && vehicle.verificationStatus === "verified" &&
        (visibleIds.has(vehicle.id) || !vehicle.assignedCenterId)
      );
      target.innerHTML = results.length
        ? results.map(renderVehicleInfo).join("")
        : "<div class=\"center-panel\"><div class=\"center-empty-state\">No customer vehicles found for that vehicle number.</div></div>";
    }

    function completeService(form) {
      const requestId = form.dataset.completeForm;
      const request = requestsForCenter().find((item) => item.id === requestId);
      if (!request || request.status !== "in-service") throw new Error("This request is not ready to complete.");
      const selectedItems = selectedEstimateItems(request);
      const items = Array.from(form.querySelectorAll("[data-completion-part]"));
      if (items.length !== selectedItems.length || !items.length) throw new Error("Part completion details are missing.");
      if (reservationsFor(request).some((reservation) => reservation.status !== "reserved")) {
        throw new Error("A confirmed part is still out of stock. Receive its shipment before completing service.");
      }
      const partCollection = getData("parts");
      const vehicle = vehicleFor(request.vehicleId);
      if (!vehicle) throw new Error("The vehicle record could not be found.");
      const changedNames = [];
      items.forEach((fieldset) => {
        const item = selectedItems.find((entry) => entry.id === fieldset.querySelector("[name=itemId]").value);
        if (!item) throw new Error("An estimate item could not be matched to its completion details.");
        const installDate = fieldset.querySelector("[name=installDate]").value;
        let expiryDate = fieldset.querySelector("[name=expiryDate]").value;
        const intervalMonths = Number(fieldset.querySelector("[name=intervalMonths]").value);
        const intervalMiles = Number(fieldset.querySelector("[name=intervalMiles]").value);
        if (!installDate || installDate > todayString()) throw new Error("Each install date must be today or earlier.");
        if (!Number.isInteger(intervalMonths) || intervalMonths < 0 || intervalMonths > 120 ||
            !Number.isInteger(intervalMiles) || intervalMiles < 0 || intervalMiles > 500000 ||
            (intervalMonths === 0 && intervalMiles === 0)) {
          throw new Error("Enter at least one valid maintenance interval: 1–120 months or 1–500,000 miles.");
        }
        if (intervalMonths > 0 && !expiryDate) {
          expiryDate = addMonths(new Date(installDate + "T00:00:00"), intervalMonths);
        }
        if (expiryDate && expiryDate < installDate) throw new Error("Each next date due must be on or after its install date.");
        if (intervalMiles > 0 && (!Number.isSafeInteger(vehicle.currentMileage) ||
            vehicle.currentMileage + intervalMiles > 9999999)) {
          throw new Error("Record a valid current odometer reading before applying a mileage-based interval.");
        }
        const nextDueAtMileage = intervalMiles > 0 ? vehicle.currentMileage + intervalMiles : null;
        const part = partCollection.find((entry) => entry.id === item.partId && entry.vehicleId === request.vehicleId);
        if (part) {
          part.installDate = installDate;
          part.expiryDate = expiryDate;
          part.maintenanceIntervalMonths = intervalMonths;
          part.maintenanceIntervalMiles = intervalMiles;
          part.installedMileage = intervalMiles > 0 ? vehicle.currentMileage : null;
          part.nextDueAtMileage = nextDueAtMileage;
        } else {
          partCollection.push({
            id: "part-" + Date.now() + "-" + changedNames.length,
            vehicleId: request.vehicleId,
            partName: item.partName,
            installDate,
            expiryDate,
            maintenanceIntervalMonths: intervalMonths,
            maintenanceIntervalMiles: intervalMiles,
            installedMileage: intervalMiles > 0 ? vehicle.currentMileage : null,
            nextDueAtMileage
          });
        }
        changedNames.push(item.partName);
      });
      const total = selectedItems.reduce((sum, item) => sum + Number(item.partCost || 0) + Number(item.laborCost || 0), 0);
      const historyId = "service-" + Date.now();
      const centerUser = centerUsers().find((user) => user.id === session.id);
      const serviceHistory = getData("serviceHistory");
      const historyRecord = {
        id: historyId,
        ownerId: request.ownerId,
        vehicleId: request.vehicleId,
        serviceCenterId: centerId,
        serviceCenterName: centerUser?.serviceCenterName || window.CarCareData.getServiceCenterName(centerId) || "Service center",
        technician: session.name,
        date: todayString(),
        mileageAtService: Number.isSafeInteger(vehicle.currentMileage) ? vehicle.currentMileage : null,
        partsChanged: changedNames,
        cost: Number(total.toFixed(2)),
        serviceCompleted: true,
        paymentStatus: "Due",
        serviceRequestId: request.id
      };
      const inventory = getData("inventory");
      const activities = [];
      reservationsFor(request).filter((reservation) => reservation.status === "reserved").forEach((reservation) => {
        const item = inventory.find((entry) => entry.id === reservation.inventoryId && entry.serviceCenterId === centerId);
        if (!item) throw new Error("Reserved inventory for " + reservation.partName + " could not be found.");
        const quantity = Number(reservation.quantity || 1);
        if (Number(item.quantity || 0) < quantity || Number(item.quantityReserved || 0) < quantity) {
          throw new Error("Inventory for " + reservation.partName + " changed before completion. Review stock and reservations.");
        }
        item.quantity -= quantity;
        item.quantityReserved -= quantity;
        activities.push(inventoryActivityEntry(item, -quantity, -quantity, "Used for completed service", request.orderNumber));
      });
      const completedAt = new Date().toISOString();
      const updated = Object.assign({}, request, {
        status: "completed",
        inventoryConsumedAt: completedAt,
        serviceHistoryId: historyId,
        serviceCompletedAt: completedAt,
        serviceCost: historyRecord.cost,
        paymentStatus: "due",
        updatedAt: completedAt
      });
      const updates = {
        parts: partCollection,
        serviceHistory: serviceHistory.concat(historyRecord),
        serviceRequests: getData("serviceRequests").map((item) => item.id === request.id ? updated : item)
      };
      if (activities.length) {
        updates.inventory = inventory;
        updates.inventoryActivity = getData("inventoryActivity").concat(activities);
      }
      updates.notifications = withOwnerNotification(
        getData("notifications"),
        updated.ownerId,
        updated,
        "service-completed",
        "Your service is complete. Payment of $" + historyRecord.cost.toFixed(2) + " is due."
      );
      window.CarCareData.saveMany(updates);
      renderDashboard();
      renderRequestDetail(requestId);
      window.CarCareUI.toast("Service completed, part records updated, and service history saved.", "success");
    }

    document.querySelectorAll("[data-center-tab]").forEach((button) => button.addEventListener("click", () => openTab(button.dataset.centerTab)));
    document.getElementById("center-followups").addEventListener("click", (event) => {
      const button = event.target.closest("[data-send-request]");
      if (button) createCenterRequest(button.dataset.sendRequest);
    });
    document.addEventListener("click", (event) => {
      const openConversation = event.target.closest("[data-center-open-thread]");
      if (openConversation) {
        activeConversationId = openConversation.dataset.centerOpenThread;
        openTab("messages");
        return;
      }
      if (event.target.closest("[data-center-close-thread]")) {
        activeConversationId = null;
        renderCenterConversations(null);
        return;
      }
      const readNotification = event.target.closest("[data-center-notification-read]");
      if (readNotification) {
        const notifications = getData("notifications").map((item) =>
          item.id === readNotification.dataset.centerNotificationRead && item.serviceCenterId === centerId
            ? Object.assign({}, item, { read: true })
            : item
        );
        saveData("notifications", notifications);
        renderCenterNotifications();
        return;
      }
      const tabButton = event.target.closest("[data-open-tab]");
      if (tabButton) {
        openTab(tabButton.dataset.openTab);
        return;
      }
      const open = event.target.closest("[data-open-request]");
      if (open) {
        openTab("requests");
        renderRequestDetail(open.dataset.openRequest);
        return;
      }
      const close = event.target.closest("[data-close-detail]");
      if (close) {
        activeRequestId = null;
        document.getElementById("request-detail-panel").classList.add("hidden");
        return;
      }
      const pickup = event.target.closest("[data-pickup]");
      if (pickup) {
        markPickedUp(pickup.dataset.pickup);
        return;
      }
      const estimate = event.target.closest("[data-start-estimate]");
      if (estimate) {
        renderEstimateEditor(estimate.dataset.startEstimate);
        return;
      }
      const startService = event.target.closest("[data-start-service]");
      if (startService) {
        try {
          syncConfirmedReservations(false);
          const request = requestsForCenter().find((item) => item.id === startService.dataset.startService);
          if (!request || reservationShortages(request).length) {
            renderRequests();
            renderRequestDetail(startService.dataset.startService);
            window.CarCareUI.toast("Parts are not available yet. Schedule and receive a shipment before starting service.", "error");
            return;
          }
          const updated = writeRequest(startService.dataset.startService, {
            status: "in-service",
            serviceStartedAt: new Date().toISOString()
          }, {
            type: "service-started",
            message: "The service center has started work on the parts you confirmed."
          });
          renderRequests();
          renderRequestDetail(updated.id);
          window.CarCareUI.toast("Service started.", "success");
        } catch (error) {
          window.CarCareUI.toast(error.message, "error");
        }
        return;
      }
      const shipmentStatus = event.target.closest("[data-shipment-status]");
      if (shipmentStatus) {
        updateShipmentStatus(shipmentStatus.dataset.shipmentStatus, shipmentStatus.dataset.nextStatus);
        return;
      }
      const reorder = event.target.closest("[data-save-reorder]");
      if (reorder) updateReorderLevel(reorder.dataset.saveReorder);
    });
    document.addEventListener("submit", (event) => {
      const messageForm = event.target.closest("[data-message-form]");
      if (messageForm) {
        event.preventDefault();
        const message = messageForm.querySelector("[data-message-error]");
        try {
          window.CarCareMessaging.send(messageForm.dataset.messageForm, session, messageForm.elements.body.value);
          activeConversationId = messageForm.dataset.messageForm;
          renderCenterConversations(activeConversationId);
          renderCenterNotifications();
        } catch (error) {
          message.textContent = error.message;
        }
        return;
      }
      const mileageForm = event.target.closest("[data-mileage-form]");
      if (mileageForm) {
        event.preventDefault();
        const message = mileageForm.querySelector("[data-mileage-message]");
        const mileageValue = mileageForm.elements.mileage.value.trim();
        const mileage = Number(mileageValue);
        if (!mileageValue || !Number.isSafeInteger(mileage) || mileage < 0 || mileage > 9999999) {
          message.textContent = "Enter a whole odometer reading from 0 to 9,999,999.";
          return;
        }
        try {
          window.CarCareData.updateVehicleMileage(mileageForm.dataset.mileageForm, mileage, session.id);
          searchVehicles(document.getElementById("vehicle-search-input").value);
          renderDashboard();
          window.CarCareUI.toast("Odometer reading updated.", "success");
        } catch (error) {
          message.textContent = error.message;
        }
        return;
      }
      const completionFormElement = event.target.closest("[data-complete-form]");
      if (completionFormElement) {
        event.preventDefault();
        const message = completionFormElement.querySelector("[data-complete-message]");
        try {
          completeService(completionFormElement);
        } catch (error) {
          message.textContent = error.message;
        }
        return;
      }
      const partForm = event.target.closest("[data-parts-form]");
      if (partForm) {
        event.preventDefault();
        try {
          const vehicleId = partForm.dataset.partsForm;
          const current = getData("parts");
          const rows = Array.from(partForm.querySelectorAll("[data-part-row]"));
          const updatedParts = current.filter((part) => part.vehicleId !== vehicleId);
          const vehicle = getData("vehicles").find((item) => item.id === vehicleId);
          if (!vehicle) throw new Error("The customer vehicle could not be found.");
          for (const row of rows) {
            const partName = row.querySelector("[name=partName]").value.trim();
            const installDate = row.querySelector("[name=installDate]").value;
            let expiryDate = row.querySelector("[name=expiryDate]").value;
            const intervalMonths = Number(row.querySelector("[name=intervalMonths]").value);
            const intervalMiles = Number(row.querySelector("[name=intervalMiles]").value);
            const installedMileageValue = row.querySelector("[name=installedMileage]").value;
            const installedMileage = installedMileageValue === "" ? null : Number(installedMileageValue);
            if (!partName || !installDate || installDate > todayString()) {
              throw new Error("Enter a part name and an install date that is today or earlier.");
            }
            if (!Number.isInteger(intervalMonths) || intervalMonths < 0 || intervalMonths > 120 ||
                !Number.isInteger(intervalMiles) || intervalMiles < 0 || intervalMiles > 500000 ||
                (intervalMonths === 0 && intervalMiles === 0)) {
              throw new Error("Enter at least one valid maintenance interval: 1–120 months or 1–500,000 miles.");
            }
            if (intervalMonths > 0 && !expiryDate) {
              expiryDate = addMonths(new Date(installDate + "T00:00:00"), intervalMonths);
            }
            if (expiryDate && expiryDate < installDate) {
              throw new Error("The date due must be on or after the install date.");
            }
            if (intervalMiles > 0 && (!Number.isSafeInteger(installedMileage) || installedMileage < 0 ||
                installedMileage > 9999999 || installedMileage + intervalMiles > 9999999)) {
              throw new Error("Enter a valid installed mileage before setting a mileage-based interval.");
            }
            updatedParts.push({
              id: row.querySelector("[name=partId]").value || "part-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
              vehicleId,
              partName,
              installDate,
              expiryDate,
              maintenanceIntervalMonths: intervalMonths,
              maintenanceIntervalMiles: intervalMiles,
              installedMileage: intervalMiles > 0 ? installedMileage : null,
              nextDueAtMileage: intervalMiles > 0 ? installedMileage + intervalMiles : null
            });
          }
          const vehicles = getData("vehicles").map((item) =>
            item.id === vehicleId && !item.assignedCenterId ? Object.assign({}, item, { assignedCenterId: centerId }) : item
          );
          window.CarCareData.saveMany({ parts: updatedParts, vehicles });
          window.CarCareUI.toast("Vehicle part records updated.", "success");
          searchVehicles(document.getElementById("vehicle-search-input").value);
          renderDashboard();
        } catch (error) {
          partForm.querySelector("[data-parts-message]").textContent = error.message;
        }
        return;
      }
      const searchForm = event.target.closest("#vehicle-search-form");
      if (searchForm) {
        event.preventDefault();
        searchVehicles(searchForm.elements.vehicleNumber.value);
        return;
      }
      const shipmentForm = event.target.closest("#shipment-form");
      if (shipmentForm) {
        event.preventDefault();
        createShipment(shipmentForm);
        return;
      }
      const estimateForm = event.target.closest("[data-estimate-form]");
      if (estimateForm) {
        event.preventDefault();
        return;
      }
    });
    document.addEventListener("click", (event) => {
      const addPart = event.target.closest("[data-add-vehicle-part]");
      if (addPart) {
        const rows = addPart.closest("[data-parts-form]").querySelector(".center-part-edit-list");
        rows.insertAdjacentHTML("beforeend", partEditRow(null, addPart.closest("[data-parts-form]").dataset.partsForm));
      }
      const removeEstimate = event.target.closest("[data-remove-estimate]");
      if (removeEstimate && activeRequestId) {
        const request = requestsForCenter().find((item) => item.id === activeRequestId);
        if (!request) return;
        try {
          const updatedItems = estimateItemsFor(request).filter((item) => item.id !== removeEstimate.dataset.removeEstimate);
          writeRequest(request.id, { estimateItems: updatedItems, estimateTotal: updatedItems.reduce((sum, item) => sum + Number(item.partCost || 0) + Number(item.laborCost || 0), 0) });
          renderRequestDetail(request.id);
        } catch (error) {
          window.CarCareUI.toast(error.message, "error");
        }
      }
    });

    document.getElementById("center-title").textContent = session.name ? "Welcome back, " + session.name + "." : "Service Center Dashboard.";
    document.getElementById("center-role").textContent = session.role === "manager" ? "Manager" : session.role === "technician" ? "Technician" : "Service Center";
    const firstUser = centerUsers()[0];
    if (firstUser && firstUser.serviceCenterName) document.getElementById("center-title").textContent = firstUser.serviceCenterName;
    renderDashboard();
  });
}());
