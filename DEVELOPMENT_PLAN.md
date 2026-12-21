# KrishiHaat Development Plan

Last updated: 2026-12-21

## Current Status

### Completed

- Independent Next.js 16 frontend (`krishihaat-client`) and Express 5 + MongoDB backend (`krishihaat-server`).
- Secure buyer/operator registration, Google OAuth wiring, email/password login, sessions, logout, Better Auth JWT (EdDSA/JWKS) and role-based dashboards.
- Operator profile management, admin user listing, operator verification and admin oversight tables.
- Crop inventory CRUD, public catalog filtering/search, pre-orders with atomic stock reservation and lifecycle transitions.
- Harvest batches with FIFO allocation, expiry handling and restore-on-cancel.
- SSLCommerz online payment initiation and validated success/fail/cancel/IPN callbacks.
- Gemini AI harvest advisory and product description generation (operator-only, rate limited).
- Main Part additions: five business collections (`users`, `crops`, `batches`, `orders`, `payments`), public `/crops` and `/crops/[id]` pages, operator batch management UI, AI description generator, validated payment records with admin refund workflow and `refund_pending` status, batch-to-crop stock/availability propagation, MongoDB aggregation stats endpoints plus admin dashboard charts, toast notifications, motion animations, responsive layouts, 9-per-page pagination and seed/migration scripts.
- Production configuration validation and derivation: normalized `CLIENT_URL`/`BETTER_AUTH_URL`, HTTPS enforcement for non-localhost production URLs, paired optional credentials, JWT issuer/audience, Better Auth/CORS `TRUSTED_ORIGINS`, Google callback URL, SSLCommerz callback URLs and buyer payment redirect URL.
- Personalized profile and AI assistant upgrade: optional registration photo preview/upload, protected `/dashboard/profile` studio with cover banner, editable personal/farm details, secure Cloudinary upload validation, four original SVG avatar presets, explicit assistant preference stored on `users`, synced navbar/dashboard avatars, and a reduced-motion-aware floating assistant with three selectable identities, live harvest-data context, loading/error/retry states and no photo/gender inference.
- Automated suites: config (20), auth (43), products (13), orders (13), security (2), Phase 7 (22), profile/assistant (16), Main Part (11) = 140 tests.

### Pending Credentials / Decisions

1. **Assignment requirements document**: `ASSIGNMENT.md` is absent from the workspace and both repositories. This audit therefore uses the checklist below and the existing Main Part (50 marks) / Challenge Part (10 marks) summary; exact rubric wording remains unverified.
2. **SSLCommerz**: both sandbox credentials are loaded and `SSLCOMMERZ_SANDBOX=true`. A synthetic BDT 10 session was accepted by the sandbox. Success/failure/cancel/IPN were verified with mocked sandbox responses only; real provider callbacks remain unverified.
3. **Gemini API**: `GEMINI_API_KEY` is absent, so live responses are unavailable. Google's current Additional Terms require API users to be 18+ and prohibit API clients directed to, or likely to be accessed by, under-18s. The broad KrishiHaat audience and AI use need a compliant product/provider decision before live Gemini use; do not describe mock tests as live integration.
4. **Cloudinary live upload**: backend Cloudinary variables are configured, and the server-controlled upload flow is enabled. A live 1×1 PNG upload attempt failed with the integration's sanitized failure response; check the Cloudinary preset permissions and account availability before treating live uploads as verified. No credentials were printed or added to source control.
5. **Google OAuth**: both provider credentials are loaded and the callback is configured. OAuth initiation/configuration is implemented; an end-to-end Google callback/session run remains unverified.
6. **Admin provisioning**: seed creates demo admin `seed.admin@krishihaat.test` only for local verification. Production admins must be provisioned operationally; public registration never grants admin or verified status.
7. **Legacy collection cleanup**: `npm run migrate:collections` copied legacy `products` and `harvest_batches` documents into `crops` and `batches` while preserving source collections. Run `npm run migrate:collections -- --cleanup-legacy` after verifying the copy if legacy collection names must be removed.
8. **Production cookie/domain strategy**: configuration now supports normalized trusted origins/CORS for separate production domains, but decide operationally between proxying `/api/auth` through the frontend domain or HTTPS cross-site cookies with `SameSite=None; Secure`.
9. **Refund gateway reconciliation**: cancelling a paid order moves the order and payment record to `refund_pending`; an admin marking the refund completed sets `refunded`. Actual SSLCommerz refund processing remains an operational/manual step.

