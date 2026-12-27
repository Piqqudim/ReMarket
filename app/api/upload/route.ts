import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { readBytesBodyLimited } from "@/lib/request-body";

export const runtime = "nodejs";

const MAX_SIZE = 5 * 1024 * 1024;

/*
 * Multipart/form-data contains some overhead
 * around the actual file, so allow a little more
 * than the 5MB file limit at the request level.
 */
const MAX_REQUEST_BODY_SIZE =
  6 * 1024 * 1024;

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function configureCloudinary(): boolean {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) return false;

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });
  return true;
}

async function requireAuthenticatedUploader(): Promise<{ authorized: true } | { authorized: false; response: NextResponse }> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;

  if (typeof userId !== "string" || !userId.trim()) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Sign in before uploading images." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, accountStatus: true, emailVerifiedAt: true },
  });

  if (!user) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Your account could not be verified. Sign in again." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }

  if (
    (user.role !== "ADMIN" && user.role !== "BUYER" && user.role !== "SELLER") ||
    (user.role !== "ADMIN" && user.accountStatus !== "ACTIVE") ||
    (user.role !== "ADMIN" && !user.emailVerifiedAt)
  ) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Your account is not allowed to upload images." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }

  return { authorized: true };
}

/*
 * -----------------------------------------
 * FILE SIGNATURE VALIDATION
 * -----------------------------------------
 *
 * Do not rely only on File.type because it is
 * supplied by the client.
 *
 * JPEG:
 * FF D8 FF
 *
 * PNG:
 * 89 50 4E 47 0D 0A 1A 0A
 *
 * WebP:
 * RIFF .... WEBP
 */

function detectImageType(
  bytes: Uint8Array
):
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | null {
  /*
   * JPEG
   */
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }

  /*
   * PNG
   */
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  /*
   * WebP
   *
   * Bytes 0-3  = RIFF
   * Bytes 8-11 = WEBP
   */
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

function getResponseHeaders(
  rateLimitHeaders: Headers
): Headers {
  const headers =
    new Headers(rateLimitHeaders);

  headers.set(
    "Cache-Control",
    "no-store"
  );

  return headers;
}

export async function POST(
  request: NextRequest
) {
  const auth = await requireAuthenticatedUploader();
  if (!auth.authorized) return auth.response;

  const rateLimit =
    checkPublicRateLimit(
      request,
      "upload"
    );

  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error:
          "Too many uploads. Please try again shortly.",
      },
      {
        status: 429,
        headers: getResponseHeaders(
          rateLimit.headers
        ),
      }
    );
  }

  try {
    if (!configureCloudinary()) {
      return NextResponse.json(
        { error: "Image storage is not configured. Contact the system administrator." },
        { status: 503, headers: getResponseHeaders(rateLimit.headers) },
      );
    }

    // Enforce the multipart request cap while streaming, including requests
    // that omit Content-Length, before formData() parses the body.
    const uploadBody = await readBytesBodyLimited(request, MAX_REQUEST_BODY_SIZE);
    if (!uploadBody.ok) {
      return NextResponse.json(
        { error: uploadBody.reason === "too_large" ? "Upload request is too large." : "Unable to read upload request." },
        { status: uploadBody.reason === "too_large" ? 413 : 400, headers: getResponseHeaders(rateLimit.headers) },
      );
    }

    // Copy into a concrete ArrayBuffer: Uint8Array<ArrayBufferLike> is not
    // accepted as BodyInit by newer TypeScript DOM definitions.
    const multipartBody = new ArrayBuffer(uploadBody.bytes.byteLength);
    new Uint8Array(multipartBody).set(uploadBody.bytes);
    const multipartRequest = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: multipartBody,
    });
    const formData = await multipartRequest.formData();

    /*
     * Only one file is expected.
     */
    const file =
      formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          error:
            "No valid file provided.",
        },
        {
          status: 400,
          headers:
            getResponseHeaders(
              rateLimit.headers
            ),
        }
      );
    }

    /*
     * Basic size checks before reading file data.
     */
    if (file.size === 0) {
      return NextResponse.json(
        {
          error:
            "The uploaded image is empty.",
        },
        {
          status: 400,
          headers:
            getResponseHeaders(
              rateLimit.headers
            ),
        }
      );
    }

    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        {
          error:
            "Each image must be 5MB or smaller.",
        },
        {
          status: 400,
          headers:
            getResponseHeaders(
              rateLimit.headers
            ),
        }
      );
    }

    /*
     * The client MIME type is still useful as an
     * initial check, but it is NOT trusted as the
     * final file-type validation.
     */
    if (!ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        {
          error:
            "Only JPEG, PNG, and WebP images are allowed.",
        },
        {
          status: 400,
          headers:
            getResponseHeaders(
              rateLimit.headers
            ),
        }
      );
    }

    /*
     * Read only the first 12 bytes to determine the
     * actual file format.
     *
     * This avoids buffering the whole image into RAM.
     */
    const signatureBuffer =
      await file
        .slice(0, 12)
        .arrayBuffer();

    const detectedType =
      detectImageType(
        new Uint8Array(
          signatureBuffer
        )
      );

    if (!detectedType) {
      return NextResponse.json(
        {
          error:
            "The uploaded file is not a supported image.",
        },
        {
          status: 400,
          headers:
            getResponseHeaders(
              rateLimit.headers
            ),
        }
      );
    }

    /*
     * Require the declared MIME type to agree with
     * the actual file signature.
     */
    if (detectedType !== file.type) {
      return NextResponse.json(
        {
          error:
            "The uploaded image type could not be verified.",
        },
        {
          status: 400,
          headers:
            getResponseHeaders(
              rateLimit.headers
            ),
        }
      );
    }

    /*
     * -----------------------------------------
     * CLOUDINARY UPLOAD
     * -----------------------------------------
     *
     * Stream the file instead of converting the
     * complete image to a Buffer first.
     */
    const result =
      await new Promise<{
        secure_url: string;
        public_id: string;
      }>((resolve, reject) => {
        const uploadStream =
          cloudinary.uploader.upload_stream(
            {
              folder: "ReMarket",
              resource_type: "image",
            },
            (
              uploadError,
              uploadResult
            ) => {
              if (uploadError) {
                reject(uploadError);
                return;
              }

              if (!uploadResult) {
                reject(
                  new Error(
                    "Cloudinary returned no result."
                  )
                );

                return;
              }

              if (
                !uploadResult.secure_url ||
                !uploadResult.public_id
              ) {
                reject(
                  new Error(
                    "Cloudinary returned an incomplete result."
                  )
                );

                return;
              }

              resolve({
                secure_url:
                  uploadResult.secure_url,

                public_id:
                  uploadResult.public_id,
              });
            }
          );

        try {
          const nodeStream =
            Readable.fromWeb(
              file.stream() as any
            );

          nodeStream.on(
            "error",
            (streamError) => {
              uploadStream.destroy(
                streamError
              );

              reject(streamError);
            }
          );

          uploadStream.on(
            "error",
            reject
          );

          nodeStream.pipe(
            uploadStream
          );
        } catch (streamError) {
          uploadStream.destroy();

          reject(streamError);
        }
      });

    return NextResponse.json(
      {
        url: result.secure_url,

        publicId:
          result.public_id,
      },
      {
        status: 201,
        headers:
          getResponseHeaders(
            rateLimit.headers
          ),
      }
    );
  } catch (error) {
    console.error(
      "Image upload error:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Image upload failed.",
      },
      {
        status: 500,
        headers:
          getResponseHeaders(
            rateLimit.headers
          ),
      }
    );
  }
}