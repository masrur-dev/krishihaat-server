import assert from "node:assert/strict";
import net from "node:net";
import { once } from "node:events";

import type { Server } from "node:http";

async function getAvailablePort(): Promise<number> {
  const probe = net.createServer();

  probe.listen(0, "127.0.0.1");

  await once(probe, "listening");

  const address = probe.address();

  if (!address || typeof address === "string") {
    probe.close();
    throw new Error("Unable to allocate a test port");
  }

  const { port } = address;

  await new Promise<void>((resolve, reject) => {
    probe.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });

  return port;
}

const port = await getAvailablePort();
const baseUrl = `http://localhost:${port}`;

process.env.PORT = String(port);
process.env.BETTER_AUTH_URL = baseUrl;
process.env.CLIENT_URL = "http://localhost:3000";
process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";

const { default: app } = await import("../src/app");
const { default: connectDB } = await import("../src/config/db");
const { default: mongoose } = await import("mongoose");
const { closeAuthDatabase } = await import(
  "../src/config/auth"
);
const { User } = await import("../src/modules/user/user.model");
const { validateRegistration } = await import(
  "../src/modules/user/user.hooks"
);
const { registerUserSchema } = await import(
  "../src/modules/user/user.validation"
);

const PASSWORD = "Password1";
const suffix = `${Date.now()}.${Math.random()
  .toString(36)
  .slice(2, 8)}`;
const clientOrigin = "http://localhost:3000";

let passed = 0;

function pass(name: string): void {
  passed += 1;
  console.log(`PASS: ${name}`);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  cookie?: string;
  token?: string;
}

interface AuthResponse {
  status: number;
  body: Record<string, unknown>;
  cookies: string[];
}

async function request(
  path: string,
  options: RequestOptions = {}
): Promise<AuthResponse> {
  const headers: Record<string, string> = {
    Origin: clientOrigin,
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options.cookie) {
    headers.Cookie = options.cookie;
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body:
      options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });

  const text = await response.text();
  let body: Record<string, unknown> = {};

  try {
    const parsed: unknown = text ? JSON.parse(text) : {};

    body =
      parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
  } catch {
    body = { raw: text };
  }

  return {
    status: response.status,
    body,
    cookies: response.headers.getSetCookie(),
  };
}

function mergeCookies(
  existing: string | undefined,
  setCookies: string[]
): string {
  const jar = new Map<string, string>();

  if (existing) {
    for (const pair of existing.split("; ")) {
      const index = pair.indexOf("=");

      if (index > 0) {
        jar.set(pair.slice(0, index), pair.slice(index + 1));
      }
    }
  }

  for (const cookie of setCookies) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");

    if (index > 0) {
      jar.set(pair.slice(0, index), pair.slice(index + 1));
    }
  }

  return [...jar.entries()]
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function createUserPayload(
  email: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    name: "Phase Two Test User",
    email,
    password: PASSWORD,
    phone: "01712345678",
    district: "Dhaka",
    role: "user",
    ...overrides,
  };
}

async function register(
  payload: Record<string, unknown>
): Promise<AuthResponse> {
  return request("/api/auth/sign-up/email", {
    method: "POST",
    body: payload,
  });
}

async function login(email: string): Promise<{
  status: number;
  user: Record<string, unknown>;
  cookie: string;
}> {
  const response = await request("/api/auth/sign-in/email", {
    method: "POST",
    body: { email, password: PASSWORD },
  });

  return {
    status: response.status,
    user: (response.body.user ?? {}) as Record<string, unknown>,
    cookie: mergeCookies(undefined, response.cookies),
  };
}

async function getToken(cookie: string): Promise<string> {
  const response = await request("/api/auth/token", { cookie });

  assert.equal(response.status, 200);

  const token = response.body.token;

  assert.equal(typeof token, "string");

  return token as string;
}

