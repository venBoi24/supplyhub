# SUPPLYHUB DELIVERY MANAGEMENT SYSTEM
## Complete System Specification, Architecture and Implementation Guide

**Project:** SupplyHub Multi-Vendor E-Commerce Platform  
**Module:** Delivery Management System  
**Architecture:** Hybrid Delivery Model  
**Document Type:** Technical Requirements and Implementation Specification  
**Status:** M1 implemented in the application code (see §27); M2–M5 planned

---

## Scope note: the delivery company concept is withdrawn (2026-12-16)

SupplyHub ships exactly two delivery actors, and the sections below that describe a third are superseded, not
implemented:

- **Independent Driver** — registers, is verified by an Administrator, and receives offers from the matching
  engine.
- **Seller-Managed Driver** — created by one Seller and approved by that Seller; the linkage never changes on
  its own and never becomes an independent driver.

Removed from the application and the database schema: the `DELIVERY_COMPANY` sign-in destination and console,
company registration and invitation flows, company driver management, company-addressed offers, company-only
notification recipients, and the company-only server actions and authorization branches. No company rows or
company-referencing audit rows existed in either database, so migration `20261216000000_remove_delivery_company`
(applied to local and Production on 2026-12-16) dropped `delivery_companies`, `delivery_company_drivers`, the
`company_id` columns, `CompanyDriverStatus`, `UserRole.DELIVERY_COMPANY`, `EXTERNAL_COMPANY`,
`DeliveryDisputeParty.DELIVERY_COMPANY` and the company-only audit action enum members, and narrowed the
assignment and vehicle CHECK constraints to `courier_id IS NOT NULL`. Sections 4.4, 12.4, the "Option B"
registration path, and the company lines in the role, model, test and phase lists are therefore recorded
decisions, not requirements.

---

# 1. PROJECT OVERVIEW

SupplyHub Delivery Management System is a comprehensive logistics and order fulfillment module designed to manage the transportation of products from Sellers to Buyers.

The system must support multiple delivery methods, independent Courier registrations, delivery companies, Seller-managed delivery, SupplyHub-managed couriers, external delivery partners, shipment tracking, delivery pricing, delivery zones, courier earnings, and centralized Admin management.

The system must integrate with the existing SupplyHub e-commerce platform rather than operate as an independent application.

The delivery system must support four main user groups:

1. Buyer
2. Seller
3. Courier / Delivery Partner
4. Admin

Each user group must have separate permissions, interfaces, and workflows.

## 1.1 Main Objective

To provide a reliable, secure, scalable, and transparent delivery management system that connects Buyers, Sellers, Couriers, and Administrators.

## 1.2 Core Delivery Model

SupplyHub will use a HYBRID DELIVERY MODEL.

The platform must support:

- SupplyHub-managed couriers.
- Seller-managed delivery.
- External delivery companies.
- Buyer store pickup.

Buyers must only see delivery methods that are actually available for their order, location, and Seller.

---

# 2. SYSTEM ARCHITECTURE

The delivery system must integrate with the existing SupplyHub architecture.

## 2.1 Main Components

### A. Buyer Delivery Module
- Delivery address management.
- Delivery method selection.
- Delivery fee calculation.
- Delivery availability checking.
- Checkout integration.
- Shipment tracking.
- Delivery confirmation.
- Delivery history.

### B. Seller Fulfillment Module
- Incoming orders.
- Orders awaiting preparation.
- Package preparation.
- Ready-for-pickup management.
- Courier handover.
- Seller-managed delivery.
- Shipment status monitoring.
- Delivery history.

### C. Courier Registration and Management Module
- Public Courier registration.
- Individual Courier registration.
- Delivery Company registration.
- Document submission.
- Admin verification.
- Courier account activation.
- Courier dashboard.
- Delivery assignments.
- Pickup and delivery operations.
- Earnings and payouts.

### D. Admin Delivery Management Module
- Delivery dashboard.
- Shipment management.
- Courier management.
- Delivery company management.
- Courier verification.
- Delivery assignment.
- Delivery pricing.
- Delivery zones.
- Delivery disputes.
- Failed deliveries.
- Returns.
- Delivery reports and analytics.

---

# 3. HYBRID DELIVERY MODEL

SupplyHub must support three delivery providers and one customer collection method.

## 3.1 SupplyHub Courier Delivery

SupplyHub manages its own approved Couriers.

Workflow:
1. Buyer selects Standard Delivery.
2. Seller prepares the order.
3. Shipment is created.
4. Admin or authorized dispatch logic assigns an approved SupplyHub Courier.
5. Courier accepts the assignment.
6. Courier collects the package.
7. Courier transports the package.
8. Courier confirms delivery.
9. Buyer receives delivery confirmation.

## 3.2 Seller-Managed Delivery

Sellers can deliver their own products using their own delivery resources.

Requirements:
- Seller must enable Seller Delivery.
- Seller must configure supported delivery areas.
- Seller may define delivery pricing subject to platform rules.
- Seller must provide estimated delivery times.
- Seller must update fulfillment and delivery status.
- Seller must provide delivery confirmation.

Seller-managed delivery must not require a SupplyHub Courier assignment unless the delivery is transferred to a SupplyHub or external partner.

## 3.3 External Delivery Companies

SupplyHub must support approved third-party delivery companies.

Requirements:
- Admin can register or approve delivery companies.
- Companies can have multiple delivery personnel.
- Companies can have multiple vehicles.
- Admin can assign shipments to external companies.
- Shipment status must be synchronized with SupplyHub.

External API integrations must only be implemented when official API documentation and credentials are available.

Do not invent external courier APIs or claim integrations that do not exist.

If no API is available, Admin must be able to manage the shipment manually through the delivery management interface.

## 3.4 Store Pickup

Buyers may collect products directly from the Seller's shop or an authorized pickup point.

Requirements:
- Seller must support Store Pickup.
- Pickup location must be displayed.
- Buyer must receive pickup instructions.
- Seller must mark the order as Ready for Pickup.
- Buyer collection must be verified.
- Pickup completion must be recorded.

Store Pickup must not generate an ordinary courier assignment or courier delivery fee.

---

# 4. COURIER REGISTRATION SYSTEM

This is a mandatory part of SupplyHub Delivery.

A person who does not already have a Courier account must be able to register directly through SupplyHub.

The Courier registration process must be separate from Buyer and Seller registration.