## Phase 2 Authentication

- [x] Buyer and operator registration verification.
- [x] Validation and privilege-escalation tests.
- [x] Email/password login, sessions and logout.
- [x] JWT issuance, JWKS verification and role-based authorization.
- [x] Protected buyer, operator and admin dashboard routes.
- [ ] Google OAuth end-to-end verification (credentials are configured; live provider callback/session remains unverified).

## Phase 3 Operator Verification And Admin Tools

- [x] Admin approval/revocation workflow for operator verification (`isVerified`).
- [x] Admin user/operator listing, filters and dashboard table.
- [x] Operator profile management with role/verification injection protection.
- [x] Role changes remain an operational database action.

## Phase 4 Core Marketplace Domain

- [x] Crop model, validation, operator inventory CRUD and catalog filters.
- [x] Buyer harvest browsing, product details and inventory management.
- [x] Image handling: product images use validated external http(s) URLs (maximum 5); profile photos use the separate optional Cloudinary upload flow.

## Phase 5 Pre-Orders And Order Lifecycle

- [x] Buyer pre-order creation and order history.
- [x] Operator incoming order management and admin oversight/cancellation.
- [x] Atomic stock reservation, overselling prevention and restore-on-cancel.
- [x] Status flow `pending -> confirmed -> delivered`; cancellation rules enforced.

## Phase 6 Quality And Delivery

- [x] Integration tests for authorization boundaries and business rules.
- [x] Loading, empty, error and not-found states.
- [x] Security headers, body limits, rate limiting and production builds.
- [x] README and deployment documentation.

## Phase 7 Payments, AI And Harvest Batches

- [x] SSLCommerz session creation, validation API checks and callbacks.
- [x] Order payment status tracking and buyer Pay Now flow.
- [x] Gemini harvest advisory and product description generation with rate limiting.
- [x] Harvest batch model, validation and CRUD under `/api/products/:productId/batches`.
- [x] FIFO batch allocation, expiry exclusion and cancellation restore.
- [x] SSLCommerz sandbox credentials verified and synthetic session initiated; callback lifecycle covered with mocked sandbox responses.
- [ ] SSLCommerz success/failure/cancel/IPN callback verification against actual sandbox responses.
- [ ] Gemini live response check (blocked by missing key and the documented under-18 API-client restriction).

## Main Part (50 marks) Requirements Checklist

- [x] Exactly five business collections are used by models: `users`, `crops`, `batches`, `orders`, `payments`.
- [x] Public crop listing page with search/district/category/availability filters and details page.
- [x] Operator dashboard crop CRUD, batch create/update/delete UI and AI description generator.
- [x] Buyer pre-order and order history remain functional with online payment support.
- [x] Validated SSLCommerz callbacks, idempotent payment transitions and atomic stock reduction.
- [x] Payment records collection, admin payments table, `refund_pending` on cancellation and admin refund completion.
- [x] Batch expiry/status propagation to crop stock and availability; deletion rules preserved.
- [x] MongoDB aggregation stats endpoints (`GET /api/stats/public`, `GET /api/stats/admin`) and admin dashboard charts.
- [x] Server-side search, filters, sorting (newest, oldest, price, name) and pagination at 9 per page on crops; URL-based filters and sort on `/crops`.
- [x] Toasts, motion animations, responsive layouts and seed/migration scripts.

## Challenge Part (10 marks) Requirements

- [x] Responsive modern UI using the existing forest-green design language.
- [x] Search/filter/sort URL state, pagination and accessible empty/error states.
- [x] Role-guarded admin analytics and refund workflow.
- [x] Operator batch management and AI-assisted product listing UI.
- [ ] Actual SSLCommerz callback verification in sandbox (session initiation succeeded; callbacks currently mock-tested).
- [ ] Gemini live verification (missing key; age/eligible-audience compliance unresolved).

## Profile And AI Assistant Upgrade