async function main(): Promise<void> {
  await connectDB();

  const server: Server = app.listen(port);

  await once(server, "listening");

  try {
    const buyerEmail = `phase2.test.buyer.${suffix}@example.com`;
    const operatorEmail = `phase2.test.operator.${suffix}@example.com`;
    const adminAttemptEmail = `phase2.test.admin.${suffix}@example.com`;

    const buyerRegistration = await register(
      createUserPayload(buyerEmail)
    );
    const buyerUser = buyerRegistration.body.user as Record<
      string,
      unknown
    >;

    assert.equal(buyerRegistration.status, 200);
    assert.equal(buyerUser.role, "user");
    assert.equal(buyerUser.isVerified, false);
    pass("buyer registration creates a buyer account");

    const operatorRegistration = await register(
      createUserPayload(operatorEmail, {
        role: "operator",
        farmName: "Phase Two Test Farm",
      })
    );
    const operatorUser = operatorRegistration.body
      .user as Record<string, unknown>;

    assert.equal(operatorRegistration.status, 200);
    assert.equal(operatorUser.role, "operator");
    assert.equal(operatorUser.farmName, "Phase Two Test Farm");
    assert.equal(operatorUser.isVerified, false);
    pass("operator registration creates an unverified operator");

    const escalationResponse = await register(
      createUserPayload(adminAttemptEmail, {
        role: "admin",
        requestedRole: "admin",
        isVerified: true,
        emailVerified: true,
      })
    );
    const escalationUser = escalationResponse.body
      .user as Record<string, unknown>;

    assert.equal(escalationResponse.status, 200);
    assert.equal(escalationUser.role, "user");
    assert.equal(escalationUser.isVerified, false);
    assert.equal(escalationUser.emailVerified, false);

    const persistedEscalationUser = await User.findOne({
      email: adminAttemptEmail,
    }).lean();

    assert.ok(persistedEscalationUser);
    assert.equal(persistedEscalationUser.role, "user");
    assert.equal(persistedEscalationUser.isVerified, false);
    pass(
      "public registration cannot grant admin or verified privileges"
    );

    const verifiedOperatorEmail = `phase2.test.verified.${suffix}@example.com`;
    const verifiedOperatorAttempt = await register(
      createUserPayload(verifiedOperatorEmail, {
        role: "operator",
        farmName: "Unverified Farm",
        isVerified: true,
      })
    );

    assert.equal(verifiedOperatorAttempt.status, 200);
    assert.equal(
      (verifiedOperatorAttempt.body.user as Record<string, unknown>)
        .isVerified,
      false
    );
    pass("operator registration cannot self-verify");

    const persistedBuyer = await User.findOne({
      email: buyerEmail,
    }).lean();
    const persistedOperator = await User.findOne({
      email: operatorEmail,
    }).lean();

    assert.ok(persistedBuyer);
    assert.equal(persistedBuyer.name, "Phase Two Test User");
    assert.equal(persistedBuyer.role, "user");
    assert.equal(persistedBuyer.phone, "01712345678");
    assert.equal(persistedBuyer.district, "Dhaka");
    assert.equal(persistedBuyer.isVerified, false);

    assert.ok(persistedOperator);
    assert.equal(persistedOperator.role, "operator");
    assert.equal(
      persistedOperator.farmName,
      "Phase Two Test Farm"
    );
    assert.equal(persistedOperator.isVerified, false);
    pass("registered accounts persist with expected MongoDB fields");

    const requestedRoleOnly = await register({
      name: "Requested Role Attempt",
      email: `phase2.test.requested.${suffix}@example.com`,
      password: PASSWORD,
      phone: "01712345678",
      district: "Dhaka",
      role: "user",
      requestedRole: "operator",
      farmName: "Spoofed Farm",
    });

    assert.equal(requestedRoleOnly.status, 200);
    assert.equal(
      (requestedRoleOnly.body.user as Record<string, unknown>)
        .role,
      "user"
    );
    pass("requestedRole field alone cannot create operator");

    const weakPassword = await register(
      createUserPayload(
        `phase2.test.weak.${suffix}@example.com`,
        { password: "password" }
      )
    );

    assert.equal(weakPassword.status, 400);
    pass("registration rejects password without uppercase letter");

    const invalidPhone = await register(
      createUserPayload(
        `phase2.test.phone.${suffix}@example.com`,
        { phone: "12345" }
      )
    );

    assert.equal(invalidPhone.status, 400);
    pass("registration rejects invalid Bangladeshi phone number");

    const invalidDistrict = await register(
      createUserPayload(
        `phase2.test.district.${suffix}@example.com`,
        { district: "Atlantis" }
      )
    );

    assert.equal(invalidDistrict.status, 400);
    pass("registration rejects unknown district");

    const missingFarm = await register(
      createUserPayload(
        `phase2.test.farm.${suffix}@example.com`,
        { role: "operator" }
      )
    );

    assert.equal(missingFarm.status, 400);
    pass("operator registration requires farm name");

    const whitespaceFarm = await register(
      createUserPayload(
        `phase2.test.farmspace.${suffix}@example.com`,
        { role: "operator", farmName: "   " }
      )
    );

    assert.equal(whitespaceFarm.status, 400);
    pass("operator registration rejects blank farm name");

    const longFarm = await register(
      createUserPayload(
        `phase2.test.farmlong.${suffix}@example.com`,
        { role: "operator", farmName: "a".repeat(151) }
      )
    );

    assert.equal(longFarm.status, 400);
    pass("operator registration rejects overly long farm name");

    const shortName = await register(
      createUserPayload(
        `phase2.test.name.${suffix}@example.com`,
        { name: "A" }
      )
    );

    assert.equal(shortName.status, 400);
    pass("registration rejects too-short name");

    const longName = await register(
      createUserPayload(
        `phase2.test.namelong.${suffix}@example.com`,
        { name: "a".repeat(101) }
      )
    );

    assert.equal(longName.status, 400);
    pass("registration rejects overly long name");

    const invalidEmail = await register(
      createUserPayload(
        "not-an-email",
        {}
      )
    );

    assert.equal(invalidEmail.status, 400);
    pass("registration rejects invalid email format");

    const missingLowercase = await register(
      createUserPayload(
        `phase2.test.lower.${suffix}@example.com`,
        { password: "PASSWORD1" }
      )
    );

    assert.equal(missingLowercase.status, 400);
    pass("registration rejects password without lowercase letter");

    const longPassword = await register(
      createUserPayload(
        `phase2.test.longpw.${suffix}@example.com`,
        { password: `Password1${"a".repeat(121)}` }
      )
    );

    assert.equal(longPassword.status, 400);
    pass("registration rejects overly long password");

    const boundPhone = await register(
      createUserPayload(
        `phase2.test.phonebound.${suffix}@example.com`,
        { phone: "01212345678" }
      )
    );

    assert.equal(boundPhone.status, 400);
    pass("registration rejects invalid phone prefix");

    const missingRequired = await register({
      email: `phase2.test.missing.${suffix}@example.com`,
      password: PASSWORD,
    });

    assert.equal(missingRequired.status, 400);
    pass("registration rejects missing required fields");

    const duplicate = await register(
      createUserPayload(buyerEmail)
    );

    assert.equal(duplicate.status, 422);
    assert.equal(
      await User.countDocuments({ email: buyerEmail }),
      1
    );
    pass("duplicate email registration is rejected");

    const validationSchemaResult = registerUserSchema.safeParse({
      name: "Schema Test",
      email: "schema@example.com",
      password: PASSWORD,
      phone: "01712345678",
      district: "Dhaka",
      role: "admin",
      isVerified: true,
    });

    assert.equal(validationSchemaResult.success, true);

    if (validationSchemaResult.success) {
      assert.equal(validationSchemaResult.data.role, "user");
      assert.equal(
        "isVerified" in validationSchemaResult.data,
        false
      );
    }

    assert.equal(typeof validateRegistration, "function");
    pass("registration schema strips privileged fields");

    const invalidLogin = await request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: buyerEmail, password: "WrongPassword1" },
    });

    assert.equal(invalidLogin.status, 401);
    pass("login rejects incorrect password");

    const unknownEmailLogin = await request(
      "/api/auth/sign-in/email",
      {
        method: "POST",
        body: {
          email: `phase2.test.unknown.${suffix}@example.com`,
          password: PASSWORD,
        },
      }
    );

    assert.equal(unknownEmailLogin.status, 401);
    pass("login rejects unknown email");

    const buyerLogin = await login(buyerEmail);

    assert.equal(buyerLogin.status, 200);
    assert.equal(buyerLogin.user.role, "user");
    assert.ok(buyerLogin.cookie.length > 0);

    const buyerSession = await request(
      "/api/auth/get-session",
      { cookie: buyerLogin.cookie }
    );

    assert.equal(buyerSession.status, 200);
    assert.equal(
      (buyerSession.body.user as Record<string, unknown>).email,
      buyerEmail
    );
    pass("email login creates a valid server session");

    const buyerToken = await getToken(buyerLogin.cookie);

    assert.equal(buyerToken.split(".").length, 3);

    const tokenPayload = JSON.parse(
      Buffer.from(
        buyerToken.split(".")[1],
        "base64url"
      ).toString("utf8")
    ) as Record<string, unknown>;

    assert.equal(tokenPayload.sub, buyerUser.id);
    assert.equal(tokenPayload.role, "user");
    assert.equal(tokenPayload.email, buyerEmail);
    assert.equal(tokenPayload.iss, baseUrl);
    assert.equal(tokenPayload.aud, clientOrigin);
    assert.equal(typeof tokenPayload.exp, "number");
    assert.equal(typeof tokenPayload.iat, "number");
    assert.ok(
      (tokenPayload.exp as number) >
        (tokenPayload.iat as number)
    );
    pass("authenticated session receives a valid JWT payload");

    const socialSignIn = await request(
      "/api/auth/sign-in/social",
      {
        method: "POST",
        body: {
          provider: "google",
          callbackURL: `${clientOrigin}/dashboard`,
        },
      }
    );

    assert.equal(socialSignIn.status, 200);
    assert.equal(typeof socialSignIn.body.url, "string");

    const googleAuthorizationUrl = new URL(
      socialSignIn.body.url as string
    );

    assert.equal(
      googleAuthorizationUrl.hostname,
      "accounts.google.com"
    );
    assert.equal(
      googleAuthorizationUrl.searchParams.get("client_id"),
      "test-google-client-id"
    );
    assert.equal(
      googleAuthorizationUrl.searchParams.get("redirect_uri"),
      `${baseUrl}/api/auth/callback/google`
    );
    assert.equal(
      googleAuthorizationUrl.searchParams.get("response_type"),
      "code"
    );
    assert.match(
      googleAuthorizationUrl.searchParams.get("scope") ?? "",
      /email/
    );
    assert.match(
      googleAuthorizationUrl.searchParams.get("scope") ?? "",
      /profile/
    );
    pass(
      "Google OAuth builds the authorization URL with configured redirect URI"
    );

    const buyerMe = await request("/api/users/me", {
      token: buyerToken,
    });

    assert.equal(buyerMe.status, 200);
    assert.equal(
      (buyerMe.body.data as Record<string, unknown>).email,
      buyerEmail
    );
    assert.equal(
      "password" in
        (buyerMe.body.data as Record<string, unknown>),
      false
    );
    pass("JWT authenticates the current-user endpoint");

    assert.equal(
      (
        await request("/api/dashboard/buyer", {
          token: buyerToken,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await request("/api/dashboard/operator", {
          token: buyerToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await request("/api/dashboard/admin", {
          token: buyerToken,
        })
      ).status,
      403
    );
    pass("buyer JWT is restricted to buyer routes");

    const operatorLogin = await login(operatorEmail);
    const operatorToken = await getToken(
      operatorLogin.cookie
    );

    assert.equal(operatorLogin.user.role, "operator");
    assert.equal(
      (
        await request("/api/dashboard/operator", {
          token: operatorToken,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await request("/api/dashboard/buyer", {
          token: operatorToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await request("/api/dashboard/admin", {
          token: operatorToken,
        })
      ).status,
      403
    );
    pass("operator JWT is restricted to operator routes");

    assert.equal(
      (await request("/api/dashboard/buyer")).status,
      401
    );
    assert.equal(
      (
        await request("/api/dashboard/buyer", {
          token: `${buyerToken}tampered`,
        })
      ).status,
      401
    );
    assert.equal(
      (
        await request("/api/dashboard/buyer", {
          token: "not-a-jwt",
        })
      ).status,
      401
    );
    pass("protected routes reject missing and invalid tokens");

    const adminRecord = await User.findOne({
      email: adminAttemptEmail,
    });

    assert.ok(adminRecord);

    await User.updateOne(
      { _id: adminRecord._id },
      { $set: { role: "admin" } }
    );

    try {
      const adminLogin = await login(adminAttemptEmail);
      const adminToken = await getToken(adminLogin.cookie);

      assert.equal(adminLogin.user.role, "admin");
      assert.equal(
        (
          await request("/api/dashboard/admin", {
            token: adminToken,
          })
        ).status,
        200
      );
      assert.equal(
        (
          await request("/api/dashboard/buyer", {
            token: adminToken,
          })
        ).status,
        403
      );
      assert.equal(
        (
          await request("/api/dashboard/operator", {
            token: adminToken,
          })
        ).status,
        403
      );
      pass("admin JWT is restricted to admin routes");

      const buyerId = String(buyerUser.id);
      const operatorId = String(operatorUser.id);

      const buyerRoleInjection = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: buyerToken,
          body: { role: "admin", isVerified: true },
        }
      );

      assert.equal(buyerRoleInjection.status, 400);

      const operatorRoleInjection = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: operatorToken,
          body: { role: "admin", isVerified: true },
        }
      );

      assert.equal(operatorRoleInjection.status, 400);

      const buyerAfterInjection = await User.findById(
        buyerId
      ).lean();
      const operatorAfterInjection = await User.findById(
        operatorId
      ).lean();

      assert.equal(buyerAfterInjection?.role, "user");
      assert.equal(buyerAfterInjection?.isVerified, false);
      assert.equal(operatorAfterInjection?.role, "operator");
      assert.equal(operatorAfterInjection?.isVerified, false);
      pass(
        "profile updates reject role and verification injection"
      );

      assert.equal(
        (await request("/api/users")).status,
        401
      );
      assert.equal(
        (
          await request("/api/users", {
            token: buyerToken,
          })
        ).status,
        403
      );
      assert.equal(
        (
          await request("/api/users", {
            token: operatorToken,
          })
        ).status,
        403
      );
      assert.equal(
        (
          await request(
            `/api/users/${operatorId}/verify`,
            {
              method: "PATCH",
              body: { isVerified: true },
            }
          )
        ).status,
        401
      );
      assert.equal(
        (
          await request(
            `/api/users/${operatorId}/verify`,
            {
              method: "PATCH",
              token: buyerToken,
              body: { isVerified: true },
            }
          )
        ).status,
        403
      );
      assert.equal(
        (
          await request(
            `/api/users/${operatorId}/verify`,
            {
              method: "PATCH",
              token: operatorToken,
              body: { isVerified: true },
            }
          )
        ).status,
        403
      );

      const operatorStillUnverified = await User.findById(
        operatorId
      ).lean();

      assert.equal(
        operatorStillUnverified?.isVerified,
        false
      );
      pass(
        "admin user management endpoints require admin role"
      );

      const operatorProfileUpdate = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: operatorToken,
          body: {
            name: "Updated Farm Operator",
            phone: "01812345678",
            district: "Chattogram",
            address: "Farm Road 12",
            farmName: "Updated Test Farm",
          },
        }
      );
      const updatedOperator = operatorProfileUpdate.body
        .data as Record<string, unknown>;

      assert.equal(operatorProfileUpdate.status, 200);
      assert.equal(updatedOperator.name, "Updated Farm Operator");
      assert.equal(updatedOperator.role, "operator");
      assert.equal(updatedOperator.phone, "01812345678");
      assert.equal(updatedOperator.district, "Chattogram");
      assert.equal(updatedOperator.address, "Farm Road 12");
      assert.equal(updatedOperator.farmName, "Updated Test Farm");
      assert.equal(updatedOperator.isVerified, false);
      assert.equal("password" in updatedOperator, false);

      const persistedUpdatedOperator = await User.findById(
        operatorId
      ).lean();

      assert.equal(
        persistedUpdatedOperator?.farmName,
        "Updated Test Farm"
      );
      assert.equal(
        persistedUpdatedOperator?.district,
        "Chattogram"
      );
      pass("operator can update own profile fields");

      const buyerProfileUpdate = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: buyerToken,
          body: {
            name: "Updated Test Buyer",
            phone: "01912345678",
            district: "Khulna",
            address: "Buyer Street 4",
          },
        }
      );
      const updatedBuyer = buyerProfileUpdate.body
        .data as Record<string, unknown>;

      assert.equal(buyerProfileUpdate.status, 200);
      assert.equal(updatedBuyer.name, "Updated Test Buyer");
      assert.equal(updatedBuyer.role, "user");
      assert.equal(updatedBuyer.isVerified, false);
      assert.equal(
        (await User.findById(buyerId).lean())?.address,
        "Buyer Street 4"
      );
      pass(
        "buyer profile update cannot alter role or verification"
      );

      const emptyProfileUpdate = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: operatorToken,
          body: {},
        }
      );

      assert.equal(emptyProfileUpdate.status, 400);

      const blankFarmUpdate = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: operatorToken,
          body: { farmName: "   " },
        }
      );

      assert.equal(blankFarmUpdate.status, 400);

      const invalidProfileDistrict = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: operatorToken,
          body: { district: "Atlantis" },
        }
      );

      assert.equal(invalidProfileDistrict.status, 400);
      pass("profile update validates required operator fields");

      const listUnverified = await request(
        `/api/users?role=operator&verified=false&search=${encodeURIComponent("Updated Test Farm")}&limit=5`,
        { token: adminToken }
      );
      const listUnverifiedData = listUnverified.body.data as {
        users: Record<string, unknown>[];
        pagination: Record<string, number>;
      };

      assert.equal(listUnverified.status, 200);
      assert.ok(
        listUnverifiedData.users.some(
          (user) => user.id === operatorId
        )
      );

      const listedOperator = listUnverifiedData.users.find(
        (user) => user.id === operatorId
      );

      assert.equal(listedOperator?.role, "operator");
      assert.equal(
        listedOperator?.farmName,
        "Updated Test Farm"
      );
      assert.equal(listedOperator?.isVerified, false);
      assert.equal("password" in (listedOperator ?? {}), false);
      assert.equal(listUnverifiedData.pagination.page, 1);
      assert.equal(listUnverifiedData.pagination.limit, 5);
      assert.ok(listUnverifiedData.pagination.total >= 1);
      assert.ok(listUnverifiedData.pagination.totalPages >= 1);

      const listFilteredOut = await request(
        `/api/users?role=user&search=${encodeURIComponent(operatorEmail)}`,
        { token: adminToken }
      );
      const listFilteredOutData = listFilteredOut.body
        .data as { users: Record<string, unknown>[] };

      assert.equal(listFilteredOut.status, 200);
      assert.equal(
        listFilteredOutData.users.some(
          (user) => user.id === operatorId
        ),
        false
      );

      assert.equal(
        (
          await request("/api/users?role=superadmin", {
            token: adminToken,
          })
        ).status,
        400
      );
      assert.equal(
        (
          await request("/api/users?limit=100", {
            token: adminToken,
          })
        ).status,
        400
      );
      pass(
        "admin can list and filter users without sensitive fields"
      );

      const verifyOperator = await request(
        `/api/users/${operatorId}/verify`,
        {
          method: "PATCH",
          token: adminToken,
          body: { isVerified: true },
        }
      );
      const verifiedOperatorData = verifyOperator.body
        .data as Record<string, unknown>;

      assert.equal(verifyOperator.status, 200);
      assert.equal(verifiedOperatorData.role, "operator");
      assert.equal(verifiedOperatorData.isVerified, true);
      assert.equal(
        (await User.findById(operatorId).lean())?.isVerified,
        true
      );
      pass("admin can verify an operator");

      const listVerifiedOperator = await request(
        `/api/users?role=operator&verified=true&search=${encodeURIComponent(operatorEmail)}`,
        { token: adminToken }
      );
      const listVerifiedOperatorData = listVerifiedOperator.body
        .data as { users: Record<string, unknown>[] };

      assert.equal(listVerifiedOperator.status, 200);
      assert.ok(
        listVerifiedOperatorData.users.some(
          (user) => user.id === operatorId
        )
      );

      const listVerifiedOut = await request(
        `/api/users?role=operator&verified=false&search=${encodeURIComponent(operatorEmail)}`,
        { token: adminToken }
      );
      const listVerifiedOutData = listVerifiedOut.body.data as {
        users: Record<string, unknown>[];
      };

      assert.equal(
        listVerifiedOutData.users.some(
          (user) => user.id === operatorId
        ),
        false
      );
      pass(
        "verified filter reflects operator verification status"
      );

      const operatorProfileAfterVerify = await request(
        "/api/users/me",
        {
          method: "PATCH",
          token: operatorToken,
          body: { address: "Updated Farm Road 12" },
        }
      );
      const operatorAfterVerifyData =
        operatorProfileAfterVerify.body.data as Record<
          string,
          unknown
        >;

      assert.equal(operatorProfileAfterVerify.status, 200);
      assert.equal(operatorAfterVerifyData.role, "operator");
      assert.equal(operatorAfterVerifyData.isVerified, true);

      const verifiedOperatorLogin = await login(
        operatorEmail
      );
      const verifiedOperatorToken = await getToken(
        verifiedOperatorLogin.cookie
      );
      const verifiedOperatorPayload = JSON.parse(
        Buffer.from(
          verifiedOperatorToken.split(".")[1],
          "base64url"
        ).toString("utf8")
      ) as Record<string, unknown>;

      assert.equal(
        verifiedOperatorPayload.role,
        "operator"
      );
      assert.equal(
        verifiedOperatorPayload.isVerified,
        true
      );
      pass(
        "verification persists through profile updates and JWT claims"
      );

      const invalidVerifyBody = await request(
        `/api/users/${operatorId}/verify`,
        {
          method: "PATCH",
          token: adminToken,
          body: { isVerified: "yes" },
        }
      );

      assert.equal(invalidVerifyBody.status, 400);

      const verifyNonOperator = await request(
        `/api/users/${buyerId}/verify`,
        {
          method: "PATCH",
          token: adminToken,
          body: { isVerified: true },
        }
      );

      assert.equal(verifyNonOperator.status, 400);
      assert.equal(
        (await User.findById(buyerId).lean())?.isVerified,
        false
      );

      const verifyInvalidId = await request(
        "/api/users/not-an-object-id/verify",
        {
          method: "PATCH",
          token: adminToken,
          body: { isVerified: true },
        }
      );

      assert.equal(verifyInvalidId.status, 400);

      const verifyMissingUser = await request(
        "/api/users/507f1f77bcf86cd799439011/verify",
        {
          method: "PATCH",
          token: adminToken,
          body: { isVerified: true },
        }
      );

      assert.equal(verifyMissingUser.status, 404);
      pass(
        "verification rejects invalid payloads and non-operator targets"
      );

      const revokeVerification = await request(
        `/api/users/${operatorId}/verify`,
        {
          method: "PATCH",
          token: adminToken,
          body: { isVerified: false },
        }
      );

      assert.equal(revokeVerification.status, 200);
      assert.equal(
        (
          revokeVerification.body
            .data as Record<string, unknown>
        ).isVerified,
        false
      );
      assert.equal(
        (await User.findById(operatorId).lean())?.isVerified,
        false
      );
      pass("admin can revoke operator verification");
    } finally {
      await User.updateOne(
        { _id: adminRecord._id },
        { $set: { role: "user" } }
      );
    }

    const signOutResponse = await request(
      "/api/auth/sign-out",
      {
        method: "POST",
        cookie: buyerLogin.cookie,
        body: {},
      }
    );

    assert.equal(signOutResponse.status, 200);

    const afterSignOut = await request(
      "/api/auth/get-session",
      { cookie: buyerLogin.cookie }
    );

    assert.equal(afterSignOut.body.user, undefined);
    assert.equal(afterSignOut.body.session, undefined);

    const tokenAfterSignOut = await request(
      "/api/auth/token",
      { cookie: buyerLogin.cookie }
    );

    assert.equal(tokenAfterSignOut.status, 401);
    pass("logout invalidates the session and token endpoint");

    console.log(`\nAll ${passed} authentication tests passed.`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    await mongoose.disconnect();
    await closeAuthDatabase();
  }
}

try {
  await main();
} catch (error) {
  console.error("Authentication test failed:");
  console.error(
    error instanceof Error ? error.message : error
  );
  process.exitCode = 1;

  try {
    await mongoose.disconnect();
    await closeAuthDatabase();
  } catch {
    // Ignore disconnect errors during failure cleanup.
  }
}