## 4.1 Public Courier Registration Page

Create a public registration page:

`/courier/register`

This page must be accessible to visitors who want to become SupplyHub Delivery Partners.

Display:
- SupplyHub branding.
- Become a Delivery Partner heading.
- Short explanation of Courier opportunities.
- Registration form.
- Login link for existing Couriers.
- Terms and conditions.
- Privacy information.

The registration page must use the existing SupplyHub design system, theme, typography, colors, buttons, form components, and responsive behavior.

## 4.2 Courier Account Types

During registration, applicants must choose one of the following:

### Option A: Individual Courier

For a person who wants to provide delivery services independently.

### Option B: Delivery Company

For a registered business that provides delivery services and may manage multiple drivers and vehicles.

The form must dynamically display the correct fields based on the selected account type.

## 4.3 Individual Courier Registration Fields

Required information:

### Personal Information
- Full Legal Name.
- Phone Number.
- Email Address.
- Password.
- Confirm Password.
- Date of Birth, where required by applicable policy.
- Profile Photograph.
- Residential Address.

### Identification Information
- National Identification Number (NIDA), where applicable.
- National ID document upload.
- Additional identity documentation where required.

### Delivery Information
- Vehicle Type.
- Vehicle Registration Number, where applicable.
- Vehicle Photograph.
- Driving Licence, where legally required for the selected vehicle.
- Operating Region.
- Operating District.
- Preferred Delivery Areas.
- Delivery Experience.

### Account Information
- Account Type: Individual Courier.
- Application Date.
- Application Status.

Never collect unnecessary sensitive information. Protect all identity documents and personal data.

## 4.4 Delivery Company Registration Fields

For companies that want to provide delivery services.

### Company Information
- Company Name.
- Business Registration Number.
- Business Description.
- Business Address.
- Business Phone.
- Business Email.
- Operating Regions.
- Operating Districts.

### Company Documents
- Business Registration Certificate.
- Business Licence.
- Other legally required documents.

### Company Representative
- Representative Full Name.
- Representative Phone.
- Representative Email.
- Representative Identification Documents, where required.

### Fleet Information
- Available Vehicle Types.
- Number of Vehicles.
- Number of Drivers.
- Main Operating Areas.

The company must be able to manage its authorized drivers and vehicles after approval.

## 4.5 Registration Validation

Implement:
- Required-field validation.
- Email validation.
- Phone number validation.
- Password strength validation.
- Password confirmation.
- Duplicate account prevention.
- File type validation.
- File size limits.
- Secure document uploads.
- Clear error messages.

Do not expose sensitive identity information in URLs, public pages, logs, or API responses.

## 4.6 Courier Application Submission

After completing registration:

1. Applicant submits the application.
2. System creates the appropriate Courier or Delivery Company application.
3. Documents are stored securely.
4. Application status becomes PENDING_REVIEW.
5. Admin receives a notification.
6. Applicant receives submission confirmation.
7. Applicant can log in and check application status.

## 4.7 Courier Application Statuses

Support these statuses:

- DRAFT
- PENDING_REVIEW
- UNDER_REVIEW
- APPROVED
- REJECTED
- RESUBMISSION_REQUIRED
- SUSPENDED
- DEACTIVATED

Only approved and active Couriers can receive delivery assignments.

Rejected applicants must receive a clear rejection reason where appropriate.

Applicants requiring resubmission must be able to replace documents and submit again.

## 4.8 Courier Approval

Admin must review:
- Personal or company details.
- Identity documents.
- Business documents.
- Vehicle information.
- Driving licence where applicable.
- Operating areas.
- Application history.

Admin can:
- Approve.
- Reject.
- Request additional documents.
- Request corrections.
- Suspend an approved Courier.
- Deactivate an account.

Record every important review action in an audit log.

A Courier must never approve their own application.

---

# 5. COURIER AUTHENTICATION AND ACCOUNT MANAGEMENT

Courier accounts must have independent role-based access.

Required routes:

- `/courier/register`
- `/courier/login`
- `/courier/dashboard`
- `/courier/deliveries`
- `/courier/deliveries/assigned`
- `/courier/deliveries/active`
- `/courier/deliveries/completed`
- `/courier/history`
- `/courier/earnings`
- `/courier/payouts`
- `/courier/profile`
- `/courier/vehicles`
- `/courier/settings`

Routes must be protected by authentication and authorization.

A Buyer or Seller must not gain Courier permissions simply by accessing a Courier URL.

If an existing account architecture supports multiple roles, reuse its established approach safely. Do not create conflicting authentication systems.

---

# 6. COURIER DASHBOARD

After approval and login, the Courier should land on the Courier Overview.

## 6.1 Dashboard Overview

Display:
- Total Deliveries.
- Pending Assignments.
- Active Deliveries.
- Completed Deliveries.
- Today's Earnings.
- Total Earnings.
- Online / Offline Status.
- Recent Delivery Activity.

## 6.2 Courier Navigation

The Courier dashboard should include:

1. Overview
2. Available Tasks
3. Assigned Deliveries
4. Active Deliveries
5. Completed Deliveries
6. Delivery History
7. Earnings
8. Payouts
9. Vehicles
10. Profile
11. Settings

Only display features appropriate to the Courier's account type and permissions.

## 6.3 Online and Offline Availability

Approved individual Couriers must be able to change availability:

- ONLINE
- OFFLINE

When offline:
- Do not assign new deliveries.
- Existing accepted deliveries must remain accessible.

When online:
- Courier becomes eligible for new assignments according to Admin rules and operating coverage.

Do not automatically expose a Courier's exact location publicly.

Location collection must follow explicit permission and privacy controls.

---

# 7. BUYER DELIVERY CHECKOUT

The Buyer must select a delivery method during checkout.

## 7.1 Checkout Workflow

1. Buyer reviews Cart.
2. Buyer confirms Delivery Address.
3. System checks available delivery methods.
4. Buyer selects a delivery method.
5. System calculates delivery fees.
6. Buyer reviews Order Summary.
7. Buyer confirms payment.
8. Order and shipment records are created according to the order structure.

## 7.2 Delivery Address

Allow Buyers to:
- Add a new address.
- Edit an existing address.
- Delete an address where permitted.
- Select a default address.
- Enter Region.
- Enter District.
- Enter Ward.
- Enter Street or locality.
- Add additional directions.
- Provide a contact phone number.
- Select a location on an interactive map where supported.

