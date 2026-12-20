# KrishiHaat Backend Guide

## Stack

- Express.js 5, TypeScript, MongoDB Atlas, Mongoose and Better Auth.
- Zod validation for registration.
- Better Auth JWT plugin (EdDSA/JWKS) for API authentication.
- `jose` for server-side JWT verification.

## Commands

- `npm run dev` - start the API with `tsx watch`.
- `npm run typecheck` - run TypeScript typecheck.
- `npm run build` - build with `tsup`.
- `npm test` - run the configuration, authentication, product, order, security, Phase 7, profile/assistant and Main Part integration suites.
- `npm run test:config` - run production configuration, CORS, trusted-origin and callback URL tests.
- `npm run test:profile` - run profile photo, assistant preference and assistant context/guard tests.
- `npm run test:products` - run the product marketplace integration suite.
- `npm run test:orders` - run the pre-order and order lifecycle integration suite.
- `npm run test:security` - run security header and auth rate limit tests.
- `npm run test:phase7` - run Phase 7 batch, payment and AI integration tests.
- `npm run test:main` - run Main Part payment/refund, stats, batch and pagination tests.
- `npm run seed` - idempotently seed demo users, crops, batches, orders and payments (never deletes records).
- `npm run migrate:collections` - copy/rename legacy `products` and `harvest_batches` into `crops` and `batches` without deleting data; pass `--cleanup-legacy` after verifying the copy.
- `npm run test:users` - run the legacy user verification script.

Run typecheck, tests and build after backend changes. Never claim a test passed
without executing it.

## Environment

- Copy `.env.example` to `.env` when setting up the project.
- Required variables: `PORT`, `CLIENT_URL` (required in production), `MONGODB_URI`, `BETTER_AUTH_SECRET` (minimum 32 characters), `BETTER_AUTH_URL`.
- Optional `TRUSTED_ORIGINS` is a comma-separated list of additional browser origins for Better Auth and CORS; `CLIENT_URL` and `BETTER_AUTH_URL` origins are always trusted. URLs are normalized without trailing slashes; non-localhost URLs must use HTTPS in production.
- Optional Google OAuth variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Google OAuth is enabled only when both are set; setting only one is a configuration error.
- Google OAuth authorized redirect URI: `${BETTER_AUTH_URL}/api/auth/callback/google`.
- Optional SSLCommerz variables: `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX` (default `true`). Payments are enabled only when store id and password are set; setting only one is a configuration error.
- Optional Gemini variables: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.0-flash`). AI endpoints return `503` when no key is set.
- Optional profile photo hosting variables: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_UPLOAD_PRESET` (unsigned preset for folder `krishihaat/profile-photos`). Both must be set as a pair; `/api/users/avatar` returns `503` when absent.
- Never commit `.env` or expose credentials/tokens in logs or responses. All gateway, Cloudinary and Gemini calls must stay server-side.
- SSLCommerz callbacks use `${BETTER_AUTH_URL}/api/payments/sslcommerz/{success,fail,cancel,ipn}`.

## Architecture

- `src/config` centralizes validated environment configuration, database connection and Better Auth setup.
- `src/modules/user` contains the user model, interface, validation, Better Auth registration hooks, profile update, public profile photo upload, admin listing and operator verification controllers.
- `src/modules/auth` contains JWT authentication and role authorization middleware.
- `src/modules/product` contains the crop model (collection `crops`), validation, CRUD and catalog controllers.
- `src/modules/order` contains the pre-order model, validation, stock reservation, batch allocation, payment status, status transitions and oversight controllers.
- `src/modules/harvest-batch` contains the batch model (collection `batches`), validation, CRUD, FIFO allocation/restore, expiry synchronization and crop stock propagation services.
- `src/modules/payment` contains the payment record model (collection `payments`), lifecycles/refund helpers, SSLCommerz session/validation services and payment initiation/callback/admin controllers.
- `src/modules/ai` contains Gemini advisory, product description and personalized assistant services/controllers. `src/constants/assistants.ts` defines the selectable assistant identities.
- `src/modules/stats` contains public and admin MongoDB aggregation endpoints.
- `src/modules/dashboard` contains protected role-based dashboard endpoints.
- `src/middlewares` contains JSON 404/error handlers, security headers and the in-memory rate limiter.
- `src/routes` mounts `/api/health`, `/api/users`, `/api/products` (including `/:productId/batches`), `/api/orders`, `/api/payments`, `/api/stats`, `/api/ai` and `/api/dashboard`.
- Business collections are exactly `users`, `crops`, `batches`, `orders` and `payments`.
- Better Auth routes are mounted at `/api/auth/*`.

## Authentication And Authorization

