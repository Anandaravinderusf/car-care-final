# Car Care — Group 14

Car Care is Group 14's Systems Analysis and Design final-project prototype: an independent, multi-brand maintenance and service workflow connecting vehicle owners, service-center employees, managers, and an administrator.

**Prototype lineage:** This final application preserves the recognizable branding and portal structure of Group 3's original prototype: [car-care.group3.io](https://github.com/Kaylee-Cruz/car-care.group3.io).

## What it demonstrates

- Owner and service-center registration, individual demo accounts, login, and simulated MFA.
- Fictional local VIN lookup, vehicle registration with VIN and registration-number uniqueness checks, and administrator approval before scheduling.
- Odometer records, date- and mileage-based maintenance status, reminders, service history, and optional reminder muting.
- Owner/service-center messages associated with service requests, plus appointment, estimate, approval, repair, and payment notifications.
- Pickup scheduling with service-center selection, simulated distance estimates, date/time checks, and same-center slot conflict rejection.
- Center inspection and damaged-part estimates, owner part selection/approval, parts/labor totals, inventory reservations, service completion, invoice records, and simulated payments.
- Service-center inventory, shipment requests and approvals, manager-only reorder controls and live reports, and administrator reporting/feedback review.
- Responsive web layouts for desktop and mobile browsers.

## Architecture

This is a static website built with plain HTML, CSS, and vanilla JavaScript. It has no build step, backend, database server, package dependencies, external API keys, or network integrations. `data.js` seeds and migrates the browser data store (`carcare.prototype.data.v2`); page modules implement the owner, service-center, administrator, and authentication views. Relative asset paths keep the site compatible with GitHub Pages.

All records are stored in the browser's `localStorage`. Accounts and role checks are simulated client-side: anyone with access to the browser profile or developer tools can inspect or change stored data. This is not a secure identity or authorization system. The application is intended for demonstration with fictional values only.

## Run locally

1. Open this folder in VS Code and use a static-file server such as the Live Server extension; or run `python -m http.server 8000` from this folder.
2. Visit `http://localhost:8000/` (or the URL shown by the selected static server).
3. Use **Reset demo data** in the footer to restore the fictional seeded records.

No dependency installation is needed.

## Fictional demo accounts

All seeded passwords are `demo123`. After a correct password, every role—including customers, technicians, managers, and administrators—must enter the current six-digit code shown in that account's **Simulated Device** panel. The code refreshes every 30 seconds. This is a browser-generated MFA demonstration, not a real authenticator or second factor. An administrator can reset another account's simulated device in **Simulated MFA & recovery**.

| Role | Demo email | Demo password |
|---|---|---|
| Customer | `owner@carcare.demo` | `demo123` |
| Customer | `owner2@carcare.demo` | `demo123` |
| Manager | `manager@carcare.demo` | `demo123` |
| Technician | `technician@carcare.demo` | `demo123` |
| Manager | `center2@carcare.demo` | `demo123` |
| Administrator | `admin@carcare.demo` | `demo123` |

Use only these fictional accounts or invented `.test` emails and demo-only passwords. Never enter real credentials or reuse a real password. New owner and service-center accounts must return to Login and complete simulated MFA before entering their portal.

## Simulated integrations and sample data

- **VIN lookup:** matches a small fictional in-app sample catalog only.
- **MFA and access control:** generated and checked in client-side JavaScript; not production authentication.
- **Payments:** bank, UPI, card, failure, invoice, and receipt flows are simulations. No payment details are sent to a provider and no real money is charged.
- **Email/SMS:** notifications are in-app; delivery is labeled simulated and is not sent.
- **Vendor/warehouse communication:** shipment and supplier status are local demo records. No vendor or warehouse system is connected.
- **Nearby service centers:** sample addresses and distances are fictional estimates from a named demo reference point. No geolocation permission or mapping service is used.
- **Contact/pickup information:** use fictional names, emails, phone numbers, and addresses. Driver's-license and insurance numbers are not collected. SSN collection and storage have been removed, including cleanup of legacy browser data.

## Requirement coverage and known limits

| Requirement | Coverage |
|---|---|
| FR-01, FR-02, FR-03 | Implemented as local request-scoped messaging, maintenance tracking, and appointment workflows. |
| FR-04, FR-06 | Payment and itemized parts/labor invoices implemented as simulations. |
| FR-05 | Vehicle information is required before the first appointment; unverified vehicles are blocked. |
| FR-07 | Simulated nearest-center choice uses fictional sample distance values; no live location service. |
| NFR-01 | Changes persist promptly in this browser through localStorage; this is not multi-device synchronization. |
| NFR-02 | Separate customer, employee, manager, and administrator views with demo role checks. |
| NFR-03 | Responsive website layout; native mobile applications are out of scope. |
| NFR-04 | Weekly operational maintenance is deferred; no operations team or maintenance schedule is provided by this static site. |
| NFR-05 | Static hosting can serve the site, but continuous availability or uptime is not guaranteed. |
| DR-01, DR-02, DR-04 | Part/maintenance, VIN/registration, and historical service records are stored in the local demo data. |
| DR-03 | Fictional customer name/contact/pickup profile data only. No SSNs, driver's-license numbers, or insurance numbers are collected. |
| SR-01–SR-04 | Role-specific manager controls and simulated MFA/owner filtering are implemented in the normal UI. They are not production security because the data and checks run in the browser. |
| IR-01, IR-03 | Vendor communication and email/SMS delivery are deferred/simulated; notifications remain in-app. |
| IR-02 | Fictional local VIN lookup only; no external lookup service. |
| BR-01–BR-05 | Verified-vehicle scheduling, service/mileage records, computed maintenance, optional reminder muting, and history preservation are implemented. |
| BR-06 | Unresolved: the note that parts should expire before replacement conflicts with early repair of damaged parts in the case workflow. The app preserves early damaged-part repairs and does not invent an expiration-only policy. |

The application does not provide permanent data retention, guaranteed uptime, real-time cross-device updates, weekly maintenance, real vendor/email/SMS/payment integrations, native mobile apps, or production-level security. Appointment collisions are checked for an exact matching center/date/time; slot duration and center operating calendars are not modeled.

## Prototype decisions

1. **Retained:** the Group 3 Car Care branding, navigation, customer/service-center portal structure, and the staged service request → estimate → approval → completion workflow were kept recognizable so the final project remains continuous with the prototype.
2. **Adapted:** the prototype's simple part-expiration display was extended to include odometer-based intervals, appointment validation, request-scoped messaging, notifications, and inventory reservations while keeping the existing service sequence.
3. **Not carried forward:** SSN collection/storage and its masked profile/admin display were removed. The identifier was unnecessary for the case workflow and created avoidable privacy risk; no replacement government ID field was added.

## GitHub Pages deployment

1. Push the static project files to the intended GitHub repository (do not include any real personal information).
2. In repository **Settings → Pages**, choose the deployment branch and the repository root folder.
3. Save and wait for GitHub Pages to publish. The pages use relative links and need no build command.
4. Verify registration, login/MFA, portal navigation, and reset behavior at the published site.

**Final deployment URL:** https://anandaravinderusf.github.io/car-care-final/

See [REQUIREMENTS.md](./REQUIREMENTS.md), [requirements.html](./requirements.html), and [DEMO_SCRIPT.md](./DEMO_SCRIPT.md) for traceability and the presentation walkthrough.