Store latitude and longitude where available and consented to.

## 7.3 Delivery Method Selection

Display available methods:

### Standard Delivery
Delivered by an approved SupplyHub Courier or assigned external partner.

### Seller Delivery
Delivered directly by the Seller.

### Store Pickup
Collected from the Seller's shop or pickup point.

Each method must display:
- Delivery price.
- Estimated delivery time.
- Provider information where appropriate.
- Availability.
- Relevant delivery instructions.

Do not display unavailable methods.

## 7.4 Order Summary

Display:

- Product Subtotal.
- Delivery Fee.
- Applicable Taxes.
- Discounts.
- Other applicable charges.
- Total Payable.

All amounts must be calculated by the backend.

The frontend must not be trusted to determine final payment amounts.

## 7.5 Order Confirmation

After successful order creation and payment confirmation, display:
- Order Number.
- Shipment Reference where available.
- Delivery Method.
- Delivery Address or Pickup Location.
- Estimated Delivery Date.
- Order Tracking Link.

Do not mark an order as paid based only on a frontend success message.

---

# 8. MULTI-VENDOR SHIPMENT MANAGEMENT

This is a critical requirement.

A single Buyer order may contain products from multiple Sellers.

Example:

- Laptop from Seller A.
- Printer from Seller B.
- Keyboard from Seller C.

SupplyHub must preserve one main Buyer order while supporting separate Seller fulfillment and shipment records.

## 8.1 Shipment Creation

Create separate shipment records for each Seller fulfillment group when products originate from different Sellers or fulfillment locations.

Each shipment must contain:

- Shipment ID.
- Main Order ID.
- Seller ID.
- Seller Pickup Location.
- Buyer Delivery Address.
- Delivery Method.
- Assigned Provider.
- Assigned Courier where applicable.
- Shipment Items.
- Delivery Fee allocation.
- Tracking Number.
- Current Status.
- Estimated Delivery Date.
- Created Date.

## 8.2 Buyer Experience

Buyer should see:
- One main order.
- Multiple associated shipments where applicable.
- Separate tracking information for each shipment.
- Separate delivery statuses.
- Delivery fees and totals presented transparently.

Do not assume that all products in a multi-vendor order will be delivered together.

## 8.3 Shipment Independence

Each shipment must be independently trackable and updateable.

One shipment being delivered must not automatically mark all other shipments as delivered.

The main order completion logic must account for all required shipments and existing payment/refund rules.

---

# 9. SELLER FULFILLMENT SYSTEM

Create or extend the existing Seller order management interface.

## 9.1 Seller Delivery Navigation

Include delivery-related functionality in the existing Seller Dashboard without duplicating unrelated order features.

Possible sections:

- Orders for Fulfillment.
- Preparing Orders.
- Ready for Pickup.
- Handed Over.
- Seller Deliveries.
- Delivery History.

Reuse existing Seller navigation conventions.

## 9.2 Order Preparation Workflow

Seller receives a confirmed order.

Statuses:

1. ORDER_CONFIRMED
2. PROCESSING
3. PACKAGING
4. READY_FOR_PICKUP
5. HANDED_OVER
6. SHIPPED

Requirements:
- Seller views order details.
- Seller checks ordered products.
- Seller prepares package.
- Seller marks order ready.
- Seller hands package to assigned Courier or partner.
- Handover is recorded.

## 9.3 Package Information

Where relevant, capture:
- Package Quantity.
- Weight.
- Dimensions.
- Package Description.
- Handling Instructions.
- Fragile Indicator.

Package details must be configurable according to product and delivery requirements.

## 9.4 Seller Delivery

When Seller Delivery is selected:
- Seller manages the delivery.
- Seller sees the Buyer delivery destination.
- Seller updates delivery progress.
- Seller records proof of delivery.
- Seller cannot impersonate an assigned SupplyHub Courier.

---

# 10. COURIER DELIVERY OPERATIONS

## 10.1 Delivery Assignment

Admin or authorized assignment logic can assign a shipment to:

- Individual SupplyHub Courier.
- Approved Delivery Company.
- Authorized company driver.

Assignment eligibility must consider:
- Courier approval status.
- Account active status.
- Online availability.
- Operating area.
- Vehicle type.
- Delivery capacity.
- Existing workload.

## 10.2 Assignment Workflow

1. Shipment becomes ready for pickup.
2. Admin or authorized dispatch logic selects a suitable Courier.
3. Courier receives notification.
4. Courier accepts or declines where allowed.
5. Accepted assignment becomes active.
6. Seller receives assignment information.
7. Courier proceeds to pickup.

Prevent duplicate assignment of the same active shipment unless an authorized reassignment occurs.

## 10.3 Pickup Confirmation

Courier must:
- View Seller details.
- View pickup address.
- View shipment details.
- Confirm arrival where supported.
- Verify the package.
- Confirm collection.

Record:
- Pickup timestamp.
- Courier ID.
- Shipment ID.
- Pickup confirmation method.
- Optional photo or evidence.
- Relevant notes.

## 10.4 Delivery Progress

Courier can update:

- ASSIGNED
- ACCEPTED
- ARRIVED_AT_PICKUP
- PICKED_UP
- IN_TRANSIT
- OUT_FOR_DELIVERY
- DELIVERED

The actual transition rules must be validated by the backend.

## 10.5 Proof of Delivery

Support appropriate delivery confirmation methods:

### OTP Verification
Buyer receives a delivery OTP and provides it to the Courier.

### Photo Confirmation
Courier captures appropriate proof of delivery where permitted.

### Recipient Confirmation
Record the recipient's name and confirmation.

### Signature
Optional signature capture where required.

Proof of delivery must be securely stored and linked to the shipment.

Never expose OTPs or sensitive proof documents through public endpoints.

---

# 11. DELIVERY TRACKING

Buyers and authorized Sellers must be able to track shipments.

## 11.1 Tracking Information

Display:
- Shipment Number.
- Order Number.
- Current Status.
- Delivery Method.
- Seller.
- Pickup Location.
- Delivery Destination.
- Courier or Provider where appropriate.
- Estimated Delivery Time.
- Shipment Timeline.

## 11.2 Shipment Timeline

Support these milestones:

1. Order Confirmed.
2. Preparing.
3. Ready for Pickup.
4. Courier Assigned.
5. Picked Up.
6. In Transit.
7. Out for Delivery.
8. Delivered.

Show timestamps for completed events.

