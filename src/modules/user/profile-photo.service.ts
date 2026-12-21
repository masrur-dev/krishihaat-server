import config from "../../config";

export const MAX_PROFILE_PHOTO_BYTES = 3 * 1024 * 1024;
const DEFAULT_UPLOAD_FOLDER = "krishihaat/profile-photos";
const UPLOAD_TIMEOUT_MS = 15_000;

type AllowedImageMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export interface ProfilePhotoUploadResult {
  ok: boolean;
  url?: string;
  invalid?: boolean;
  error?: string;
}

function detectImageMime(
  buffer: Buffer
): AllowedImageMime | null {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )
  ) {
    return "image/png";
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

export function isProfilePhotoUploadConfigured(): boolean {
  return Boolean(
    config.profilePhotoUploadEnabled &&
      config.cloudinaryCloudName &&
      config.cloudinaryUploadPreset
  );
}

export async function uploadProfilePhotoToHost(
  buffer: Buffer,
  folder = DEFAULT_UPLOAD_FOLDER
): Promise<ProfilePhotoUploadResult> {
  if (!isProfilePhotoUploadConfigured()) {
    return {
      ok: false,
      error: "Profile photo hosting is not configured",
    };
  }

  if (
    buffer.length === 0 ||
    buffer.length > MAX_PROFILE_PHOTO_BYTES
  ) {
    return {
      ok: false,
      invalid: true,
      error: "Profile photo must be 3 MB or smaller",
    };
  }

  const mime = detectImageMime(buffer);

  if (!mime) {
    return {
      ok: false,
      invalid: true,
      error: "Profile photo must be a JPEG, PNG or WebP image",
    };
  }

  const form = new FormData();
  form.append(
    "file",
    `data:${mime};base64,${buffer.toString("base64")}`
  );
  form.append(
    "upload_preset",
    config.cloudinaryUploadPreset as string
  );
  form.append("folder", folder);

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    UPLOAD_TIMEOUT_MS
  );

  try {
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(
        config.cloudinaryCloudName as string
      )}/image/upload`,
      {
        method: "POST",
        body: form,
        signal: controller.signal,
      }
    );

    const data = (await response
      .json()
      .catch(() => null)) as {
      secure_url?: unknown;
    } | null;

    const secureUrl =
      typeof data?.secure_url === "string"
        ? data.secure_url
        : "";

    let isValidSecureUrl = false;

    try {
      const parsed = new URL(secureUrl);
      isValidSecureUrl =
        parsed.protocol === "https:" &&
        parsed.hostname === "res.cloudinary.com" &&
        parsed.pathname.startsWith(
          `/${config.cloudinaryCloudName}/`
        );
    } catch {
      isValidSecureUrl = false;
    }

    if (!response.ok || !isValidSecureUrl) {
      return {
        ok: false,
        error: "Profile photo upload failed",
      };
    }

    return { ok: true, url: secureUrl };
  } catch {
    return {
      ok: false,
      error: "Profile photo upload failed",
    };
  } finally {
    clearTimeout(timer);
  }
}
