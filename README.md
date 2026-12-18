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
- Automated authentication, profile, operator verification, product and order integration test suites.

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
   ```

   Add `${BETTER_AUTH_URL}/api/auth/callback/google` as an authorized redirect URI in Google Cloud Console.

4. Start the development server:

   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` - start the API with `tsx watch`.
- `npm run build` - build with `tsup`.
- `npm run start` - start the production build.
- `npm run typecheck` - run TypeScript typecheck.
- `npm test` - run the authentication, product and order integration tests.
- `npm run test:products` - run the product marketplace tests.
- `npm run test:orders` - run the pre-order and order lifecycle tests.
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
- `GET /api/dashboard/buyer` - buyer-only route (`user` role).
- `GET /api/dashboard/operator` - operator-only route (`operator` role).
- `GET /api/dashboard/admin` - admin-only route (`admin` role).

See `AGENTS.md` for architecture and security rules and the workspace `DEVELOPMENT_PLAN.md` for the roadmap.