Failed and returned deliveries must also be represented accurately.

## 11.3 Interactive Map

Use the existing SupplyHub mapping implementation and design conventions.

Reuse the existing Leaflet and OpenStreetMap implementation where technically appropriate.

Map capabilities:
- Seller pickup location.
- Buyer destination.
- Courier location where permission and availability allow.
- Delivery route where supported.
- Map markers.
- Route status.

Do not introduce paid Google Maps APIs without explicit approval.

Do not claim live GPS tracking when the Courier is not sharing location or no location updates are available.

---

# 12. ADMIN DELIVERY MANAGEMENT

Integrate Delivery Management into the existing Admin Dashboard.

Required navigation item:

**Delivery**

## 12.1 Delivery Dashboard

Display summary cards:

- Total Shipments.
- Pending Assignments.
- Preparing Shipments.
- In Transit.
- Delivered.
- Failed Deliveries.
- Active Couriers.
- Pending Courier Applications.

Data must come from the actual backend.

## 12.2 Shipment Management

Admin must be able to:
- View all shipments.
- Search by Shipment ID.
- Search by Order ID.
- Filter by Seller.
- Filter by Courier.
- Filter by Delivery Provider.
- Filter by Status.
- Filter by Date.
- View shipment details.
- Assign Courier.
- Reassign Courier.
- Review delivery history.
- Handle failed deliveries.
- Manage returns.
- Resolve delivery disputes.

## 12.3 Courier Management

Admin must be able to:
- View Courier applications.
- Review documents.
- Approve applications.
- Reject applications.
- Request resubmission.
- Suspend Couriers.
- Reactivate eligible accounts.
- View Courier profiles.
- View vehicle information.
- View assigned deliveries.
- View completed deliveries.
- Review Courier performance.

## 12.4 Delivery Company Management

Admin must be able to:
- Review company applications.
- Approve companies.
- Manage company profiles.
- Manage authorized drivers.
- Manage vehicles.
- Configure service areas.
- Assign company shipments.
- Review company delivery performance.

## 12.5 Delivery Zones and Pricing

Admin must manage:
- Regions.
- Districts.
- Wards where needed.
- Delivery zones.
- Distance-based pricing where supported.
- Weight-based pricing where supported.
- Flat delivery rates.
- Seller-specific delivery rules.
- Free delivery promotions.

All pricing changes must be auditable.

## 12.6 Admin Delivery Navigation

Recommended sections:

1. Overview
2. Shipments
3. Courier Applications
4. Couriers
5. Delivery Companies
6. Vehicles
7. Assignments
8. Delivery Zones
9. Pricing Rules
10. Failed Deliveries
11. Returns and Disputes
12. Reports
13. Settings

---

# 13. DELIVERY PRICING ENGINE

Delivery fees must be calculated on the backend.

Supported pricing models:

## 13.1 Flat Rate
A fixed delivery fee for a configured delivery zone or method.

## 13.2 Zone-Based Pricing
Different fees based on delivery regions or districts.

## 13.3 Distance-Based Pricing
Fee calculated using configured distance rules where reliable route or distance data is available.

## 13.4 Weight-Based Pricing
Fee determined by package weight or weight bands.

## 13.5 Seller-Specific Pricing
Seller can configure delivery rates where permitted by Admin policy.

## 13.6 Free Delivery
Support promotions and qualifying free delivery conditions.

## 13.7 Pricing Rules

Requirements:
- Admin controls platform-wide pricing.
- Seller-specific rates cannot bypass platform rules.
- Buyer sees delivery fees before payment.
- Delivery fee allocation is stored for each shipment.
- Fee calculation must be reproducible.
- Historical orders must preserve their original delivery charges.

Never silently recalculate historical delivery fees using new pricing rules.

---

# 14. COURIER EARNINGS AND PAYOUTS

Courier earnings must be tracked separately from Seller revenue and Buyer payments.

## 14.1 Earnings

Display:
- Completed Deliveries.
- Gross Delivery Earnings.
- Platform Commission where applicable.
- Adjustments.
- Net Earnings.
- Pending Earnings.
- Paid Earnings.

## 14.2 Payouts

Support:
- Payout Requests.
- Payout History.
- Payment Method.
- Payout Status.
- Transaction Reference.
- Admin Approval where required.

Payout statuses:

- PENDING
- PROCESSING
- PAID
- FAILED
- REJECTED
- CANCELLED

Never mark a payout as PAID without a verified payment result.

Do not invent mobile money or banking integrations. Use existing supported payment infrastructure or implement a properly documented manual payout workflow.

---

# 15. NOTIFICATIONS

Notifications must be sent to relevant users when important delivery events occur.

## 15.1 Buyer Notifications
- Order confirmed.
- Shipment created.
- Courier assigned where applicable.
- Package picked up.
- In transit.
- Out for delivery.
- Delivered.
- Delivery failed.
- Return initiated.

## 15.2 Seller Notifications
- New order for fulfillment.
- Order preparation required.
- Shipment ready for pickup.
- Courier assigned.
- Courier arrived.
- Package collected.
- Delivery issue.

## 15.3 Courier Notifications
- Application received.
- Application approved or rejected.
- New delivery assignment.
- Assignment changed.
- Pickup reminder.
- Delivery reminder.
- Payout update.

## 15.4 Admin Notifications
- New Courier application.
- New Delivery Company application.
- Unassigned shipments.
- Failed deliveries.
- Delivery disputes.
- Courier suspension or compliance alerts.

Use the existing SupplyHub notification infrastructure wherever available.

---

# 16. DELIVERY FAILURES, RETURNS AND DISPUTES

The system must handle unsuccessful delivery attempts.

Supported cases:
- Buyer unavailable.
- Incorrect delivery address.
- Buyer refuses package.
- Courier cannot reach destination.
- Package damaged.
- Package lost.
- Seller did not prepare package.
- Courier cancellation.
- External provider failure.

Requirements:
- Record failure reason.
- Record timestamp.
- Record responsible party where established.
- Allow authorized reassignment.
- Support rescheduling.
- Support return-to-Seller workflows.
- Notify affected users.
- Maintain delivery history.

Disputes must be reviewed by authorized Admin personnel.

Do not automatically charge users or apply penalties without configured rules and appropriate review.

---

# 17. SECURITY AND ACCESS CONTROL

Security is mandatory.

## 17.1 Role Separation

Support separate permissions for:

