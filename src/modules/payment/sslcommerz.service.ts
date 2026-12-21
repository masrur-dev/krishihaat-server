import config from "../../config";
import { Agent } from "undici";

const SANDBOX_BASE_URL = "https://sandbox.sslcommerz.com";
const LIVE_BASE_URL = "https://securepay.sslcommerz.com";
// The sandbox currently publishes IPv4 only; bound connection and response waits.
const sslcommerzDispatcher = new Agent({
  connect: { family: 4, timeout: 20_000 },
  headersTimeout: 15_000,
  bodyTimeout: 15_000,
});
const SSL_COMMERZ_REQUEST_TIMEOUT_MS = 45_000;

function gatewayBaseUrl(): string {
  return config.sslcommerzSandbox
    ? SANDBOX_BASE_URL
    : LIVE_BASE_URL;
}

export function isSslcommerzConfigured(): boolean {
  return Boolean(
    config.sslcommerzEnabled &&
      config.sslcommerzStoreId &&
      config.sslcommerzStorePassword
  );
}

export interface CreateSslcommerzSessionInput {
  tranId: string;
  amount: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  productName: string;
}

export interface CreateSslcommerzSessionResult {
  ok: boolean;
  gatewayUrl?: string;
  failedReason?: string;
}

export async function createSslcommerzSession(
  input: CreateSslcommerzSessionInput
): Promise<CreateSslcommerzSessionResult> {
  if (
    !isSslcommerzConfigured() ||
    !config.sslcommerzStoreId ||
    !config.sslcommerzStorePassword
  ) {
    return {
      ok: false,
      failedReason: "SSLCommerz is not configured",
    };
  }

  const body = new URLSearchParams({
    store_id: config.sslcommerzStoreId,
    store_passwd: config.sslcommerzStorePassword,
    total_amount: input.amount.toFixed(2),
    currency: "BDT",
    tran_id: input.tranId,
    success_url: config.sslcommerzSuccessUrl,
    fail_url: config.sslcommerzFailUrl,
    cancel_url: config.sslcommerzCancelUrl,
    ipn_url: config.sslcommerzIpnUrl,
    cus_name: input.customerName || "KrishiHaat Buyer",
    cus_email:
      input.customerEmail || "buyer@krishihaat.local",
    cus_phone: input.customerPhone || "01700000000",
    cus_add1: "Bangladesh",
    cus_city: "Dhaka",
    cus_country: "Bangladesh",
    shipping_method: "NO",
    product_name: input.productName.slice(0, 250),
    product_category: "Agriculture",
    product_profile: "general",
    num_of_item: "1",
  });

  try {
    const response = await fetch(
      `${gatewayBaseUrl()}/gwprocess/v4/api.php`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
        dispatcher: sslcommerzDispatcher,
        signal: AbortSignal.timeout(SSL_COMMERZ_REQUEST_TIMEOUT_MS),
      } as RequestInit & { dispatcher: Agent }
    );

    const data = (await response
      .json()
      .catch(() => null)) as Record<string, unknown> | null;

    if (!response.ok || !data) {
      console.error("SSLCommerz session response failed", {
        environment: config.sslcommerzSandbox
          ? "sandbox"
          : "live",
        httpStatus: response.status,
        contentType:
          response.headers.get("content-type") ?? "unknown",
        jsonReceived: Boolean(data),
      });
      return {
        ok: false,
        failedReason:
          "SSLCommerz session request failed",
      };
    }

    if (
      data.status !== "SUCCESS" ||
      typeof data.GatewayPageURL !== "string" ||
      !data.GatewayPageURL
    ) {
      console.warn("SSLCommerz rejected session request", {
        environment: config.sslcommerzSandbox
          ? "sandbox"
          : "live",
        providerStatus:
          typeof data.status === "string"
            ? data.status
            : "unknown",
      });
      return {
        ok: false,
        failedReason:
          typeof data.failedreason === "string"
            ? data.failedreason
            : "SSLCommerz session was rejected",
      };
    }

    return { ok: true, gatewayUrl: data.GatewayPageURL };
  } catch (error) {
    const cause =
      error instanceof Error &&
      typeof error.cause === "object" &&
      error.cause !== null
        ? (error.cause as { code?: unknown }).code
        : undefined;

    console.error("SSLCommerz session transport failed", {
      environment: config.sslcommerzSandbox
        ? "sandbox"
        : "live",
      errorName:
        error instanceof Error ? error.name : "UnknownError",
      networkCode:
        typeof cause === "string" && /^[A-Z0-9_]+$/.test(cause)
          ? cause
          : undefined,
    });
    return {
      ok: false,
      failedReason: "SSLCommerz session request failed",
    };
  }
}

export interface ValidateSslcommerzResult {
  valid: boolean;
  amount?: number;
  currency?: string;
  tranId?: string;
  status?: string;
}

export async function validateSslcommerzPayment(
  valId: string
): Promise<ValidateSslcommerzResult> {
  if (
    !isSslcommerzConfigured() ||
    !config.sslcommerzStoreId ||
    !config.sslcommerzStorePassword
  ) {
    return { valid: false };
  }

  const params = new URLSearchParams({
    val_id: valId,
    store_id: config.sslcommerzStoreId,
    store_passwd: config.sslcommerzStorePassword,
    format: "json",
  });

  try {
    const response = await fetch(
      `${gatewayBaseUrl()}/validator/api/validationserverAPI.php?${params.toString()}`,
      {
        dispatcher: sslcommerzDispatcher,
        signal: AbortSignal.timeout(SSL_COMMERZ_REQUEST_TIMEOUT_MS),
      } as RequestInit & { dispatcher: Agent }
    );

    const data = (await response
      .json()
      .catch(() => null)) as Record<string, unknown> | null;

    if (!response.ok || !data) {
      return { valid: false };
    }

    const status =
      typeof data.status === "string" ? data.status : "";

    return {
      valid: status === "VALID" || status === "VALIDATED",
      amount:
        data.amount !== undefined
          ? Number(data.amount)
          : undefined,
      currency:
        typeof data.currency === "string"
          ? data.currency
          : undefined,
      tranId:
        typeof data.tran_id === "string"
          ? data.tran_id
          : undefined,
      status,
    };
  } catch {
    return { valid: false };
  }
}
