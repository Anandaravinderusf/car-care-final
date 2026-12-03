# Car Care — Group 14 Final Demo

## Before presenting

1. Open the GitHub Pages site or start a static server from the project folder. Use one browser profile for the walkthrough because demo records are shared through this browser's localStorage.
2. Select **Reset demo data** and confirm. Explain that this restores fictional local records only.
3. Keep the landing-page educational notice visible: MFA, access controls, VIN lookup, payments, email/SMS, vendors, and service-center distances are simulations. Do not enter real information.
4. Every account uses password `demo123`. After password login, the account's own current six-digit code appears in **Simulated Device**. Enter it before it refreshes (every 30 seconds). This applies to owner, technician, manager, and admin accounts.

## Demo accounts

| Role | Email | Demo password |
|---|---|---|
| Customer | `owner@carcare.demo` | `demo123` |
| Customer | `owner2@carcare.demo` | `demo123` |
| Manager | `manager@carcare.demo` | `demo123` |
| Technician | `technician@carcare.demo` | `demo123` |
| Manager | `center2@carcare.demo` | `demo123` |
| Administrator | `admin@carcare.demo` | `demo123` |

Use only fictional names/contact values and unique demo-only passwords for new accounts. Never use real credentials, phone numbers, addresses, identity values, or payment information.

## Walkthrough

### 1. Owner registration and verified vehicles

1. Open **Register**. Create a customer with a fictional `.test` email, demo-only password, fictional contact number/address, and no government ID data.
2. Add initial vehicle VIN `1MCARE00000000004`, registration `CC-DEMO-7001`, mileage `12345`. The local fictional VIN sample identifies a 2022 Ford Escape. It remains pending; registration finishes by returning to Login.
3. Log in with the new account and its visible simulated MFA code. Try registering VIN `1CCARE00000000001` to see duplicate-VIN rejection, then use a different valid VIN with registration `CC-4821` to see duplicate-registration rejection.
4. Try scheduling the new pending vehicle; confirm the explanation. As Admin, approve it in **Pending vehicles**, then sign the owner in again and confirm it is selectable.

### 2. Customer MFA, privacy, and appointment locations

1. Log in as `owner@carcare.demo` / `demo123`; enter its displayed code. Try an invalid password/code first to show the error states.
2. Open **My Profile** after MFA. Note that only fictional contact information is present; SSN, driver's-license, and insurance values are not requested or stored.
3. In **Service Requests**, inspect fictional center locations/distances from the Cedar Grove demo point. No geolocation permission is requested.
4. For a scheduling test, choose a verified vehicle and a center. Try a past date, a time outside 8:00 AM–5:00 PM, and the same active center/date/time as another request. Then submit a valid future slot.
5. Accept the seeded center request and choose a future pickup slot, or decline it to demonstrate that branch. Reset the demo between the alternative outcomes if needed.

### 3. Employee MFA, inventory, and manager reporting

1. Log in as `manager@carcare.demo` / `demo123` and enter the manager's displayed code. Open **Dashboard**, **Vehicle Information**, and **Service Requests**.
2. Open **Management Reports**. Show live appointment/order, completion, payment, unpaid-invoice, and low-stock summaries derived from this center's local records.
3. Open **Inventory** and edit a reorder threshold. Open **Part Shipments** to request/schedule/approve a fictional shipment and mark it received.
4. Log in as `technician@carcare.demo` / `demo123` and enter that account's code. Confirm the technician can work requests and view inventory but cannot open manager reports or edit reorder levels/approve shipments.

### 4. Messaging, inspection, estimate, approval, and completion

1. Open **Messages** from owner and center portals. Send a fictional request-scoped message in both directions; show timestamps, history, and unread state. The normal interface should deny another owner's conversation.
2. From the manager portal, open a request and advance it through **Mark Car Picked Up** and **Create Cost Estimate**. Add at least two damaged parts and part/labor costs. Verify the running total equals the sum of the lines.
3. As the customer, select the parts to service, review the total, and confirm. Return as manager and reserve stock, start service, and complete it with valid installation/date/mileage intervals.
4. Confirm the new service history and due values appear while older history remains unchanged.

### 5. Invoice, payment retry, and feedback

1. Return to the owner request and review its itemized invoice. Check that the total matches only the selected estimate parts plus labor.
2. Select UPI and use fictional test value `demo.owner@bank`. Check **Simulate a failed payment**. The UI should state no payment was recorded and the invoice remains due.
3. Uncheck failure simulation and submit again. Confirm the simulated receipt, paid request/history status, and payment notification. Submit again or use a stale form to demonstrate duplicate-payment rejection.
4. Submit a 1–5 star complaint or positive-feedback report. Log in as Admin to review it and add a note/status.

### 6. Administrator and access boundaries

1. Log in as `admin@carcare.demo` / `demo123`; enter the displayed admin code.
2. Approve the pending Lucid Air or a newly registered vehicle. Review **Reports & Feedback**, user management, account MFA reset, and the vehicle model catalog.
3. Confirm an owner cannot open `center.html` or `admin.html`; these portal boundaries are client-side demonstrations only.

## Close

Reset demo data after the presentation if the instructor should start from the original fictional seed. All account records, requests, messages, inventory, reports, and notifications are browser-local; clearing browser storage removes them.

The BR-06 note that parts should expire before replacement conflicts with the original damaged-part repair workflow. The prototype preserves early damaged-part repairs. Confirm the intended policy and canonical requirement ID with the stakeholder rather than assuming expiration-only replacement.

See [README.md](./README.md) for running and GitHub Pages instructions and [REQUIREMENTS.md](./REQUIREMENTS.md) for requirement coverage and deferred items.