- BUYER
- SELLER
- COURIER
- DELIVERY_COMPANY
- ADMIN

If the existing SupplyHub authorization model uses different role names or a permission-based structure, inspect and reuse it.

## 17.2 Authorization

Enforce permissions on the backend.

Examples:
- Courier can only access their own profile and authorized assignments.
- Seller can only access their own orders and shipments.
- Buyer can only access their own orders and delivery information.
- Delivery company can only access its authorized drivers and shipments.
- Admin can access delivery management according to Admin permissions.

Frontend route protection alone is insufficient.

## 17.3 Sensitive Information

Protect:
- Identity documents.
- NIDA information.
- Driving licences.
- Business documents.
- Personal phone numbers.
- Addresses.
- Courier location.
- Delivery OTPs.
- Proof-of-delivery media.

Requirements:
- Private document storage.
- Authorized access checks.
- Short-lived signed URLs where applicable.
- Secure file validation.
- Encryption in transit and at rest where supported.
- Audit logs.
- No sensitive documents in public URLs.
- No full identity numbers in application logs.

## 17.4 Location Privacy

Courier location must only be collected for legitimate delivery operations with appropriate consent and permission.

Do not expose continuous Courier location to unrelated users.

Buyer tracking should expose only the information necessary to track their shipment.

---

# 18. DATABASE AND DATA MODEL REQUIREMENTS

The following are logical entities to guide implementation, not instructions to create duplicate tables.

Before implementing, inspect the existing Prisma schema, database tables, relationships, authentication system, and current order/fulfillment models.

Reuse existing models and extend them only when necessary.

Potential logical entities include:

- CourierProfile
- CourierApplication
- DeliveryCompany
- DeliveryCompanyDriver
- DeliveryVehicle
- CourierDocument
- DeliveryZone
- DeliveryPricingRule
- Shipment
- ShipmentItem
- ShipmentAssignment
- ShipmentStatusHistory
- DeliveryProof
- CourierEarning
- CourierPayout
- DeliveryDispute

The actual schema must follow the existing project's naming conventions and architecture.

Important data relationships:

- A Buyer Order can have multiple Shipments.
- A Shipment belongs to a Seller fulfillment group.
- A Shipment can have one active assignment at a time unless a specific supported workflow requires otherwise.
- A Courier can receive multiple assignments over time.
- A Delivery Company can manage multiple drivers and vehicles.
- A Shipment has a status history.
- A Shipment can have proof-of-delivery records.
- Courier earnings must reference their underlying completed deliveries.

## 18.1 Database Safety

- Preserve all existing Buyer, Seller, Admin, Vendor, Product, Order and Payment records.
- Do not reset the database.
- Do not drop existing tables.
- Do not recreate existing user accounts.
- Do not introduce duplicate models for existing functionality.
- Do not run migrations without presenting the proposed schema changes and receiving explicit approval.
- Never assume that a model does not exist before inspecting the existing schema.

---

# 19. API AND BACKEND REQUIREMENTS

Use the existing SupplyHub backend architecture and conventions.

Required functional API capabilities include:

## Buyer
- Manage delivery addresses.
- Get available delivery methods.
- Calculate delivery fees.
- Create or confirm shipment information.
- View shipment tracking.

## Seller
- View fulfillment tasks.
- Update package preparation.
- Mark shipments ready.
- Confirm handover.
- Manage Seller Delivery status.

## Courier
- Register.
- Submit documents.
- View application status.
- Manage profile.
- Manage vehicles.
- Set availability.
- View assignments.
- Accept or decline assignments.
- Confirm pickup.
- Update delivery status.
- Submit proof of delivery.
- View earnings.
- Request payouts.

## Delivery Company
- Register company.
- Submit documents.
- Manage authorized drivers.
- Manage vehicles.
- View assigned shipments.
- Update authorized delivery operations.

## Admin
- Review applications.
- Approve and reject Couriers.
- Manage companies.
- Assign and reassign shipments.
- Configure delivery zones.
- Configure pricing.
- Review failed deliveries.
- Review disputes.
- View delivery reports.

All sensitive actions must be authorized and validated on the server.

Use existing GraphQL, REST, service, and resolver conventions rather than creating a conflicting API architecture.

---

# 20. USER INTERFACE AND DESIGN REQUIREMENTS

All Delivery interfaces must look and behave like part of the existing SupplyHub platform.

Use the existing:
- Dark theme.
- Navy background.
- Orange primary actions.
- Green success indicators.
- Existing typography.
- Existing icons.
- Existing buttons.
- Existing form components.
- Existing navigation patterns.
- Existing responsive design system.

Do not introduce an unrelated visual theme.

## 20.1 Required Interfaces

Create separate interfaces for:

1. Buyer Delivery Checkout.
2. Buyer Order Tracking.
3. Seller Order Fulfillment.
4. Public Courier Registration.
5. Courier Login.
6. Courier Application Status.
7. Courier Dashboard.
8. Courier Delivery Details.
9. Courier Earnings and Payouts.
10. Delivery Company Registration.
11. Delivery Company Dashboard.
12. Admin Delivery Dashboard.
13. Admin Shipment Management.
14. Admin Courier Applications.
15. Admin Courier Management.
16. Admin Delivery Company Management.
17. Admin Delivery Zones.
18. Admin Pricing Management.
19. Admin Delivery Reports.

## 20.2 Responsive Design

All interfaces must work on:
- 320px mobile screens.
- 360px mobile screens.
- 375px mobile screens.
- 390px mobile screens.
- 414px mobile screens.
- 430px mobile screens.
- Tablets.
- Laptops.
- Desktop screens.

Requirements:
- No unintended horizontal scrolling.
- No clipped content.
- No overlapping controls.
- Touch-friendly buttons.
- Responsive forms.
- Responsive tables and cards.
- Mobile-friendly navigation.
- Responsive maps and tracking views.

---

# 21. MAP AND LOCATION IMPLEMENTATION

Inspect the existing SupplyHub delivery map implementation before introducing new components.

Reuse the existing Leaflet and OpenStreetMap implementation where appropriate.

Requirements:
- Seller pickup locations.
- Buyer delivery addresses.
- Courier location when available and permitted.
- Map-based address selection.
- Delivery route visualization where supported.
- Correct map attribution.

Do not introduce paid map APIs without explicit approval.

Do not claim exact distance, arrival time, route optimization, or live GPS data unless a real supported implementation exists.

