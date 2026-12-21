# KrishiHaat Server

Express.js 5, TypeScript and MongoDB backend for KrishiHaat, providing Better Auth authentication, JWT verification and role-based protected APIs.

## Live Project

- Frontend: https://krishihaat-client-swart.vercel.app
- Backend API: https://krishihaat-server-c3y8.onrender.com
- Health check: https://krishihaat-server-c3y8.onrender.com/api/health

## Technology Stack

- Node.js, Express 5 and TypeScript.
- MongoDB with Mongoose and the Better Auth MongoDB adapter.
- Better Auth email/password and Google OAuth, plus JWT/JWKS role authorization.
- Zod validation, Cloudinary profile-photo uploads and SSLCommerz hosted checkout.

## Features

- MongoDB Atlas connection with Mongoose models.
- Better Auth email/password and Google OAuth configuration.
- Secure buyer and operator registration with Zod validation and privilege-escalation prevention.
- Better Auth JWT plugin with JWKS verification and role-based authorization middleware.
- Protected profile management, admin user listing and admin operator verification endpoints.
- Buyer/operator/admin dashboard endpoints with JWT role checks.
- Harvest/product marketplace APIs: operator inventory CRUD, public catalog filters and product details.
- Pre-order and order APIs: atomic stock reservation, buyer history, operator order management and admin oversight.
- Automated authentication, profile, operator verification, product, order and security integration test suites.
- Security headers, 1 MB body limits, auth endpoint rate limiting and production environment validation.
- Five business collections (`users`, `crops`, `batches`, `orders`, `payments`), validated SSLCommerz payment records with `refund_pending`/`refunded` workflow and admin payment listing/refund endpoints.
- Batch expiry propagation to crop stock/availability and MongoDB aggregation statistics for public and admin dashboards.
- Optional profile photo hosting via paired Cloudinary unsigned-upload settings, validated JPEG/PNG/WebP uploads (max 3 MB) and stored assistant identity preferences.
- Personalized floating AI assistant endpoint using the selected identity and live available crop data for authenticated users, with SSE streaming, request cancellation, 256-token output cap and local Ollama support.
- Seed and legacy collection migration scripts (`npm run seed`, `npm run migrate:collections`). The idempotent seed catalogue includes 24 Bangladesh-focused products across the existing categories, four verified demo farm operators and original crop illustrations.

## Roles

- **Buyer (`user`)**: browse the public catalogue, place pre-orders, view own orders and use the floating assistant.
- **Operator**: manage own crops, harvest batches, incoming orders and optional AI advisory/description tools; verification is granted by an admin.
- **Admin**: oversee users, verify operators, list all orders/payments and complete refunds. Admin accounts must be provisioned operationally, never through public registration.

## Getting Started

1. Install dependencies:

   ```bash
   npm ci
   ```

2. Create `.env` from `.env.example`. Required environment variable names:

   `NODE_ENV`, `PORT`, `CLIENT_URL`, `MONGODB_URI`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `TRUSTED_ORIGINS`.

   `TRUSTED_ORIGINS` is an optional comma-separated list of additional browser origins trusted by Better Auth and CORS; `CLIENT_URL` and `BETTER_AUTH_URL` origins are always included after trailing-slash normalization. `TRUSTED_PROXY_IPS` is an optional comma-separated list of exact reverse-proxy IPs/CIDRs. Configure only proxies that replace/append forwarded addresses and prevent clients from reaching the app directly; the default trusts no proxy.

