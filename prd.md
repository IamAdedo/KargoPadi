# Product Requirements Document (PRD): White-Label China Cross-Border Shopping Agent Platform

**Version:** 1.0  
**Date:** December 15, 2026  
**Architecture Stack:** Next.js (Storefront) + Node.js / NestJS (Backend) + PostgreSQL + Redis + Hybrid Scraper & Fulfillment APIs  

---

## 1. Executive Summary & Product Vision

### 1.1 Product Overview
A localized, white-label cross-border e-commerce shopping agent platform that allows customers (initially targeting Nigeria with NGN local payment rails) to source, purchase, inspect, consolidate, and ship products from major Chinese marketplaces (**Taobao**, **Tmall**, and **1688**) without the platform operator maintaining a physical warehouse or procurement team in China.

### 1.2 Core Value Proposition
* **For End Customers:** Paste any Chinese marketplace link, view translated product details and SKU options, pay seamlessly in local currency (NGN), review high-resolution Quality Control (QC) warehouse inspection photos before international dispatch, consolidate multiple items into a single parcel to reduce freight costs, and track end-to-end delivery.
* **For Platform Operator (Admin):** Monetize cross-border commerce via configurable FX spreads, service commissions, and shipping margins while delegating physical purchasing, warehousing, quality inspection, and international freight to an upstream API-first China Fulfillment Partner.

### 1.3 Hybrid Architectural Strategy
1. **Storefront Layer:** Adapted from `hiobuy/open-source-store` (Next.js / React) to deliver a familiar, responsive agent shopping experience.
2. **Product Discovery & Parsing Layer:** Hybrid pipeline combining commercial Scraper APIs (TMAPI / OneBound / RapidAPI) with a Playwright persistent-session fallback (inspired by `taobao-1688-agent-tools` and `1688-cli`) and Redis caching for fast, resilient link resolution.
3. **Orchestration & Ledger Layer (NestJS):** Custom Node.js + NestJS backend handling user wallets, NGN FX pricing, Paystack/Flutterwave webhooks, QC photo white-labeling (Cloudflare R2 / AWS S3), and support ticket routing.
4. **Fulfillment & Logistics Layer:** Upstream REST API integration with an API-first China Fulfillment Agent (e.g., HioBuy / SRCbuy API) for RMB seller procurement, warehouse intake, QC media upload, and international parcel dispatch.

---

## 2. Target Audience & User Personas

| Persona | Description | Primary Goals |
| :--- | :--- | :--- |
| **Retail Shopper** | Individual consumer buying clothing, accessories, gadgets, home goods, or lifestyle items from Taobao/Tmall. | Easy English browsing, transparent Naira pricing, safe payment via bank transfer/card, visual QC verification before international shipping. |
| **Small Business / Reseller** | Merchant sourcing bulk inventory or multi-SKU orders from 1688 wholesale suppliers. | Accurate MOQ and tiered wholesale pricing, parcel consolidation across multiple suppliers, predictable freight rates per kg, reliable customs clearance. |
| **Platform Admin** | Business owner managing the storefront, margins, customer support, and upstream partner settlement. | Dynamic FX and commission controls, zero-leakage white-labeling of QC photos and tracking, automated order forwarding, unified support desk. |

---

## 3. System Architecture & Data Flow

```text
+-----------------------------------------------------------------------+
|                     CLIENT LAYER (Next.js Web / PWA)                  |
|  - Link Parser & Search UI   - NGN Cart & Wallet   - QC & Parcel Hub  |
+-----------------------------------+-----------------------------------+
                                    | HTTPS / REST
                                    v
+-----------------------------------------------------------------------+
|                   ORCHESTRATION LAYER (NestJS Backend)                |
|                                                                       |
|  +-----------------------+   +-------------------------------------+  |
|  |   Scraper Module      |   |   Pricing, FX & Ledger Module       |  |
|  | - URL & Short-link    |   | - RMB -> NGN Rate + Spread          |  |
|  | - Redis Cache (6h)    |   | - Service Commission Engine         |
|  | - API -> Playwright   |   | - Atomic PostgreSQL Wallet Ledger   |
|  +-----------+-----------+   +------------------+------------------+  |
|              |                                  |                     |
|  +-----------v-----------+   +------------------v------------------+  |
|  |   Storage & Media     |   |   Payments & Webhooks               |  |
|  | - R2/S3 QC Mirroring  |   | - Paystack / Flutterwave Checkout   |  |
|  | - Domain Stripping    |   | - Idempotent Signature Verification |  |
|  +-----------------------+   +------------------+------------------+  |
+-------------------------------------------------|---------------------+
                                                  | REST API / Webhooks
                    +-----------------------------+-----------------------------+
                    v                                                           v
+---------------------------------------+                   +---------------------------------------+
|      DATA & SCRAPER PROVIDERS         |                   |   UPSTREAM CHINA FULFILLMENT API      |
| - Taobao / Tmall / 1688 Scraper API   |                   | - Automated RMB Seller Purchasing     |
| - Translation API (DeepL / Google)    |                   | - China Warehouse Intake & Weighing   |
| - Playwright Persistent Browser Pool  |                   | - QC Photo/Video Generation           |
+---------------------------------------+                   | - Parcel Consolidation & Int'l Freight|
                                                            +---------------------------------------+
```