---

# 22. IMPLEMENTATION PHASES

The system must be developed incrementally.

Do not attempt to implement everything in one uncontrolled change.

## PHASE 0 — EXISTING SYSTEM AUDIT

Before coding:
- Inspect repository structure.
- Inspect authentication and authorization.
- Inspect existing Buyer checkout.
- Inspect existing Seller order management.
- Inspect Admin Dashboard.
- Inspect database schema.
- Inspect existing delivery map.
- Inspect file storage.
- Inspect payment and notification systems.
- Identify reusable components.
- Identify missing functionality.
- Identify risks and dependencies.

Produce an audit report and proposed implementation plan.

Do not modify production data or database schema during this audit.

## PHASE 1 — BUYER DELIVERY CHECKOUT

Implement:
- Delivery address management.
- Delivery method selection.
- Delivery fee calculation.
- Store Pickup.
- Order summary integration.
- Shipment creation.
- Checkout validation.

Acceptance:
- Buyer can select an available delivery method.
- Delivery fee is visible before payment.
- Backend validates the final amount.
- Shipment records are correctly associated with orders and Sellers.

## PHASE 2 — SELLER FULFILLMENT

Implement:
- Seller fulfillment views.
- Package preparation.
- Ready-for-pickup status.
- Courier handover.
- Seller-managed delivery.
- Shipment history.

Acceptance:
- Seller only accesses their own fulfillment records.
- Shipment status changes are authorized.
- Handover is recorded.

## PHASE 3 — COURIER REGISTRATION AND VERIFICATION

Implement:
- Public Courier registration.
- Individual Courier registration.
- Delivery Company registration.
- Document uploads.
- Application status.
- Admin review.
- Approval and rejection.
- Resubmission.

Acceptance:
- New visitors can apply to become Couriers.
- Applications are stored correctly.
- Admin can review and approve applications.
- Unapproved applicants cannot receive assignments.

## PHASE 4 — COURIER DASHBOARD

Implement:
- Courier login.
- Overview.
- Online and offline availability.
- Available tasks.
- Assigned deliveries.
- Delivery history.
- Vehicle management.
- Earnings.
- Payouts.
- Profile and settings.

Acceptance:
- Approved Couriers can access their dashboard.
- Pending or rejected applications cannot receive delivery assignments.
- Couriers cannot access other Couriers' private records.

## PHASE 5 — ADMIN DELIVERY MANAGEMENT

Implement:
- Delivery dashboard.
- Shipment management.
- Courier management.
- Company management.
- Assignment and reassignment.
- Delivery zones.
- Pricing rules.
- Failed delivery management.
- Reports.

Acceptance:
- Admin can manage shipments and assignments.
- Only eligible Couriers can receive assignments.
- Important actions are audited.

## PHASE 6 — COURIER PICKUP AND DELIVERY

Implement:
- Assignment acceptance.
- Pickup confirmation.
- Shipment status updates.
- Buyer delivery confirmation.
- OTP or supported proof-of-delivery mechanism.
- Failed delivery workflows.
- Returns.

Acceptance:
- Shipment lifecycle is validated by the backend.
- Delivery completion requires valid proof or an authorized confirmation method.
- Status history is preserved.

## PHASE 7 — BUYER LIVE TRACKING

Implement:
- Shipment tracking page.
- Delivery timeline.
- Map visualization where supported.
- Courier location updates where available and authorized.
- Delivery notifications.
- Estimated delivery information.

Acceptance:
- Buyer can track each shipment independently.
- Tracking data is accurate.
- Location privacy is enforced.

## PHASE 8 — EARNINGS, PAYOUTS AND ANALYTICS

Implement:
- Courier earning calculations.
- Payout requests.
- Admin payout review.
- Delivery performance reports.
- Courier performance analytics.
- Failed delivery reports.
- Delivery cost reporting.

Acceptance:
- Earnings are linked to valid completed deliveries.
- Payout status is auditable.
- Reports use real backend data.

---

# 23. TESTING REQUIREMENTS

Test all roles independently.

## Buyer Tests
- Add delivery address.
- Select delivery method.
- Calculate delivery fee.
- Complete checkout.
- Track shipment.
- Confirm delivery.

## Seller Tests
- Receive fulfillment task.
- Prepare order.
- Mark ready.
- Handover to Courier.
- Update Seller Delivery.

## Courier Tests
- Register new account.
- Submit documents.
- Check pending application.
- Attempt access before approval.
- Verify access is blocked.
- Approve through Admin.
- Login.
- Set Online.
- Accept assignment.
- Confirm pickup.
- Update delivery.
- Submit proof of delivery.
- Review earnings.

## Delivery Company Tests
- Register company.
- Submit documents.
- Receive Admin approval.
- Manage drivers.
- Manage vehicles.
- Receive assigned shipments.

## Admin Tests
- Review applications.
- Approve and reject.
- Assign Couriers.
- Reassign shipments.
- Configure zones.
- Configure pricing.
- Review failed deliveries.
- View reports.

## Security Tests
- Buyer cannot access Seller records.
- Seller cannot access another Seller's records.
- Courier cannot access another Courier's assignments.
- Unapproved Courier cannot receive tasks.
- Unauthorized users cannot update shipment statuses.
- Private documents cannot be accessed publicly.
- Logout invalidates authenticated access.

---

# 24. DEVELOPMENT RULES AND PROJECT SAFETY

These rules are mandatory when implementing the Delivery System.

1. Inspect existing code before modifying it.
2. Reuse existing SupplyHub functionality wherever possible.
3. Preserve existing database records.
4. Preserve current authentication.
5. Preserve existing Buyer, Seller and Admin functionality.
6. Avoid duplicate tables and duplicate API logic.
7. Do not replace backend data with mock data.
8. Do not invent payment or external Courier integrations.
9. Do not introduce unnecessary dependencies.
10. Do not expose private Courier documents.
11. Do not allow unauthorized role access.
12. Do not run destructive database commands.
13. Do not execute database migrations without presenting the proposed changes and receiving explicit approval.
14. Do not commit, push, merge, or deploy without explicit approval.
15. Test every implementation phase before proceeding to the next.

All changes must follow the existing project's coding conventions.

---

# 25. FINAL SYSTEM ACCEPTANCE CRITERIA

The Delivery System will be considered complete when:

- Buyers can select and pay for available delivery methods.
- Sellers can prepare and hand over shipments.
- Individuals can register as SupplyHub Couriers.
- Delivery companies can register.
- Courier applications require Admin approval.
- Approved Couriers can access their dashboard.
- Couriers can accept and complete assignments.
- Admin can manage all delivery operations.
- Multi-vendor orders support separate shipments.
- Delivery pricing is configurable.
- Buyers can track their shipments.
- Delivery confirmation is recorded.
- Courier earnings and payouts are managed.
- Failed deliveries and returns are supported.
- Role-based security is enforced.
- Existing SupplyHub functionality remains intact.
- All interfaces are responsive.
- Tests pass.
- Documentation is updated.

---

# 26. IMPORTANT IMPLEMENTATION PRINCIPLE

This document defines the intended SupplyHub Delivery Management System.

It does not authorize uncontrolled changes to the existing application.

The coding agent must first audit the existing project, identify reusable functionality, and present an implementation plan.

Development must follow the phases in this document.

Each phase must be implemented, tested, reviewed, and approved before moving to the next phase.

The existing SupplyHub database, accounts, products, orders, payments, and Seller information must be preserved.

**The final objective is to build a complete, secure, scalable, hybrid multi-vendor delivery ecosystem fully integrated into SupplyHub.**

---

# 27. M1 IMPLEMENTATION STATUS (historical record, 2026-12-01 — see §28 for current state)

This section records what is actually implemented in the repository today. Anything not listed here
is **not** built, regardless of what earlier sections describe as a requirement.

## 27.1 Delivered in M1

**Data model (`prisma/schema.prisma`, migration files prepared but not executed)**

- 11 new delivery models: `Shipment`, `ShipmentItem`, `ShipmentAssignment`,
  `ShipmentStatusHistory`, `DeliveryProof`, `CourierProfile`, `CourierApplication`,
  `CourierDocument`, `DeliveryCompany`, `DeliveryCompanyDriver`, `DeliveryVehicle`, plus the
  `Notification.dedupeKey` column.
- `ShipmentStatus`, `DeliveryProviderType`, `ShipmentAssignmentStatus`, `DeliveryProofType`,
  `DeliveryFailureReason`, application/document/verification/account enums, role, delivery-method,
  vehicle-type and availability enums as needed.
- `Shipment` is 1:1 with `VendorOrder` (`vendor_order_id` unique), has no `companyId`; company
  involvement is recorded only on `ShipmentAssignment.companyId`.
- Migration SQL: `prisma/migrations/20261202000000_delivery_m1_core` and
  `prisma/migrations/20261202000001_delivery_m2_constraints` (M2 constraints: one active assignment
  per shipment, assignment target required, vehicle owner required, non-negative money/quantities,
  OTP attempt guards, and self-approval triggers).

**Server logic (`src/server/delivery/`)**

| Module | Responsibility |
| --- | --- |
| `shipment-creation.ts` | One shipment per vendor order when the order is placed, proportional shipping split in integer cents, idempotent on the unique key |
| `transitions.ts` | Shipment state machine, timestamp stamping, `FAILED` recovery, retry on the same shipment |
| `assignments.ts` | Offer/accept/decline/expire/reassign/company dispatch, region+district eligibility, service-area checks, conditional writes for concurrency |
| `proofs.ts` | OTP generation/verification: crypto RNG, salted SHA-256 hash, 10-minute TTL, 5 attempts, 5 generations/hour, replay-safe conditional write |
| `pricing.ts` | `FLAT`, `ZONE`, `DISTANCE`, `FREE`, `SELLER_SPECIFIC` quotes using the real checkout quote helper; Decimal-safe |
| `documents.ts` | Private upload, magic-byte + MIME + extension + size validation, review decisions |
| `notifications.ts` | In-app notifications with `dedupeKey`, sent after the transaction commits |
| `audit.ts` | `AuditAction` events for every privileged delivery mutation |
| `access.ts` / `viewer.ts` / `queries.ts` | Central authorization matrix and vendor/courier/company/admin read models |

**Application surface**

- Server actions: `src/features/delivery/actions.ts` (33 actions, each Zod-validated and authorized
  server-side).
- Private document route: `src/app/api/delivery/documents/[documentId]` (`no-store`, `nosniff`,
  sandbox CSP, authorization check before streaming bytes).
- Buyer: `/account/deliveries`, `/account/deliveries/[shipmentId]`.
- Seller: `/vendor/deliveries`, `/vendor/deliveries/[shipmentId]`, `/vendor/couriers`.
- Courier: `/courier` dashboard, `/courier/register`, `/courier/shipments/[shipmentId]`,
  `/courier/documents`, `/courier/profile`.
- Company: `/courier/company`, `/courier/company/register`, `/courier/company/drivers`,
  `/courier/company/vehicles`.
- Admin: `/admin/delivery` (KPIs, courier/company/document review queues, failed-shipment
  reassignment, monitor, audit), linked from the admin sidebar, `/admin/more` and the studio nav.
- Shipment creation: `createShipmentsForOrder` runs inside the checkout transaction in
  `src/features/checkout/service.ts`; there is no payment gate.
- The fake `/delivery-live` GPS demo was removed; links in the account hub, order detail and site
  footer now point at the real buyer delivery pages.

**Localization**

Every new string lives in a nested `delivery` namespace in `en`, `sw`, `ar`, `zh`, `fr`, plus
`footer.deliveryTracking`, `studio.deliveries`, `admin.delivery` and the new role labels. The
leaf-key parity test `tests/unit/i18n.test.ts` passes.

## 27.2 Deliberately deferred (not built)

- **Delivery zones, pricing-rule persistence, courier earnings, payouts, disputes** — Class B tables
  are M5 only. Seller quotes use real computation but the rule set is not yet persisted per zone.
- **Photo/signature proof of delivery** — the `DeliveryProofType` values exist, but only OTP is wired
  into the UI and actions in M1.
- **Live GPS tracking** — intentionally absent; no coordinates are fabricated. Eligibility uses
  service-area (region and optional district) matching. `Shipment` stores optional pickup/dropoff
  coordinates only when a real source supplies them.
- **Buyer checkout delivery-method expansion** — checkout still offers the existing
  `PICKUP`/`DELIVERY` choice; the extended `STANDARD`/`SELLER_DELIVERY`/`STORE_PICKUP` values are
  modelled and mapped at shipment creation but no new checkout selector was added.
