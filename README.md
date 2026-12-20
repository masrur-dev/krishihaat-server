# KrishiHaat Server

Express.js 5, TypeScript and MongoDB backend for KrishiHaat, providing Better Auth authentication, JWT verification and role-based protected APIs.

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

## Getting Started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env` from `.env.example` and set the required variables:

   ```env
   NODE_ENV=development
   PORT=5000
   CLIENT_URL=http://localhost:3000
   MONGODB_URI=mongodb+srv://...
   BETTER_AUTH_SECRET=...
   BETTER_AUTH_URL=http://localhost:5000
   ```

3. Optional Google OAuth variables:

   ```env
   GOOGLE_CLIENT_ID=
   GOOGLE_CLIENT_SECRET=
   SSLCOMMERZ_STORE_ID=
   SSLCOMMERZ_STORE_PASSWORD=
   SSLCOMMERZ_SANDBOX=true
   GEMINI_API_KEY=
   GEMINI_MODEL=gemini-2.0-flash
   AUTH_RATE_LIMIT_MAX=30
   AUTH_RATE_LIMIT_WINDOW_MS=900000
   ```

   Add `${BETTER_AUTH_URL}/api/auth/callback/google` as an authorized redirect URI in Google Cloud Console.

   `AUTH_RATE_LIMIT_MAX` and `AUTH_RATE_LIMIT_WINDOW_MS` configure the in-memory sign-in/sign-up rate limit (default 30 requests per 15 minutes per IP and route).

   SSLCommerz payments stay disabled until both store variables are set; keep `SSLCOMMERZ_SANDBOX=true` for sandbox testing. Gemini endpoints return `503` until `GEMINI_API_KEY` is set. Credentials are only read server-side.

4. Start the development server:

   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` - start the API with `tsx watch`.
- `npm run build` - build with `tsup`.
- `npm run start` - start the production build.
- `npm run typecheck` - run TypeScript typecheck.
- `npm test` - run the authentication, product, order, security and Phase 7 integration tests.
- `npm run test:products` - run the product marketplace tests.
- `npm run test:orders` - run the pre-order and order lifecycle tests.
- `npm run test:security` - run security header and auth rate limit tests.
- `npm run test:phase7` - run harvest batch, SSLCommerz payment and Gemini guard tests.
- `npm run test:users` - run the legacy user verification script.

## API Overview

- `GET /api/health` - health check.
- `/api/auth/*` - Better Auth authentication, JWT token (`/api/auth/token`) and JWKS (`/api/auth/jwks`).
- `GET /api/users/me` - authenticated user profile (Bearer JWT).
- `PATCH /api/users/me` - update own profile fields; rejects `role` and `isVerified` injection.
- `GET /api/users` - admin-only user listing with `role`, `verified`, `search`, `page` and `limit` filters.
- `PATCH /api/users/:id/verify` - admin-only operator verification toggle (`{ "isVerified": true | false }`).
- `GET /api/products` - public product catalog with `district`, `category`, `available`, `search`, `page` and `limit` filters.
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
- `PATCH/DELETE /api/products/:productId/batches/:batchId` - update or delete an untouched batch.
- `GET /api/payments/sslcommerz/status` - public payment availability flag (no secrets).
- `POST /api/payments/sslcommerz/initiate` - buyer-only payment session creation for own pending SSLCommerz order.
- `POST /api/payments/sslcommerz/{success,fail,cancel,ipn}` - SSLCommerz callbacks validated server-side.
- `POST /api/ai/advisory` - operator-only Gemini harvest advisory.
- `POST /api/ai/product-description` - operator-only Gemini product description generator.
- `GET /api/dashboard/buyer` - buyer-only route (`user` role).
- `GET /api/dashboard/operator` - operator-only route (`operator` role).
- `GET /api/dashboard/admin` - admin-only route (`admin` role).

## Security Notes

- Responses include `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`; HSTS is enabled when `NODE_ENV=production`, and `X-Powered-By` is disabled.
- `/api/auth/sign-in/*` and `/api/auth/sign-up/*` are rate limited with `429` and `Retry-After`. The limiter is in-memory per server process; use an upstream proxy/WAF limiter when running multiple instances.
- JSON and URL-encoded request bodies are limited to `1mb`.
- SSLCommerz callbacks validate the transaction with the gateway validation API and check the tran id and amount before marking an order paid; credentials never reach the client.
- AI routes are operator-only and rate limited (30 requests per 15 minutes per IP and route). Gemini keys stay server-side.
- Production requires `CLIENT_URL`; `BETTER_AUTH_URL` and `CLIENT_URL` must be valid HTTP(S) URLs. Unexpected errors return generic 500 responses without stack traces.

## Production Deployment

1. Provide production environment variables: `NODE_ENV=production`, `PORT`, `CLIENT_URL`, `MONGODB_URI`, `BETTER_AUTH_SECRET` (32+ characters), and `BETTER_AUTH_URL` using your public HTTPS API origin.
2. Install, typecheck, test and build:

   ```bash
   npm ci
   npm run typecheck
   npm test
   npm run build
   ```

3. Start with `npm run start` and route traffic through an HTTPS reverse proxy. Use `GET /api/health` for health checks.
4. Ensure the frontend origin exactly matches `CLIENT_URL`. For cross-site production cookies, either proxy `/api/auth` through the frontend domain or use HTTPS cookies with an appropriate `SameSite=None; Secure` strategy.
5. Restrict MongoDB Atlas network access and use a dedicated database user; never commit `.env` files or secrets.

See `AGENTS.md` for architecture and security rules and the workspace `DEVELOPMENT_PLAN.md` for the roadmap.