---

## 4. Functional Requirements

### 4.1 Module 1: Link Resolution, Search & Product Parsing
* **FR-1.1 Universal Input Parsing:** Support direct URLs (`item.taobao.com`, `detail.tmall.com`, `detail.1688.com`) as well as mobile share snippets containing short links (`m.tb.cn`, `qr.1688.com`) by resolving HTTP redirects automatically.
* **FR-1.2 Structured SKU Extraction:** Extract product title, gallery images, SKU variant matrices (color, size, material, bundle), real-time stock per SKU, minimum order quantity (MOQ), tiered pricing (for 1688), and China domestic shipping fees.
* **FR-1.3 Automated Translation & Caching:** Translate Chinese product titles and SKU attributes into English and cache normalized JSON payloads in Redis for 6 hours to minimize external API costs and improve response latency (<300ms for cached items).
* **FR-1.4 Scraper Resilience & Fallback Chain:**
  1. Check Redis cache.
  2. Query primary commercial Scraper API (TMAPI / OneBound).
  3. On API timeout or rate-limit error, trigger internal Playwright persistent-session worker.
  4. On total extraction failure, present a **Manual Order Submission Form** so customers can still submit the link and variant details for human verification.
* **FR-1.5 Shipping Category Tagging:** Automatically classify items by logistics profile (Standard General Cargo vs. Special Cargo such as liquids, powders, magnetic items, or built-in electronics) to enforce accurate shipping line eligibility at checkout.

### 4.2 Module 2: Pricing Engine & Two-Stage Checkout
* **FR-2.1 Two-Stage Payment Model:**
  * **Stage 1 (Product Procurement):** Covers item cost, China domestic delivery, platform commission, and local payment gateway fees.
  * **Stage 2 (International Freight):** Calculated and paid after items reach the China warehouse and actual weight/dimensions are measured.
* **FR-2.2 Dynamic Pricing Formula (Stage 1):**
  ```text
  Base_RMB      = (Unit_Price_RMB * Quantity) + Domestic_Shipping_RMB
  Effective_FX  = Base_RMB_to_NGN_Rate * (1 + FX_Spread_Percentage)
  Subtotal_NGN  = Base_RMB * Effective_FX
  Commission    = MAX(Subtotal_NGN * Commission_Rate, Minimum_Fee_NGN)
  Total_NGN     = CEIL(Subtotal_NGN + Commission)
  ```
* **FR-2.3 Rate Lock Window:** Lock the quoted NGN exchange rate on pending carts/orders for 30 minutes to protect users during checkout while shielding the platform from prolonged currency volatility.

### 4.3 Module 3: Local Payments & Wallet Ledger
* **FR-3.1 NGN Wallet System:** Users can fund an internal NGN wallet via bank transfer, USSD, or card, or pay directly per order.
* **FR-3.2 Payment Gateway Integration:** Integrate **Paystack** and **Flutterwave** with HMAC-SHA512 webhook signature verification and strict idempotency keys (`reference`) to prevent duplicate wallet credits or double orders.
* **FR-3.3 Refund & Adjustment Ledger:** Support automated wallet refunds when items are out of stock, sellers cancel orders, or actual China domestic shipping costs are lower than estimated.

### 4.4 Module 4: Automated Fulfillment & Warehouse QC
* **FR-4.1 Automated Order Dispatch:** Immediately upon Stage 1 payment confirmation, submit a `POST` request to the upstream Fulfillment Partner API containing external order reference, marketplace platform, item ID, SKU ID, quantity, and standardized inspection instructions.
* **FR-4.2 Order Lifecycle State Machine:**
  `PENDING_PAYMENT` -> `PAID_QUEUED` -> `PURCHASED_FROM_SELLER` -> `SHIPPED_TO_WAREHOUSE` -> `IN_WAREHOUSE` -> `QC_READY` -> `CONSOLIDATED` -> `IN_TRANSIT` -> `DELIVERED` (plus `CANCELLED` / `REFUNDED`).
