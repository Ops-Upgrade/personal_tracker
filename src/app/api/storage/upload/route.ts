import { NextRequest } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2Client, R2_BUCKET } from "@/lib/r2";
import { getAuthenticatedUserId } from "../_helpers/auth";
import { apiNoStoreJson } from "@/app/api/_helpers/apiNoStore";
import { assertSameOrigin } from "@/app/api/_helpers/sameOrigin";
import { logError } from "@/lib/logger";

/** R2 object names are always server-generated UUIDs with an .enc extension. */
const FILE_NAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$/i;

/**
 * POST /api/storage/upload
 *
 * Request body (JSON):
 *   fileName: string — generated UUID.enc filename
 *
 * The object key is always documents/{userId}/{fileName} — callers cannot
 * choose a folder.
 *
 * Response (JSON):
 *   url: string — presigned PUT URL (valid for 5 minutes)
 *   key: string — the full object key in R2
 */
export async function POST(request: NextRequest) {
  const originRejection = assertSameOrigin(request);
  if (originRejection) return originRejection;

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return apiNoStoreJson({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { fileName?: string };
  try {
    body = await request.json();
  } catch {
    return apiNoStoreJson({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { fileName } = body;

  if (!fileName) {
    return apiNoStoreJson(
      { error: "Missing required field: fileName" },
      { status: 400 }
    );
  }

  // Validate fileName matches expected pattern: UUID.enc
  if (!FILE_NAME_PATTERN.test(fileName)) {
    return apiNoStoreJson({ error: "Invalid fileName format" }, { status: 400 });
  }

  // Unified documents/ store — the user scope comes from the session only
  const key = `documents/${userId}/${fileName}`;

  let url: string;
  try {
    const command = new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: key,
      ContentType: "application/octet-stream",
    });

    url = await getSignedUrl(getR2Client(), command, { expiresIn: 300 });
  } catch (err) {
    // Opaque 500: the referenceId correlates with the server log line that
    // carries the real detail. Never log the presigned URL or key material.
    const referenceId = logError("api.storage.upload", err, {
      userId,
      fileName,
    });
    return apiNoStoreJson(
      { error: "Storage request failed.", referenceId },
      { status: 500 }
    );
  }

  return apiNoStoreJson({ url, key });
}