- **M2 application-layer work beyond the prepared constraints** — the SQL guards are written but
  unexecuted, and no runtime code depends on them yet.

## 27.3 Verification (run 2026-12-01, Windows, `cmd /c "npm run ..."`)

| Command | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run test` | PASS — 32 files, 272 passed, 12 skipped |
| `npm run lint` | PASS — 0 errors, 7 warnings (all pre-existing) |
| `npm run build` | PASS |
| `npm run format:check` | 20 pre-existing files fail; none of the delivery files |

Delivery-specific tests: `tests/unit/shipment-transitions.test.ts` (8),
`tests/unit/delivery-eligibility.test.ts` (11), `tests/unit/delivery-assignment.test.ts` (2),
`tests/unit/delivery-assignment-concurrency.test.ts` (15),
`tests/unit/delivery-authorization.test.ts` (12), `tests/unit/delivery-proof-otp.test.ts` (7).

## 27.4 Migration safety

No migration was applied to any database. The two SQL files are prepared for review only. The
production project (`znejgelvjorixjqoyvtk`) has unresolved migration-history drift recorded in
`docs/delivery/IMPLEMENTATION_PREPARATION.md`; reconciling it requires an explicit approval and a
verified Supabase backup/PITR point.

# 28. CURRENT IMPLEMENTATION STATUS (head, 2026-12-15)

§27 records the M1 state on 2026-12-01 and is kept as history. The delivery work has since been
completed across the eight phases of `SupplyHub_Delivery_Management_8_Phase_Master_Plan.md`, with
the latest change in commit `df58dd0` and follow-ups `77eca0e`, `1f256d6`, `3b2c929`, `9449212`.

## 28.1 Now built

- **Buyer checkout quote.** Checkout supports `PICKUP` and `DELIVERY`. For `DELIVERY` the server
  re-derives each studio's great-circle distance from the buyer's shared coordinates to the
  studio's stored coordinates and quotes `max(DELIVERY_MIN_FEE_CENTS, round(km *
  DELIVERY_RATE_PER_KM_CENTS))` per studio (defaults 50000 and 20000 cents). The sum is stored as
  `orders.shippingTotal`; `orders.total` is product money only, with no online payment provider
  configured. The courier collects the fee from the buyer on arrival; commission and vendor
  settlement never include it.
- **Server-side matching.** `src/server/delivery/matching.ts` offers a `SUPPLYHUB_COURIER` shipment
  at `READY_FOR_PICKUP` to approved, online, service-area-eligible independent drivers
  (`vendorId: null`) one at a time, ranked by distance through the ring ladder in
  `src/features/delivery/matching-policy.ts`. Each offer is a normal `PENDING` assignment with a
  20-second server-enforced `expiresAt`; decline and expiry advance to the next driver, a double
  accept cannot win, and an empty board notifies the seller and records `matching_exhausted`.
  Sweeps run from `instrumentation.ts` on long-lived servers and from the secret-guarded
  `GET /api/delivery/matching/cron` (`DELIVERY_CRON_SECRET`) on serverless. Sellers never choose
  an independent driver.
- **Two-party pickup and completion.** Seller and courier each confirm the physical handover
  (`shipment_pickup_confirmations`, one row per side); the shipment becomes `PICKED_UP` only when
  both exist. The courier marks `ARRIVED_AT_DESTINATION` before completion. Completion uses a
  buyer-bound OTP generated by the courier, emailed to the buyer, stored only as a salted SHA-256
  hash (10-minute TTL, five attempts, five generations per hour). `DeliveryProofType` still carries
  photo and signature values that are not wired into UI or actions.
- **Direct fee record.** The expected and collected delivery fee is recorded in
  `delivery_fee_records` with an optional transaction reference and a confirmation status. SupplyHub
  does not settle it.
- **Live tracking.** Courier devices post real fixes to
  `POST /api/delivery/shipments/[shipmentId]/location`; fixes are stored in
  `shipment_location_pings` and as the courier's latest position, pruned by the retention sweep,
  and shown on the buyer tracking page (`/account/deliveries/[shipmentId]`) with the shipment
  timeline and map. No coordinate, ETA, or status event is fabricated.
- **Disputes and admin console.** Delivery disputes (`delivery_disputes`) are records and an admin
  queue, never a money adjustment. `/admin/delivery` now includes shipment detail and review,
  disputes, courier/company/document queues, inline courier approve/reject/return-to-review, and
  withdrawal of an approval while keeping documents and the audit trail. Independent and
  seller-managed driver directories are separate.
- **Courier application and workspace.** `/courier/register` is one URL per step (account, personal,
  vehicle, service, identity/verification, review); verification captures documents and the live
  selfie on the device in hand, with an optional single-use desktop→phone QR handoff and recorded
  provenance. `/courier` is a full workspace: overview, offers, deliveries, shipments, earnings,
  performance, reviews, map, notifications, identity/documents, support and settings (account,
  security, vehicle, preferences, legal, verification, issues), plus `/courier/preview`.
- **Seller-managed delivery people.** Real accounts created by the seller without a password and
  activated through a one-time hashed 72-hour link at `/courier/activate/[token]`, approved by the
  seller with NIDA + selfie documents. They are not part of independent matching.
- **Migration.** `20261213010000_delivery_pickup_tracking_disputes` is additive: pickup confirmation
  and location ping tables, disputes, `delivery_proofs.recipient_user_id`,
  `delivery_fee_records.transaction_reference`, new enum values, and indexes. Its review and
  isolated testing plan are in `docs/delivery/PHASE_8_ISOLATED_TESTING.md`, which records it as
  prepared and not yet applied at authoring time.

## 28.2 Still not built

- Courier payout requests and disbursement records. Courier earnings are a live summary of
  delivered shipment fees only.
- Photo and signature proof of delivery (schema values exist, no UI/action path).
- Delivery zones, persisted pricing-rule tables, and weight-based pricing (`computeQuote()` handles
  `FLAT`, `ZONE`, `DISTANCE`, `FREE`, `SELLER_SPECIFIC` for quoting, but the checkout quote is the
  distance-based configurable default).
- Live turn-by-turn navigation and ETA estimation; tracking shows reported fixes and the status
  timeline only.
- Extended checkout delivery-method selection (`STANDARD`, `SELLER_DELIVERY`, `STORE_PICKUP`);
  checkout still offers `PICKUP` and `DELIVERY`.

END OF DOCUMENT.