3. Optional integration variables:

   Google: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Payments: `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX`. Photos: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_UPLOAD_PRESET`. AI/rate limits: `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_PROVIDER`, `HUGGINGFACE_API_KEY`, `HUGGINGFACE_ELIGIBILITY_CONFIRMED`, `HUGGINGFACE_MODEL`, `HUGGINGFACE_BASE_URL`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_MS`, `OLLAMA_MAX_TOKENS`, `OLLAMA_KEEP_ALIVE`, `OLLAMA_NUM_CTX`, `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_MS`.

   Google credentials must be set as a pair. For production, set `BETTER_AUTH_URL` to the frontend origin and register `https://krishihaat-client-swart.vercel.app/api/auth/callback/google` as the authorized redirect URI in Google Cloud Console.

   AI provider selection is server-side. `ollama` uses a local model; `gemini` and `huggingface` remain optional and disabled unless explicitly configured. When the selected provider is unavailable, AI endpoints return a clear `503`/`502` and never fabricate text.

   `AUTH_RATE_LIMIT_MAX` and `AUTH_RATE_LIMIT_WINDOW_MS` configure the in-memory sign-in/sign-up rate limit (default 30 requests per 15 minutes per IP and route).

   SSLCommerz store id and password must be set as a pair; keep `SSLCOMMERZ_SANDBOX=true` for sandbox testing. Callbacks use `${BETTER_AUTH_URL}/api/payments/sslcommerz/{success,fail,cancel,ipn}` and return buyers to `${CLIENT_URL}/dashboard/buyer`. Gemini endpoints return `503` until `GEMINI_API_KEY` is set. Credentials are only read server-side.

   Cloudinary cloud name and unsigned upload preset must be set as a pair; profile photo uploads return `503` until both are set. Configure the preset as unsigned for folder `krishihaat/profile-photos`. Registration can upload an optional photo first via `POST /api/users/avatar` and pass the returned HTTPS URL as `image`; profile updates accept approved `/avatars/*.svg` presets or HTTPS URLs.

   In production, `CLIENT_URL` is required, non-localhost URLs (`CLIENT_URL`, `BETTER_AUTH_URL`, `TRUSTED_ORIGINS`) must use HTTPS, JWT issuer is `BETTER_AUTH_URL` and JWT audience is `CLIENT_URL`. Run `npm run db:indexes` with deployment credentials that can create indexes before starting the service. Use HTTPS callback URLs above when registering Google OAuth and SSLCommerz.