* **FR-4.3 White-Labeled QC Media Mirroring:** When the Fulfillment Partner fires a QC webhook or polling update, download all inspection photos/videos and upload them to the platform's own Cloudflare R2 / AWS S3 bucket. Strip all upstream agent URLs, logos, and metadata before displaying them in the user dashboard.
* **FR-4.4 Return / Exchange Window:** Provide a 72-hour window after `QC_READY` status for users to request a return or exchange if inspection photos reveal defects, wrong size, or wrong color.

### 4.5 Module 5: Parcel Consolidation & International Shipping
* **FR-5.1 Virtual Warehouse Locker:** Display all `QC_READY` items in the user's locker along with individual weights (grams), dimensions (`L x W x H` cm), and free storage countdown (e.g., 60 days free storage).
* **FR-5.2 Multi-Item Consolidation:** Allow users to select multiple items across different orders/suppliers and submit a consolidation request to pack them into a single export box (with optional packaging removal to reduce volumetric weight).
* **FR-5.3 Shipping Line & Rate Calculator:** Calculate international freight based on `MAX(Actual_Weight, Volumetric_Weight)` where `Volumetric_Weight = (L * W * H) / 6000` (for air cargo), filtered by eligible shipping lines (Express Air, Economy Air, Special Cargo Air, Sea Freight).
* **FR-5.4 End-to-End Tracking:** Sync tracking milestones from China warehouse dispatch through export customs, international transit, destination customs clearance, and local last-mile delivery.

### 4.6 Module 6: Unified White-Label Support Desk
* **FR-6.1 Order-Linked Ticketing:** Allow users to open support threads directly from any Order or Parcel detail page.
* **FR-6.2 Upstream Message Relay:** Admin agents view customer tickets alongside the corresponding upstream Partner Order ID and relay inquiries to the China warehouse team without exposing the third-party agent to the end customer.

### 4.7 Module 7: Admin Control Panel
* **FR-7.1 Financial Controls:** Real-time configuration of `RMB_TO_NGN_RATE`, `FX_SPREAD_%`, `COMMISSION_%`, and minimum service fees.
* **FR-7.2 Shipping Tariff Manager:** Configure per-kg shipping tiers, minimum chargeable weights, volumetric divisors, and cargo surcharges by destination zone.
* **FR-7.3 Upstream Partner Float Monitor:** Track available RMB/USD balance with the China Fulfillment Partner and trigger low-balance alerts before automated order submission stalls.

---

## 5. Non-Functional Requirements

* **Security & Compliance:**
  * Enforce HTTPS/TLS 1.3 across all endpoints.
  * Verify cryptographic webhook signatures for Paystack, Flutterwave, and Fulfillment Partner callbacks.
  * Implement role-based access control (RBAC) separating `CUSTOMER`, `SUPPORT_AGENT`, and `SUPER_ADMIN`.
  * Maintain an immutable double-entry style transaction log for all wallet credits, debits, and refunds.
* **Performance & Scalability:**
  * Cached product link lookups must resolve in `< 300ms`; uncached scraper lookups in `< 4s`.
  * Offload image mirroring, translation batching, and webhook retries to **BullMQ** background workers backed by Redis.
* **Reliability:**
  * Implement exponential backoff retries (up to 5 attempts) for upstream Fulfillment API order submissions so temporary network blips never drop paid customer orders.

---

## 6. Database Schema Specification (PostgreSQL / Prisma)

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `users` | `id`, `email`, `phone`, `password_hash`, `role`, `wallet_ngn`, `created_at` | Customer and admin accounts with NGN wallet balance. |
| `orders` | `id`, `user_id`, `platform`, `source_url`, `external_item_id`, `title_en`, `sku_id`, `sku_name`, `qty`, `rmb_unit_price`, `rmb_domestic_ship`, `fx_rate`, `commission_ngn`, `total_ngn`, `cargo_type`, `partner_order_id`, `status` | Tracks individual marketplace item orders from Stage 1 payment through warehouse intake. |
| `warehouse_items` | `id`, `order_id`, `parcel_id`, `weight_grams`, `dimensions_cm`, `qc_media_urls`, `storage_expires_at`, `inspected_at` | Stores physical warehouse inspection metrics and white-labeled QC assets. |
| `parcels` | `id`, `user_id`, `shipping_line`, `chargeable_weight_g`, `shipping_fee_ngn`, `delivery_address_json`, `partner_parcel_id`, `tracking_number`, `status` | Consolidated international shipments created during Stage 2 checkout. |
| `transactions` | `id`, `user_id`, `type`, `amount_ngn`, `reference`, `gateway`, `metadata_json`, `status`, `created_at` | Auditable financial ledger for deposits, order payments, shipping payments, and refunds. |
| `support_tickets` | `id`, `user_id`, `order_id`, `parcel_id`, `subject`, `status`, `created_at` | Customer support threads linked to specific orders or parcels. |
| `ticket_messages` | `id`, `ticket_id`, `sender_role`, `body`, `attachments`, `created_at` | Individual messages within a support ticket. |
| `system_settings` | `key`, `value`, `updated_by`, `updated_at` | Dynamic runtime config for FX rates, commission percentages, and shipping tariffs. |

