(function () {
  "use strict";

  const STORAGE_KEY = "carcare.prototype.data.v2";
  const COLLECTIONS = [
    "users", "vehicles", "parts", "serviceRequests", "serviceHistory",
    "notifications", "inventory", "inventoryActivity", "shipments", "vehicleModels", "payments", "reports",
    "messages", "odometerReadings"
  ];
  const OPTIONAL_COLLECTIONS = ["inventoryActivity", "messages", "odometerReadings"];
  const VIN_LOOKUP_RECORDS = [
    { vin: "1CCARE00000000001", vehicleMake: "Honda", carModel: "Civic", year: 2022 },
    { vin: "1TCARE00000000002", vehicleMake: "Toyota", carModel: "Corolla", year: 2021 },
    { vin: "1MCARE00000000004", vehicleMake: "Ford", carModel: "Escape", year: 2022 }
  ];
  const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

  function normalizeVin(value) {
    return String(value || "").trim().toUpperCase();
  }

  function normalizeRegistrationNumber(value) {
    return String(value || "").trim().toUpperCase();
  }

  function vehicleIdentifierError(vin, registrationNumber, excludeVehicleId) {
    const normalizedVin = normalizeVin(vin);
    const normalizedRegistrationNumber = normalizeRegistrationNumber(registrationNumber);
    if (!VIN_PATTERN.test(normalizedVin)) {
      return "Enter a valid 17-character VIN using letters A–H, J–N, P, and R–Z and digits.";
    }
    if (!normalizedRegistrationNumber) return "Enter a registration number.";
    const duplicateVin = state.vehicles.some((vehicle) =>
      vehicle.id !== excludeVehicleId && normalizeVin(vehicle.vin) === normalizedVin
    );
    if (duplicateVin) return "A vehicle with this VIN is already registered.";
    const duplicateRegistration = state.vehicles.some((vehicle) =>
      vehicle.id !== excludeVehicleId &&
      normalizeRegistrationNumber(vehicle.registrationNumber || vehicle.vehicleNumber) === normalizedRegistrationNumber
    );
    if (duplicateRegistration) return "A vehicle with this registration number is already registered.";
    return "";
  }

  function dateOffset(days) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + days);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  }

  function defaultMaintenanceIntervals(partName) {
    const name = String(partName || "").toLowerCase();
    if (name.includes("oil")) return { maintenanceIntervalMonths: 6, maintenanceIntervalMiles: 5000 };
    if (name.includes("brake")) return { maintenanceIntervalMonths: 24, maintenanceIntervalMiles: 25000 };
    if (name.includes("battery")) return { maintenanceIntervalMonths: 36, maintenanceIntervalMiles: 40000 };
    if (name.includes("tire")) return { maintenanceIntervalMonths: 48, maintenanceIntervalMiles: 40000 };
    if (name.includes("filter")) return { maintenanceIntervalMonths: 12, maintenanceIntervalMiles: 15000 };
    if (name.includes("belt")) return { maintenanceIntervalMonths: 60, maintenanceIntervalMiles: 60000 };
    return { maintenanceIntervalMonths: 12, maintenanceIntervalMiles: 10000 };
  }

  function createSeed() {
    const users = [
      { id: "owner-1", name: "Alex Morgan", ownerName: "Alex Morgan", email: "owner@carcare.demo", password: "demo123", phone: "555-0142", address: "18 Maple Street", role: "owner", mfaSecret: "CARCARE-owner-1-246810" },
      { id: "owner-2", name: "Taylor Brooks", ownerName: "Taylor Brooks", email: "owner2@carcare.demo", password: "demo123", phone: "555-0198", address: "420 Lakeview Drive", role: "owner", mfaSecret: "CARCARE-owner-2-246810" },
      { id: "center-manager-1", name: "Sam Rivera", email: "manager@carcare.demo", password: "demo123", role: "manager", serviceCenterId: "center-1", serviceCenterName: "Greenline Auto Care", serviceCenterAddress: "1840 Cedar Avenue", demoLocation: "Cedar Grove sample point", demoDistanceMiles: 2.4, mfaSecret: "CARCARE-center-manager-1-246810" },
      { id: "center-tech-1", name: "Casey Nguyen", email: "technician@carcare.demo", password: "demo123", role: "technician", serviceCenterId: "center-1", serviceCenterName: "Greenline Auto Care", serviceCenterAddress: "1840 Cedar Avenue", demoLocation: "Cedar Grove sample point", demoDistanceMiles: 2.4, mfaSecret: "CARCARE-center-tech-1-246810" },
      { id: "center-manager-2", name: "Morgan Patel", email: "center2@carcare.demo", password: "demo123", role: "manager", serviceCenterId: "center-2", serviceCenterName: "Northside Motor Works", serviceCenterAddress: "72 North Market Street", demoLocation: "Cedar Grove sample point", demoDistanceMiles: 5.8, mfaSecret: "CARCARE-center-manager-2-246810" },
      { id: "admin-1", name: "Jordan Lee", email: "admin@carcare.demo", password: "demo123", role: "admin", mfaSecret: "CARCARE-admin-1-246810", disabled: false }
    ];

    const vehicles = [
      { id: "vehicle-1", ownerId: "owner-1", vin: VIN_LOOKUP_RECORDS[0].vin, vehicleNumber: "CC-4821", registrationNumber: "CC-4821", vehicleMake: "Honda", carModel: "Civic", year: 2022, currentMileage: 68420, mileageUpdatedAt: dateOffset(-1), approvalStatus: "approved", verificationStatus: "verified", verifiedAt: dateOffset(-68), assignedCenterId: "center-1" },
      { id: "vehicle-2", ownerId: "owner-2", vin: VIN_LOOKUP_RECORDS[1].vin, vehicleNumber: "CC-7316", registrationNumber: "CC-7316", vehicleMake: "Toyota", carModel: "Corolla", year: 2021, currentMileage: 41250, mileageUpdatedAt: dateOffset(-1), approvalStatus: "approved", verificationStatus: "verified", verifiedAt: dateOffset(-32), assignedCenterId: "center-2" },
      { id: "vehicle-review-sample", ownerId: "owner-2", vin: "1FCARE00000000003", vehicleNumber: "CC-9003", registrationNumber: "CC-9003", vehicleMake: "Lucid", carModel: "Air", year: 2025, approvalStatus: "pending", verificationStatus: "pending" }
    ];

    const partData = [
      ["vehicle-1", "Brakes", -480, 65],
      ["vehicle-1", "Engine oil", -75, 15],
      ["vehicle-1", "Battery", -480, 250],
      ["vehicle-1", "Tires", -740, -20],
      ["vehicle-1", "Air filter", -170, 7],
      ["vehicle-1", "Timing belt", -680, 420],
      ["vehicle-2", "Brakes", -850, -10],
      ["vehicle-2", "Engine oil", -270, 90],
      ["vehicle-2", "Battery", -520, 12],
      ["vehicle-2", "Tires", -560, 210],
      ["vehicle-2", "Air filter", -400, -35],
      ["vehicle-2", "Timing belt", -510, 900]
    ];
    const parts = partData.map((entry, index) => {
      const vehicle = vehicles.find((item) => item.id === entry[0]);
      const intervals = defaultMaintenanceIntervals(entry[1]);
      const dueSoonOffset = entry[1] === "Engine oil" ? 350 : intervals.maintenanceIntervalMiles;
      const nextDueAtMileage = Number(vehicle.currentMileage) + dueSoonOffset;
      return {
        id: "part-" + (index + 1),
        vehicleId: entry[0],
        partName: entry[1],
        installDate: dateOffset(entry[2]),
        expiryDate: dateOffset(entry[3]),
        ...intervals,
        installedMileage: nextDueAtMileage - intervals.maintenanceIntervalMiles,
        nextDueAtMileage
      };
    });

    const vehicleModels = [
      ["Honda", "Civic", 2022], ["Honda", "Accord", 2023], ["Honda", "CR-V", 2024],
      ["Toyota", "Corolla", 2021], ["Toyota", "Camry", 2024], ["Toyota", "RAV4", 2023],
      ["Ford", "Escape", 2022], ["Ford", "F-150", 2024], ["Ford", "Explorer", 2023],
      ["Hyundai", "Elantra", 2023], ["Hyundai", "Tucson", 2024], ["Hyundai", "Santa Fe", 2022],
      ["Subaru", "Outback", 2023], ["Nissan", "Altima", 2022], ["Mazda", "CX-5", 2024]
    ].map((entry, index) => ({ id: "model-" + (index + 1), make: entry[0], model: entry[1], year: entry[2] }));

    const inventory = [
      { id: "inventory-1", serviceCenterId: "center-1", partName: "Engine oil (5W-30)", sku: "OIL-5W30", compatibleMakes: ["Honda", "Toyota", "Ford", "Hyundai", "Subaru", "Nissan", "Mazda"], quantity: 18, quantityReserved: 0, reorderLevel: 8, unitPrice: 34.99 },
      { id: "inventory-2", serviceCenterId: "center-1", partName: "Brake pad set", sku: "BRK-HON-CV", compatibleMakes: ["Honda", "Toyota"], quantity: 4, quantityReserved: 0, reorderLevel: 5, unitPrice: 89.5 },
      { id: "inventory-3", serviceCenterId: "center-1", partName: "Cabin air filter", sku: "FLT-CAB-01", compatibleMakes: ["Honda", "Toyota", "Ford", "Hyundai", "Subaru", "Nissan", "Mazda"], quantity: 7, quantityReserved: 0, reorderLevel: 4, unitPrice: 21.99 },
      { id: "inventory-4", serviceCenterId: "center-1", partName: "Car battery", sku: "BAT-12V-60", compatibleMakes: ["Honda", "Toyota", "Ford", "Hyundai", "Subaru", "Nissan", "Mazda"], quantity: 3, quantityReserved: 0, reorderLevel: 4, unitPrice: 159.99 },
      { id: "inventory-5", serviceCenterId: "center-2", partName: "Engine oil (5W-30)", sku: "OIL-5W30", compatibleMakes: ["Honda", "Toyota", "Ford", "Hyundai", "Subaru", "Nissan", "Mazda"], quantity: 12, quantityReserved: 0, reorderLevel: 8, unitPrice: 34.99 },
      { id: "inventory-6", serviceCenterId: "center-2", partName: "All-season tire", sku: "TIRE-AS-16", compatibleMakes: ["Honda", "Toyota", "Ford", "Hyundai", "Subaru", "Nissan", "Mazda"], quantity: 8, quantityReserved: 0, reorderLevel: 6, unitPrice: 124.5 },
      { id: "inventory-7", serviceCenterId: "center-2", partName: "Engine air filter", sku: "FLT-ENG-02", compatibleMakes: ["Honda", "Toyota", "Ford", "Hyundai", "Subaru", "Nissan", "Mazda"], quantity: 2, quantityReserved: 0, reorderLevel: 5, unitPrice: 26.5 },
      { id: "inventory-8", serviceCenterId: "center-2", partName: "Timing belt kit", sku: "BLT-TM-04", compatibleMakes: ["Honda", "Toyota", "Ford", "Hyundai", "Subaru", "Nissan", "Mazda"], quantity: 3, quantityReserved: 0, reorderLevel: 2, unitPrice: 215 }
    ];

    const serviceHistory = [
      { id: "service-1", ownerId: "owner-1", vehicleId: "vehicle-1", serviceCenterId: "center-1", serviceCenterName: "Greenline Auto Care", technician: "Casey Nguyen", date: dateOffset(-68), partsChanged: ["Engine oil", "Air filter"], cost: 89.5, serviceCompleted: true },
      { id: "service-2", ownerId: "owner-1", vehicleId: "vehicle-1", serviceCenterId: "center-1", serviceCenterName: "Greenline Auto Care", technician: "Sam Rivera", date: dateOffset(-145), partsChanged: ["Brakes"], cost: 245, serviceCompleted: true },
      { id: "service-3", ownerId: "owner-2", vehicleId: "vehicle-2", serviceCenterId: "center-2", serviceCenterName: "Northside Motor Works", technician: "Morgan Patel", date: dateOffset(-32), partsChanged: ["Engine oil", "Tires"], cost: 389.99, serviceCompleted: true }
    ];

    const notifications = [
      { id: "notification-1", recipientId: "owner-1", type: "service-reminder", message: "Your air filter is due for service soon.", createdAt: dateOffset(0), read: false },
      { id: "notification-2", recipientId: "owner-1", type: "service-reminder", message: "Your tires are past their estimated service date.", createdAt: dateOffset(0), read: false },
      { id: "notification-3", recipientId: "owner-2", type: "service-reminder", message: "Your brakes are past their estimated service date.", createdAt: dateOffset(0), read: false },
      { id: "notification-4", recipientId: "center-manager-1", type: "center-reminder", message: "Alex Morgan's Honda Civic has parts needing attention.", createdAt: dateOffset(0), read: false },
      { id: "notification-5", recipientId: "center-manager-2", type: "center-reminder", message: "Taylor Brooks's Toyota Corolla has parts needing attention.", createdAt: dateOffset(0), read: false }
    ];

    return {
      users,
      vehicles,
      parts,
      serviceRequests: [
        { id: "request-1", ownerId: "owner-1", vehicleId: "vehicle-1", serviceCenterId: "center-1", status: "requested", initiatedBy: "center", createdAt: dateOffset(-2), orderNumber: "CC-2026-1042", requestedParts: ["Engine oil", "Tires", "Air filter"], reason: "Parts are due or past their estimated expiry date." }
      ],
      serviceHistory,
      notifications,
      inventory,
      inventoryActivity: [],
      shipments: [
        { id: "shipment-1", serviceCenterId: "center-1", inventoryId: "inventory-2", item: "Brake pad set", quantity: 6, supplier: "Demo Parts Supply", status: "In Transit", expectedDate: dateOffset(3) },
        { id: "shipment-2", serviceCenterId: "center-2", inventoryId: "inventory-7", item: "Engine air filter", quantity: 10, supplier: "Northside Auto Parts", status: "Scheduled", expectedDate: dateOffset(8) }
      ],
      vehicleModels,
      payments: [
        { id: "payment-1", providerId: "demo-psp", transactionId: "TXN-DEMO-1001", serviceHistoryId: "service-1", amount: 89.5, paymentSuccessful: true, method: "UPI", date: dateOffset(-68) },
        { id: "payment-2", providerId: "demo-psp", transactionId: "TXN-DEMO-1002", serviceHistoryId: "service-3", amount: 389.99, paymentSuccessful: true, method: "Card", date: dateOffset(-32) }
      ],
      reports: [],
      messages: [],
      odometerReadings: vehicles.filter((vehicle) => Number.isSafeInteger(vehicle.currentMileage)).map((vehicle) => ({
        id: "odometer-seed-" + vehicle.id,
        vehicleId: vehicle.id,
        mileage: vehicle.currentMileage,
        recordedBy: vehicle.ownerId,
        recordedAt: vehicle.mileageUpdatedAt,
        source: "seed"
      }))
    };
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isValidStore(data) {
    return data && COLLECTIONS.every((collection) =>
      OPTIONAL_COLLECTIONS.includes(collection) || Array.isArray(data[collection])
    ) && Array.isArray(data.users) && Array.isArray(data.inventory) && Array.isArray(data.shipments);
  }

  function migrateVehicles(data) {
    const original = JSON.stringify(data.vehicles);
    data.vehicles = data.vehicles.map((vehicle, index) => {
      const migrated = Object.assign({}, vehicle);
      const seededVehicle = migrated.id === "vehicle-1" || migrated.id === "vehicle-2";
      const sample = seededVehicle
        ? VIN_LOOKUP_RECORDS.find((record) =>
          record.vehicleMake === migrated.vehicleMake && record.carModel === migrated.carModel && record.year === Number(migrated.year)
        )
        : null;
      if (!migrated.vin) {
        migrated.vin = sample ? sample.vin : "CCARE" + String(index + 1).padStart(12, "0");
      }
      if (!migrated.registrationNumber) {
        migrated.registrationNumber = migrated.vehicleNumber || "LEGACY-" + String(index + 1).padStart(6, "0");
      }
      if (!migrated.vehicleNumber) migrated.vehicleNumber = migrated.registrationNumber;
      if (!Number.isSafeInteger(migrated.currentMileage) || migrated.currentMileage < 0) {
        migrated.currentMileage = seededVehicle ? (migrated.id === "vehicle-1" ? 68420 : 41250) : null;
      }
      if (!migrated.mileageUpdatedAt && Number.isSafeInteger(migrated.currentMileage)) {
        migrated.mileageUpdatedAt = dateOffset(-1);
      }
      if (seededVehicle && sample) {
        migrated.approvalStatus = "approved";
        migrated.verificationStatus = "verified";
        migrated.verifiedAt = migrated.verifiedAt || dateOffset(-1);
      } else if (migrated.approvalStatus === "rejected" || migrated.verificationStatus === "rejected") {
        migrated.approvalStatus = "rejected";
        migrated.verificationStatus = "rejected";
      } else if (migrated.approvalStatus === "approved" && migrated.verificationStatus === "verified") {
        migrated.verifiedAt = migrated.verifiedAt || migrated.reviewedAt || dateOffset(-1);
      } else {
        migrated.approvalStatus = "pending";
        migrated.verificationStatus = "pending";
        delete migrated.verifiedAt;
      }
      return migrated;
    });
    if (!data.vehicles.some((vehicle) => vehicle.id === "vehicle-review-sample")) {
      data.vehicles.push({
        id: "vehicle-review-sample",
        ownerId: "owner-2",
        vin: "1FCARE00000000003",
        vehicleNumber: "CC-9003",
        registrationNumber: "CC-9003",
        vehicleMake: "Lucid",
        carModel: "Air",
        year: 2025,
        approvalStatus: "pending",
        verificationStatus: "pending"
      });
    }
    return original !== JSON.stringify(data.vehicles);
  }

  function writeStore(data) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      console.error("Unable to save Car Care demo data.", error);
      throw new Error("Your browser could not save this change. Check local storage availability.");
    }
  }

  function loadStore() {
    let stored;
    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      console.error("Unable to access Car Care demo data.", error);
      throw new Error("Car Care needs browser local storage enabled to run this prototype.");
    }
    if (stored) {
      try {
        const data = JSON.parse(stored);
        if (isValidStore(data)) {
          let changed = false;
          if (migrateVehicles(data)) changed = true;
          OPTIONAL_COLLECTIONS.forEach((collection) => {
            if (!Array.isArray(data[collection])) {
              data[collection] = [];
              changed = true;
            }
          });
          data.parts = data.parts.map((part) => {
            const migratedPart = Object.assign({}, part);
            const defaults = defaultMaintenanceIntervals(part.partName);
            if (!Number.isSafeInteger(migratedPart.maintenanceIntervalMonths) || migratedPart.maintenanceIntervalMonths < 0) {
              migratedPart.maintenanceIntervalMonths = defaults.maintenanceIntervalMonths;
              changed = true;
            }
            if (!Number.isSafeInteger(migratedPart.maintenanceIntervalMiles) || migratedPart.maintenanceIntervalMiles < 0) {
              migratedPart.maintenanceIntervalMiles = defaults.maintenanceIntervalMiles;
              changed = true;
            }
            if (migratedPart.installedMileage === undefined ||
                (migratedPart.installedMileage !== null && !Number.isSafeInteger(migratedPart.installedMileage))) {
              migratedPart.installedMileage = null;
              changed = true;
            }
            if (migratedPart.nextDueAtMileage === undefined ||
                (migratedPart.nextDueAtMileage !== null && !Number.isSafeInteger(migratedPart.nextDueAtMileage))) {
              migratedPart.nextDueAtMileage = null;
              changed = true;
            }
            return migratedPart;
          });
          data.inventory = data.inventory.map((item) => {
            let migratedItem = item;
            if (!Array.isArray(migratedItem.compatibleMakes) || !migratedItem.compatibleMakes.length || !Number.isFinite(Number(migratedItem.quantityReserved))) {
              migratedItem = Object.assign({}, migratedItem, {
                compatibleMakes: Array.isArray(migratedItem.compatibleMakes) && migratedItem.compatibleMakes.length
                  ? migratedItem.compatibleMakes
                  : Array.from(new Set(data.vehicleModels.map((model) => model.make))),
                quantityReserved: Number.isFinite(Number(migratedItem.quantityReserved)) ? Number(migratedItem.quantityReserved) : 0
              });
              changed = true;
            }
            return migratedItem;
          });
          data.shipments = data.shipments.map((shipment) => {
            const migratedShipment = Object.assign({}, shipment);
            if (migratedShipment.status === "In transit") {
              migratedShipment.status = "In Transit";
              changed = true;
            }
            if (!migratedShipment.supplier) {
              migratedShipment.supplier = "Supplier not recorded";
              changed = true;
            }
            if (!migratedShipment.inventoryId) {
              const inventoryItem = data.inventory.find((item) => item.serviceCenterId === migratedShipment.serviceCenterId && item.partName === migratedShipment.item);
              if (inventoryItem) {
                migratedShipment.inventoryId = inventoryItem.id;
                changed = true;
              }
            }
            return migratedShipment;
          });
          data.users = data.users.map((user) => {
            const migratedUser = Object.assign({}, user);
            if (Object.prototype.hasOwnProperty.call(migratedUser, "ssn")) {
              delete migratedUser.ssn;
              changed = true;
            }
            if (migratedUser.id === "owner-1" && (!migratedUser.phone || !migratedUser.address)) {
              migratedUser.phone = migratedUser.phone || "555-0142";
              migratedUser.address = migratedUser.address || "18 Maple Street";
              changed = true;
            }
            if (migratedUser.id === "owner-2" && (!migratedUser.phone || !migratedUser.address)) {
              migratedUser.phone = migratedUser.phone || "555-0198";
              migratedUser.address = migratedUser.address || "420 Lakeview Drive";
              changed = true;
            }
            if (typeof migratedUser.disabled !== "boolean") {
              migratedUser.disabled = false;
              changed = true;
            }
            if (["owner", "center", "manager", "technician", "admin"].includes(migratedUser.role) && !migratedUser.mfaSecret) {
              migratedUser.mfaSecret = "CARCARE-" + migratedUser.id + "-246810";
              changed = true;
            }
            if (["center", "manager", "technician"].includes(migratedUser.role) && migratedUser.serviceCenterId) {
              const distance = migratedUser.serviceCenterId === "center-1" ? 2.4 :
                migratedUser.serviceCenterId === "center-2" ? 5.8 : 4.2;
              if (!migratedUser.demoLocation) {
                migratedUser.demoLocation = "Cedar Grove sample point";
                changed = true;
              }
              if (!Number.isFinite(Number(migratedUser.demoDistanceMiles))) {
                migratedUser.demoDistanceMiles = distance;
                changed = true;
              }
            }
            if (Object.prototype.hasOwnProperty.call(migratedUser, "mfaCode")) {
              delete migratedUser.mfaCode;
              changed = true;
            }
            return migratedUser;
          });
          data.serviceRequests = data.serviceRequests.map((request) => {
            if (request.status === "inspection-pending" && !request.initiatedBy) {
              changed = true;
              return Object.assign({}, request, {
                status: "requested",
                initiatedBy: "center",
                requestedParts: request.requestedParts || [],
                reason: request.reason || "The service center requested a vehicle inspection."
              });
            }
            return request;
          });
          if (changed) writeStore(data);
          return data;
        }
      } catch (error) {
        console.warn("Stored Car Care data is invalid; restoring demo data.", error);
      }
    }
    const initialData = createSeed();
    writeStore(initialData);
    return initialData;
  }

  let state = loadStore();

  function refreshStateFromStorage() {
    let stored;
    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      console.error("Unable to refresh Car Care demo data.", error);
      throw new Error("Car Care needs browser local storage enabled to refresh this page.");
    }
    if (!stored) return;
    let latest;
    try {
      latest = JSON.parse(stored);
    } catch (error) {
      console.error("Stored Car Care demo data is invalid.", error);
      throw new Error("Stored Car Care data could not be refreshed. Reset the demo data and try again.");
    }
    if (!isValidStore(latest)) {
      throw new Error("Stored Car Care data is incomplete. Reset the demo data and try again.");
    }
    OPTIONAL_COLLECTIONS.forEach((collection) => {
      if (!Array.isArray(latest[collection])) latest[collection] = [];
    });
    state = latest;
  }

  function dispatchDataChange(collections) {
    window.dispatchEvent(new CustomEvent("carcare:datachange", { detail: { collections } }));
  }

  function save(collection, value) {
    if (!COLLECTIONS.includes(collection)) {
      throw new Error("Unknown Car Care data collection: " + collection);
    }
    if (!Array.isArray(value)) {
      throw new TypeError("Car Care collection values must be arrays.");
    }
    refreshStateFromStorage();
    const nextState = Object.assign({}, state, { [collection]: clone(value) });
    writeStore(nextState);
    state = nextState;
    dispatchDataChange([collection]);
  }

  function saveMany(collectionValues) {
    if (!collectionValues || typeof collectionValues !== "object" || Array.isArray(collectionValues)) {
      throw new TypeError("Car Care multi-collection updates must be an object.");
    }
    refreshStateFromStorage();
    const updates = {};
    Object.keys(collectionValues).forEach((collection) => {
      if (!COLLECTIONS.includes(collection)) throw new Error("Unknown Car Care data collection: " + collection);
      if (!Array.isArray(collectionValues[collection])) throw new TypeError("Car Care collection values must be arrays.");
      updates[collection] = clone(collectionValues[collection]);
    });
    const nextState = Object.assign({}, state, updates);
    writeStore(nextState);
    state = nextState;
    dispatchDataChange(Object.keys(updates));
  }

  function resetDemoData() {
    const initialData = createSeed();
    writeStore(initialData);
    state = initialData;
    dispatchDataChange(COLLECTIONS);
    return getAll();
  }

  function getAll() {
    return clone(state);
  }

  function addVehicle(vehicle) {
    refreshStateFromStorage();
    const registrationNumber = normalizeRegistrationNumber(vehicle.registrationNumber || vehicle.vehicleNumber);
    const error = vehicleIdentifierError(vehicle.vin, registrationNumber);
    if (error) throw new Error(error);
    const mileageValue = String(vehicle.currentMileage == null ? "" : vehicle.currentMileage).trim();
    const mileage = Number(mileageValue);
    if (!mileageValue || !Number.isSafeInteger(mileage) || mileage < 0 || mileage > 9999999) {
      throw new Error("Enter a whole odometer reading from 0 to 9,999,999.");
    }
    const record = Object.assign({}, vehicle, {
      vin: normalizeVin(vehicle.vin),
      registrationNumber,
      vehicleNumber: registrationNumber,
      currentMileage: mileage,
      mileageUpdatedAt: new Date().toISOString(),
      approvalStatus: "pending",
      verificationStatus: "pending"
    });
    const reading = {
      id: "odometer-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      vehicleId: record.id,
      mileage,
      recordedBy: record.ownerId,
      recordedAt: record.mileageUpdatedAt,
      source: "vehicle-registration"
    };
    saveMany({ vehicles: state.vehicles.concat(record), odometerReadings: state.odometerReadings.concat(reading) });
    return clone(record);
  }

  function updateVehicleMileage(vehicleId, mileageValue, actorId) {
    refreshStateFromStorage();
    const normalizedMileage = String(mileageValue == null ? "" : mileageValue).trim();
    const mileage = Number(normalizedMileage);
    if (!normalizedMileage || !Number.isSafeInteger(mileage) || mileage < 0 || mileage > 9999999) {
      throw new Error("Enter a whole odometer reading from 0 to 9,999,999.");
    }
    const vehicle = state.vehicles.find((item) => item.id === vehicleId);
    if (!vehicle) throw new Error("The vehicle could not be found.");
    const actor = state.users.find((item) => item.id === actorId);
    const ownerAllowed = actor && actor.role === "owner" && actor.id === vehicle.ownerId;
    const centerAllowed = actor && ["center", "manager", "technician"].includes(actor.role) &&
      actor.serviceCenterId && (
        vehicle.assignedCenterId === actor.serviceCenterId ||
        state.serviceRequests.some((request) => request.vehicleId === vehicle.id && request.serviceCenterId === actor.serviceCenterId)
      );
    if (!ownerAllowed && !centerAllowed) throw new Error("You are not authorized to update this vehicle’s mileage.");
    if (Number.isSafeInteger(vehicle.currentMileage) && mileage < vehicle.currentMileage) {
      throw new Error("Odometer mileage cannot be lower than the current recorded reading.");
    }
    const recordedAt = new Date().toISOString();
    const updatedVehicle = Object.assign({}, vehicle, { currentMileage: mileage, mileageUpdatedAt: recordedAt });
    const reading = {
      id: "odometer-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      vehicleId,
      mileage,
      recordedBy: actorId,
      recordedAt,
      source: centerAllowed ? "service-center" : "owner"
    };
    saveMany({
      vehicles: state.vehicles.map((item) => item.id === vehicleId ? updatedVehicle : item),
      odometerReadings: state.odometerReadings.concat(reading)
    });
    return clone(updatedVehicle);
  }

  function maintenanceStatus(part, vehicle, nowValue) {
    const now = nowValue instanceof Date ? new Date(nowValue.getTime()) : new Date();
    now.setHours(0, 0, 0, 0);
    const date = part.expiryDate ? new Date(part.expiryDate + "T00:00:00") : null;
    const daysRemaining = date && !Number.isNaN(date.getTime()) ? Math.ceil((date.getTime() - now.getTime()) / 86400000) : null;
    const nextDueAtMileage = Number.isSafeInteger(part.nextDueAtMileage) ? part.nextDueAtMileage : null;
    const milesRemaining = nextDueAtMileage !== null && vehicle && Number.isSafeInteger(vehicle.currentMileage)
      ? nextDueAtMileage - vehicle.currentMileage
      : null;
    const overdue = (daysRemaining !== null && daysRemaining < 0) || (milesRemaining !== null && milesRemaining <= 0);
    const upcoming = !overdue && ((daysRemaining !== null && daysRemaining <= 30) || (milesRemaining !== null && milesRemaining <= 500));
    return {
      status: overdue ? "Overdue" : upcoming ? "Due soon" : "OK",
      className: overdue ? "expired" : upcoming ? "due" : "ok",
      overdue,
      daysRemaining,
      milesRemaining,
      nextDueAtMileage,
      needsAttention: overdue || upcoming
    };
  }

  window.CarCareData = {
    collections: COLLECTIONS.slice(),
    get(collection) {
      if (!COLLECTIONS.includes(collection)) {
        throw new Error("Unknown Car Care data collection: " + collection);
      }
      refreshStateFromStorage();
      return clone(state[collection]);
    },
    save,
    saveMany,
    getAll,
    resetDemoData,
    updateVehicleMileage,
    maintenanceStatus,
    defaultMaintenanceIntervals,
    isValidVin(value) {
      return VIN_PATTERN.test(normalizeVin(value));
    },
    lookupVin(value) {
      const vin = normalizeVin(value);
      const record = VIN_LOOKUP_RECORDS.find((item) => item.vin === vin);
      return record ? clone(record) : null;
    },
    validateVehicleIdentifiers: vehicleIdentifierError,
    addVehicle,
    findUser(email) {
      return state.users.find((user) => user.email.toLowerCase() === email.toLowerCase());
    },
    getOwnerProfile(ownerId) {
      const user = state.users.find((account) => account.id === ownerId && account.role === "owner");
      return user ? clone(user) : null;
    },
    getServiceCenterName(serviceCenterId) {
      const user = state.users.find((account) => account.serviceCenterId === serviceCenterId);
      return user ? user.serviceCenterName || user.name : null;
    },
    addUser(user) {
      if (state.users.some((existingUser) => existingUser.email.toLowerCase() === user.email.toLowerCase())) {
        throw new Error("An account with this email already exists.");
      }
      const record = clone(user);
      if (["owner", "center", "manager", "technician", "admin"].includes(record.role) && !record.mfaSecret) {
        record.mfaSecret = "CARCARE-" + record.id + "-" + Math.random().toString(36).slice(2, 10);
      }
      save("users", state.users.concat(record));
    }
  };
}());