- [x] Optional registration photo upload with local preview (JPEG/PNG/WebP, max 3 MB).
- [x] Server-side Cloudinary unsigned upload with magic-byte validation, secure URL verification, pairing guard and `503` when unconfigured.
- [x] Operator crop image uploads through the backend with operator authentication, JPEG/PNG/WebP and 3 MB checks, plus per-IP rate limiting.
- [x] Stored profile photo and explicit `assistantPreference` on existing `users` collection; no new collections.
- [x] Protected `/dashboard/profile` studio with cover banner, avatar preview, four original SVG presets, editable personal/farm details and account/session settings.
- [x] Synced avatars in the public navbar and dashboard header with initials fallback.
- [x] Floating assistant with Krishi Bhai, Krishi Apu and Krishi Bot, selectable identity, suggested prompts, live harvest context, chat history, loading dots, errors and retry.
- [x] Privacy constraints: assistant never receives profile photos and must not infer gender/traits; crop descriptions treated as untrusted data.
- [x] Motion animations with reduced-motion support and responsive layouts.
- [ ] Live Cloudinary upload check (configured credentials were present, but the live upload attempt failed; check preset permissions/account availability).
- [ ] Live Gemini assistant reply check (missing key and age/eligible-audience compliance unresolved).

## Phase 2 Premium UI Upgrade

- [x] Forest, harvest and cream design tokens, corrected typography variables, premium shadows and motion utilities with reduced-motion support.
- [x] Original SVG farming illustrations and shared harvest cards using existing product image loading and fallback behavior.
- [x] Responsive public homepage, harvest catalog and harvest details pages using real APIs and preserved filters, pagination and pre-order behavior.
- [x] Dark forest sidebar dashboard shell with role-aware navigation, mobile drawer and preserved authentication/logout flows.
- [x] Redesigned Buyer, Operator and Admin dashboards with real overview data, chart summaries, skeleton loading, retryable error and empty states.
- [x] Restyled product, batch, order, payment, user, AI advisory and profile components without changing backend contracts or database records.
- [x] Route-level loading skeletons, global error page and not-found page aligned with the new design language.
- [x] Client verification passed: `npm run lint`, `npx tsc --noEmit`, `npm run build` and public route smoke checks (`/`, `/crops`, unknown route `404`).

## Verification Checklist

- Frontend: `npm run lint`, `npx tsc --noEmit`, `npm run build`.
- Backend: `npm run typecheck`, `npm test`, `npm run build` (140 test cases in current suites; mock-based SSLCommerz callback tests are not live provider callback evidence).
- Do not stage secrets, `node_modules`, `.next`, `dist` or logs.
- Do not push to remotes without explicit approval.

## Final Assignment Compliance Audit (2026-12-21)

This is a provisional audit against the repository checklist because the requested `ASSIGNMENT.md` is not present.

| Area | Status | Evidence / limitation |
| --- | --- | --- |
| Public pages and crop catalogue | Completed | Home, crop listing/details, search/filter/pagination, API-backed data and responsive states are implemented. |
| Buyer dashboard, pre-orders and order history | Completed | Authenticated order flows and stock reservation/restore tests pass. |
| Operator dashboard, crop CRUD and harvest batches | Completed | Batch allocation, expiry propagation and cancellation restore tests pass. |
| Admin dashboard, user/payment oversight | Completed | Role guards, stats, payment history and refund workflow are covered by tests. |
| Email/password authentication and profiles | Completed | Better Auth sessions/JWT, role guards and profile updates are covered by integration tests. |
| Google OAuth | Partially completed | Credentials and callback configuration are present; live Google callback/session completion was not performed in this audit. |
| SSLCommerz | Partially completed | Sandbox credentials and mode verified; a synthetic sandbox session succeeded. Callback outcomes were mock-tested, not received from SSLCommerz. |
| Gemini AI | Externally blocked | Backend/UI integration exists, but no API key is loaded and Google's current age terms disallow use in clients directed to or likely accessed by under-18s. |
| Cloudinary profile photo uploads | Partially verified | Server-side upload and validation tests pass; a live upload attempt failed with a sanitized provider error. |
| Responsive layout and dark mode | Completed | Prior lint, typecheck, build and route checks are recorded; current audit reruns frontend checks. |
| Exact assignment rubric | Missing | Original `ASSIGNMENT.md` is absent from the workspace, so exact wording cannot be matched; this audit is provisional. |

No known unblocked critical feature gap was found in the documented checklist. The external and rubric blockers above remain explicit rather than being represented as completed integrations.