---

## 7. Core REST API Endpoints (NestJS)

### Public & Product Discovery
* `POST /api/v1/products/parse` — Accepts `{ url: string }`, resolves short links, returns normalized English product & SKU payload with NGN pricing.
* `GET /api/v1/products/search` — Keyword search across supported Chinese marketplaces with pagination.

### Orders & Warehouse Locker
* `POST /api/v1/orders/quote` — Calculates locked Stage 1 NGN total for selected SKUs and quantities.
* `POST /api/v1/orders` — Creates pending order(s) and initializes wallet debit or Paystack/Flutterwave checkout.
* `GET /api/v1/orders` — Lists user orders with status timeline and white-labeled QC media.
* `POST /api/v1/orders/:id/after-sales` — Submits a return/exchange request within the 72-hour QC window.

### Parcels & Shipping
* `POST /api/v1/parcels/estimate` — Calculates Stage 2 international freight options for selected `warehouse_item` IDs.
* `POST /api/v1/parcels` — Consolidates selected warehouse items into a parcel and initiates Stage 2 payment.
* `GET /api/v1/parcels/:id/tracking` — Returns live international and local tracking events.

### Webhooks (Internal / Partner)
* `POST /api/v1/webhooks/paystack` — Verifies signature and processes Stage 1, Stage 2, or wallet funding events.
* `POST /api/v1/webhooks/flutterwave` — Alternative NGN payment gateway webhook handler.
* `POST /api/v1/webhooks/fulfillment` — Receives status transitions, warehouse weights, QC URLs, and international waybill numbers from the China Fulfillment Partner.

---

## 8. Edge Cases & Risk Mitigation

1. **1688 Minimum Order Quantities (MOQ) & Tiered Pricing:**
   * *Mitigation:* Enforce `min_order_qty` validation in the frontend cart and dynamically recalculate unit RMB price when quantity crosses wholesale tier thresholds.
2. **Seller Price Increases or Out-of-Stock After Payment:**
   * *Mitigation:* If the upstream partner flags a price discrepancy (`> 5%`), pause the order in `ACTION_REQUIRED` status and prompt the user to pay the NGN difference from their wallet or cancel for an instant full refund.
3. **Scraper Anti-Bot Blocks:**
   * *Mitigation:* Combine Redis caching, rotating residential proxies on the Playwright fallback worker, and a manual order form fallback so revenue is never blocked by upstream DOM changes.
4. **Upstream Partner Float Depletion:**
   * *Mitigation:* Track estimated RMB commitments per paid order in NestJS and trigger automated email/Slack alerts when the partner account balance drops below a configurable threshold.

---

## 9. Phased Delivery Roadmap

* **Phase 1: Foundation & MVP (Weeks 1–3)**
  * Fork `hiobuy/open-source-store` UI and connect to new NestJS API gateway.
  * Implement Link Parser (Scraper API + Redis cache + translation).
  * Build NGN Pricing Engine, User Wallet, and Paystack Stage 1 Checkout.
  * Implement Admin FX/Commission settings panel.
* **Phase 2: Fulfillment Automation & QC (Weeks 4–6)**
  * Integrate upstream Fulfillment Partner REST API for automated order placement.
  * Build BullMQ worker to mirror QC photos/videos to Cloudflare R2 / AWS S3.
  * Build Warehouse Locker UI and 72-hour Return/Exchange workflow.
* **Phase 3: Consolidation, Logistics & Support (Weeks 7–9)**
  * Implement Multi-Item Parcel Consolidation and Stage 2 Shipping Calculator.
  * Integrate live tracking sync and Unified White-Label Support Ticket system.
  * Add Playwright persistent-session fallback scraper for high-availability link parsing.
* **Phase 4: Scale & Optimization (Weeks 10–12)**
  * Add Flutterwave secondary payment rail and virtual bank accounts for instant wallet top-ups.
  * Launch referral/affiliate rewards program for users.
  * Performance tuning, load testing, and automated reconciliation reports.