- Better Auth email/password and Google OAuth create users through `/api/auth/*`.
- Registration hooks validate sign-up input and strip privileged fields. Optional `image` (HTTPS URL from the avatar upload endpoint) and `assistantPreference` (`krishi_bhai` default, `krishi_apu` or `krishi_bot`) are accepted.
- Public registration can only create `user` (buyer) or unverified `operator` accounts.
- `role` and `isVerified` are never accepted from public request bodies as trusted input.
- JWT tokens are issued at `/api/auth/token` from an authenticated session and verified via JWKS at `/api/auth/jwks`.
- Protected endpoints require `Authorization: Bearer <token>`.
- Role checks: `user` -> `/api/dashboard/buyer`, `operator` -> `/api/dashboard/operator`, `admin` -> `/api/dashboard/admin`.
- `PATCH /api/users/me` accepts only `name`, `phone`, `district`, `address`, `farmName`, `image` (HTTPS URL, approved `/avatars/*.svg` preset or `null`) and `assistantPreference`; unknown fields such as `role` and `isVerified` are rejected.
- `POST /api/users/avatar` is a public raw image upload (JPEG/PNG/WebP, max 3 MB, magic-byte and Cloudinary URL verification), rate limited to 20 requests per 15 minutes per IP and mounted before authenticated `/api/users` routes.
- `GET /api/users` and `PATCH /api/users/:id/verify` are admin-only. Verification applies only to `operator` accounts; role changes remain an operational database action.
- Admin accounts must be provisioned operationally, never through public registration.
- Product catalog reads (`GET /api/products`, `GET /api/products/:id`) are public. `GET /api/products/mine`, create, update and delete require an operator JWT and ownership is enforced for mutations.
- Products use validated external http(s) image URLs (maximum 5); product inventory does not use file uploads. Profile photos use the separate optional Cloudinary flow.
- Orders snapshot `unitPrice` at creation and use cash on delivery. Creating an order atomically checks `isAvailable` and `quantityAvailable >= quantity` and reserves stock; cancellation restores stock exactly once.
- Status flow: `pending -> confirmed -> delivered`, with cancellation allowed from `pending` (buyer owner, assigned operator or admin) and from `confirmed` (admin only). Terminal statuses cannot change.
- Buyers can only create and list their own orders; operators can only manage orders assigned to them; admins can list/filter all orders and cancel pending/confirmed orders.
- Products with existing orders cannot be deleted; operators should mark them unavailable instead.
- Harvest batches are created by the product owner. Adding, expiring or deleting batches synchronizes crop stock and availability (`syncCropFromBatches`, `synchronizeBatches`); orders allocate active, non-expired batches FIFO and cancellation restores batch stock. Reserved or consumed batches cannot be deleted.
- SSLCommerz orders start with `paymentStatus: pending`; only the buyer owner can initiate payment. Success/IPN callbacks must validate via the SSLCommerz validation API, match the transaction id and amount, and mark orders and payment records paid idempotently. COD orders use `not_required`.
- Cancelling a paid online order sets the order and payment record to `refund_pending`; admin-only `GET /api/payments` lists payment records and `PATCH /api/payments/:id/refund` completes refunds (`refunded`). `GET /api/stats/public` is public and `GET /api/stats/admin` is admin-only; both rely on MongoDB aggregations.
- Admin and catalog list endpoints default to 9 items per page (`page`, `limit`).
- AI advisory and product-description endpoints are operator-only; `POST /api/ai/assistant` requires any authenticated user. All AI routes are rate limited (30 per 15 minutes per IP and route) and require a server-side Gemini key. The assistant receives live available crop context plus validated conversation history, and its system prompt forbids inferring gender or personal traits from photos/names and treats crop descriptions as untrusted data. Never return API keys or raw upstream errors to clients.
- `src/app.ts` sets security headers, disables `X-Powered-By`, limits JSON/urlencoded bodies to `1mb` and rate limits `/api/auth/sign-in/*` and `/api/auth/sign-up/*` (configured by `AUTH_RATE_LIMIT_MAX` and `AUTH_RATE_LIMIT_WINDOW_MS`, default 30 per 15 minutes). The limiter is per-process; use upstream rate limiting for multi-instance deployments.
- `src/config/index.ts` validates and normalizes URLs, requires `CLIENT_URL` and HTTPS for non-localhost URLs when `NODE_ENV=production`, pairs optional credentials, and derives JWT issuer/audience, trusted origins and Google/SSLCommerz callback URLs.

## Testing Notes

- `npm test` starts the API on an available local port against the configured MongoDB database.
- Tests create uniquely named `phase2.test.*@example.com` records and do not delete database records; cleanup must respect the project rule against deleting existing records.
- Tests cover buyer/operator registration, validation failures, duplicate emails, privilege escalation prevention, login, sessions, JWT issuance and claims, Google OAuth authorization URL wiring, invalid tokens, role restrictions, profile updates, admin user listing/filtering, operator verification/revocation, logout and admin authorization (43 tests), plus product CRUD, validation, catalog filters and ownership security (12 tests), plus order creation, atomic stock reservation, concurrent overselling prevention, ownership access, status transitions, cancellation restores and admin oversight (13 tests), plus security headers and auth rate limiting (2 tests), plus Phase 7 harvest batches, FIFO allocation, cancellation restore, SSLCommerz payment guards and Gemini configuration guards (17 tests), plus Main Part stats, payments/refunds, batch propagation, deletion rules and 9-per-page pagination (10 tests), plus production configuration, CORS/trusted origins and callback URL tests without live credentials (19 tests), plus profile photo validation, assistant preferences, registration/update guards, assistant auth/validation and live harvest context with 503 credential guards (13 tests; 129 total).

## Git

- Use conventional commit messages and do not push without approval.
- Do not commit secrets, `node_modules`, `dist` or logs.
