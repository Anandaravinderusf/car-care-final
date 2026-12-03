# Car Care — Group 14 Requirement Coverage

This traceability document uses the original stakeholder requirement IDs supplied for the Group 14 final application. "Implemented" means demonstrated in the static prototype; it does not imply a production service or security guarantee.

## Functional requirements

| ID | Stakeholder requirement | Coverage |
|---|---|---|
| FR-01 | Customer-mechanic communication. | **Implemented in prototype:** request-scoped messages, timestamps, conversation history, and unread indicators for the customer and assigned service center. |
| FR-02 | Car part expiration tracking. | **Implemented in prototype:** installation dates, estimated due dates, mileage intervals, status calculations, and in-app reminders. Intervals are demo estimates, not manufacturer guidance. |
| FR-03 | Customer appointment scheduling. | **Implemented in prototype:** verified-vehicle scheduling, center/date/time selection, future-date and 8 AM–5 PM checks, and exact center/date/time conflict rejection. Operating calendars and appointment duration are not modeled. |
| FR-04 | Online payments. | **Simulated:** itemized invoice and bank/UPI/card form, failed-payment path, successful retry, receipt, and payment status. No payment is sent or charged. |
| FR-05 | Vehicle information before the first appointment. | **Implemented in prototype:** customers register a vehicle first; scheduling is blocked until an administrator approves it. |
| FR-06 | Parts and labor calculation and invoice generation. | **Implemented in prototype:** center estimate lines calculate parts plus labor; customers select/approve parts; completion creates service history and the invoice uses the selected estimate total. |
| FR-07 | Nearest service center locations. | **Simulated:** customer scheduling shows selectable centers and sample distances from the fictional Cedar Grove demo point. No geolocation or mapping service is used. |

## Nonfunctional requirements

| ID | Stakeholder requirement | Coverage |
|---|---|---|
| NFR-01 | Immediate data updates after appointments. | **Implemented within this browser:** appointment and related notification records save together to localStorage and refresh the portal. This is not cross-device synchronization. |
| NFR-02 | Separate manager, customer, and mechanic interfaces. | **Implemented in prototype:** distinct owner, center employee, manager, and admin portals; managers additionally see reports and reorder controls. |
| NFR-03 | Website and mobile accessibility. | **Partially implemented:** responsive web layouts and keyboard-operable controls are provided. This is not a native mobile application or a formal accessibility certification. |
| NFR-04 | Weekly system maintenance and updates. | **Deferred:** a static GitHub Pages project does not provide an operations team or weekly maintenance process. |
| NFR-05 | Continuous system availability. | **Not guaranteed:** GitHub Pages may host the static site, but this project cannot promise uptime or continuous service. |

## Data requirements

| ID | Stakeholder requirement | Coverage |
|---|---|---|
| DR-01 | Part expiration records. | **Implemented in prototype:** installation date, date due, mileage interval, next due mileage, and current status are stored per part. |
| DR-02 | VIN and registration information. | **Implemented in prototype:** both identifiers are validated and checked for duplicates; VIN lookup uses fictional local samples. |
| DR-03 | Customer profile information. | **Implemented with data minimization:** fictional name, demo email, contact number, and pickup address support the workflow. SSNs, driver's-license numbers, and insurance numbers are not collected. Use invented values only. |
| DR-04 | Historical service records. | **Implemented in prototype:** service completion appends dated history with center, technician, parts, mileage, cost, and payment status; prior entries are preserved. |

## Security requirements

| ID | Stakeholder requirement | Coverage |
|---|---|---|
| SR-01 | Additional manager permissions. | **Implemented in prototype:** manager-only reports, reorder-level edits, and shipment approval/status controls; technicians can view inventory and submit shipment requests. |
| SR-02 | Employee MFA. | **Simulated:** service-center managers and technicians complete a browser-generated six-digit step after password login. |
| SR-03 | Customer access limited to their own information. | **Implemented in normal UI, not secure authorization:** owner views filter vehicles, requests, messages, and history by signed-in demo user. All data and checks remain accessible/editable through the browser profile and developer tools. |
| SR-04 | Customer MFA for sensitive profile information. | **Simulated:** customer login requires the same browser-generated MFA before entering the owner portal, including its profile view. |

All roles use the same demo MFA screen for easier presentation. Codes are visible in the browser after the demo password is entered, refresh every 30 seconds, and do not involve an external authenticator. Passwords and data are browser-local prototype values; do not use real credentials. This is not production security.

## Integration requirements

| ID | Stakeholder requirement | Coverage |
|---|---|---|
| IR-01 | Warehouse and vendor communication. | **Simulated/deferred:** inventory and shipment requests, supplier names, approvals, and receipt are local records. No warehouse or vendor is contacted. |
| IR-02 | VIN information lookup. | **Simulated:** a small fictional sample catalog supports lookup and manual entry. No API or external service is contacted. |
| IR-03 | SMS and email notifications. | **Simulated/deferred:** in-app notifications work; SMS and email are labeled simulated and are never delivered. |

## Business rules

| ID | Stakeholder requirement | Coverage |
|---|---|---|
| BR-01 | A verified vehicle is required before scheduling. | **Implemented in prototype:** vehicle submissions stay pending until admin approval; owner and center scheduling paths reject pending/rejected vehicles. |
| BR-02 | Record service dates and replacement dates or mileage intervals. | **Implemented in prototype:** install dates, date intervals, odometer intervals, service dates, and completed replacement records are stored. |
| BR-03 | Calculate upcoming maintenance requirements. | **Implemented in prototype:** due status is computed using date and/or mileage thresholds. |
| BR-04 | Notify customers of required maintenance, with optional reminder muting. | **Implemented in prototype:** in-app upcoming/overdue reminders and a persistent owner mute preference. Other event notices are also in-app. |
| BR-05 | Preserve previous maintenance records. | **Implemented in prototype:** service completion appends history and updates the current part record without erasing prior service entries. |
| BR-06 | Parts should expire before replacement. | **Unresolved stakeholder rule:** this wording conflicts with the original case workflow, which allows early repair/replacement of damaged parts. The prototype preserves damaged-part repairs and does not enforce an expiration-only policy. No stakeholder approval is assumed. |

## Case workflow and design notes

The prototype connects registration/login, vehicle verification, parts and mileage records, reminders, center/customer communication, service requests, owner acceptance/rejection, pickup, inspection, estimates, part selection, service completion, invoice, simulated payment, and customer feedback to admin review. Inventory, shipment requests, and reorder thresholds remain available.

- Data is stored in `localStorage` under `carcare.prototype.data.v2`; a reset control restores fictional seed records. There is no backend, permanent retention, multi-device synchronization, or transactional database.
- Location and distance samples are fictional, relative to a demo reference point, and do not request geolocation.
- All payment, MFA, VIN, SMS/email, and vendor integrations are simulations; customer-facing registration examples must use invented information.
- Responsive web layout is provided, but there is no native mobile app. Weekly operational maintenance and guaranteed availability remain deferred.
- Role checks and owner-specific filters protect ordinary navigation only. They are client-side demonstrations, not production access controls.
- For demo accounts, password `demo123` is fictional. Enter it at Login, then copy that account's current six-digit code from its simulated device panel.

See [README.md](./README.md) for running/deployment details and [DEMO_SCRIPT.md](./DEMO_SCRIPT.md) for a manual workflow.
