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
    pass("authenticated session can obtain a JWT");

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