4. Start the development server:

   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` - start the API with `tsx watch`.
- `npm run build` - build with `tsup`.
- `npm run start` - start the production build.
- `npm run typecheck` - run TypeScript typecheck.
- `npm test` - run the configuration, authentication, product, order, security, Phase 7, profile/assistant and Main Part integration tests.
- `npm run test:config` - run production configuration, CORS, trusted-origin and callback URL tests without live credentials.
- `npm run test:profile` - run profile photo, assistant preference and assistant context/guard tests.
- `npm run test:products` - run the product marketplace tests.
- `npm run test:orders` - run the pre-order and order lifecycle tests.
- `npm run test:security` - run security header and auth rate limit tests.
- `npm run test:phase7` - run harvest batch, SSLCommerz payment and Gemini guard tests.
- `npm run test:main` - run Main Part stats, payments/refunds, batch and pagination tests.
- `npm run seed` - idempotently seed demo fixtures, 24 crops, batches, orders and payments without deleting records. Demo fixtures are for development only; do not seed production.
- `npm run db:indexes` - create/verify the unique `users.email` index plus indexes declared by the `crops`, `batches`, `orders` and `payments` schemas; it never drops indexes or records. Resolve duplicate data before retrying a unique index build.
- `npm run migrate:collections` - copy/rename legacy `products` and `harvest_batches` documents into `crops` and `batches`; source collections stay intact unless `--cleanup-legacy` is passed after verified copy.
- `npm run test:users` - run the legacy user verification script.

## API Overview

- `GET /api/health` - health check.
- `/api/auth/*` - Better Auth authentication, JWT token (`/api/auth/token`) and JWKS (`/api/auth/jwks`).
- `GET /api/users/me` - authenticated user profile, including `image` and `assistantPreference` (Bearer JWT).
- `PATCH /api/users/me` - update own profile fields including `image` (HTTPS URL, approved `/avatars/*.svg` preset or `null`) and `assistantPreference` (`krishi_bhai`, `krishi_apu` or `krishi_bot`); rejects `role` and `isVerified` injection.
- `POST /api/users/avatar` - public raw image upload (`Content-Type: image/jpeg|image/png|image/webp`, max 3 MB) returning a Cloudinary secure URL; rate limited to 20 requests per 15 minutes per IP and returns `503` when hosting is unconfigured.
- `GET /api/users` - admin-only user listing with `role`, `verified`, `search`, `page` and `limit` filters.
- `PATCH /api/users/:id/verify` - admin-only operator verification toggle (`{ "isVerified": true | false }`).
- `GET /api/products` - public crop catalog with `district`, `category`, `available`, `search`, `page` and `limit` filters (default `limit=9`).
- `GET /api/products/:id` - public product details with operator farm info.
- `GET /api/products/mine` - operator-only inventory listing.
- `POST /api/products` - operator-only product publishing.
- `PATCH /api/products/:id` - operator-only inventory update (owner only).
- `DELETE /api/products/:id` - operator-only product deletion (owner only).
- `POST /api/orders` - buyer-only pre-order creation with stock reservation and price snapshot.
- `GET /api/orders/my` - buyer-only own order history.
- `GET /api/orders/incoming` - operator-only incoming orders.
- `GET /api/orders` - admin-only order oversight with `status`, `search`, `page` and `limit`.
- `GET /api/orders/:id` - buyer, assigned operator or admin order details.
- `PATCH /api/orders/:id/status` - role-restricted order status transition.
- `GET/POST /api/products/:productId/batches` - list/create harvest batches for the owning operator (admin may list).
- `PATCH/DELETE /api/products/:productId/batches/:batchId` - update batch code/expiry or delete an untouched batch. Mutations synchronize crop stock and availability; adding a batch recalculates stock from active, non-expired batches.
- `GET /api/payments/sslcommerz/status` - public payment availability flag (no secrets).
- `POST /api/payments/sslcommerz/initiate` - buyer-only payment session creation for own pending SSLCommerz order; creates/upserts the payment record.
- `GET /api/payments` - admin-only payment record listing with `status`, `search`, `page` and `limit` (default 9).
- `PATCH /api/payments/:id/refund` - admin-only completion of a `refund_pending` payment, marking the payment and order `refunded`.
- `GET /api/stats/public` - public aggregation stats (crops, available crops, verified farmers, districts, categories).
- `GET /api/stats/admin` - admin-only MongoDB aggregation stats (users by role, crops by category/district, orders by status, monthly revenue, top crops, batches by status, payments by status).
- `POST /api/payments/sslcommerz/{success,fail,cancel,ipn}` - SSLCommerz callbacks validated server-side.
- `POST /api/ai/assistant` - authenticated, rate-limited floating assistant reply (`message`, `identity`, optional `history`) using live available crop data and the selected identity; returns `503` when the selected AI provider is unavailable.
- `POST /api/ai/assistant/stream` - same assistant request with Server-Sent Events (`delta`, `done`, `error`), cancellation and the configured 256-token cap.
- `POST /api/ai/advisory` - operator-only AI harvest advisory.
- `POST /api/ai/product-description` - operator-only AI product description generator.
- `GET /api/dashboard/buyer` - buyer-only route (`user` role).
- `GET /api/dashboard/operator` - operator-only route (`operator` role).
- `GET /api/dashboard/admin` - admin-only route (`admin` role).

## Security Notes

- Responses include `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`; HSTS is enabled when `NODE_ENV=production`, and `X-Powered-By` is disabled.
- `/api/auth/sign-in/*` and `/api/auth/sign-up/*` are rate limited with `429` and `Retry-After`. The limiter is in-memory per server process; use an upstream proxy/WAF limiter when running multiple instances.
- JSON and URL-encoded request bodies are limited to `1mb`.
- SSLCommerz callbacks validate the transaction with the gateway validation API and check the tran id and amount before marking the order and payment record paid idempotently; credentials never reach the client.
- Cancelled paid online orders enter `refund_pending`; only admins can complete the refund endpoint, and only from `refund_pending`.
- AI advisory/description routes are operator-only, the floating assistant route requires any authenticated user, and all AI routes are rate limited (30 requests per 15 minutes per IP and route). AI provider credentials stay server-side.
- Profile photo uploads validate magic bytes against JPEG/PNG/WebP, enforce the 3 MB limit, verify the returned HTTPS Cloudinary URL and treat upload inputs as untrusted. The assistant receives only live harvest data, never profile photos; no gender or personal traits are inferred from photos or names.
- Public registration accepts optional `image` and `assistantPreference` without ever granting `admin` or verified status; server hooks force `role` to buyer/operator and `isVerified` to `false`.
- Production requires `CLIENT_URL`; `BETTER_AUTH_URL` and `CLIENT_URL` must be valid HTTP(S) URLs. Unexpected errors return generic 500 responses without stack traces.

## Production Deployment

1. Provide production environment variables: `NODE_ENV=production`, `CLIENT_URL`, `MONGODB_URI`, `BETTER_AUTH_SECRET` (32+ characters), and `BETTER_AUTH_URL` set to the frontend origin when a same-origin proxy is used. Render supplies `PORT`.
2. Install, typecheck, test and build:

   ```bash
   npm ci
   npm run typecheck
   npm test
   npm run build
   ```

3. Start with `npm run start` and route traffic through an HTTPS reverse proxy. Use `GET /api/health` for health checks.
4. The frontend proxies `/api/*` to this service. Set `CLIENT_URL` and `BETTER_AUTH_URL` to the exact frontend origin; production cookies use `SameSite=Lax; Secure` and OAuth state validation stays enabled.
5. Restrict MongoDB Atlas network access and use a dedicated database user; never commit `.env` files or secrets.

### Render

- `render.yaml` defines a Node web service, `npm ci && npm run build`, `npm run start` and health check `/api/health`; automatic deploys are disabled. The server binds `0.0.0.0` and uses Render's injected `PORT`.
- Set `NODE_ENV=production`, `MONGODB_URI`, `BETTER_AUTH_SECRET` (fresh random value, at least 32 characters), and set both `BETTER_AUTH_URL` and `CLIENT_URL` to the exact Vercel HTTPS origin. `TRUSTED_ORIGINS` and `TRUSTED_PROXY_IPS` may be empty; add only exact extra browser origins and known proxy addresses.
- Optional integrations: `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`; `SSLCOMMERZ_STORE_ID` + `SSLCOMMERZ_STORE_PASSWORD` and `SSLCOMMERZ_SANDBOX`; `CLOUDINARY_CLOUD_NAME` + `CLOUDINARY_UPLOAD_PRESET`. Set the payment sandbox flag to `false` only when live SSLCommerz credentials are configured.
- Add `${BETTER_AUTH_URL}/api/auth/callback/google` as an authorized Google OAuth redirect URI. With the Vercel same-origin rewrite, OAuth and SSLCommerz callbacks reach this service through the frontend domain.
- Do not set `PORT` in Render. Leave `OLLAMA_MODEL` unset unless a reachable Ollama service is deliberately provided; the server still starts and AI requests report unavailable-provider errors.
- Production examples are in `.env.production.example`. Use a dedicated MongoDB user; do not run the demo seed in production.

### Known Limitations

- A local Ollama model is not available on Render or serverless hosts. Leave `OLLAMA_MODEL` empty in production so AI endpoints return `503`; a configured but unreachable model returns a sanitized `502`.
- In-memory auth/AI rate limits are per instance; use an upstream limiter for multi-instance deployments.
- SSLCommerz sandbox callbacks require a public HTTPS URL; `localhost` callbacks are not reachable by the gateway.
- Verify Google OAuth and email/password sessions through the Vercel origin after deployment.
- The documented seed accounts are demo-only; never seed or reuse their passwords in production.

See `AGENTS.md` for architecture and security rules and the workspace `DEVELOPMENT_PLAN.md` for the roadmap.
