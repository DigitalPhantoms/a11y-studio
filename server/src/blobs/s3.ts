/**
 * Images in any S3-compatible object store: Amazon S3, Cloudflare R2, MinIO,
 * Backblaze B2, Wasabi, DigitalOcean Spaces, Google Cloud Storage (XML API
 * with HMAC keys), Supabase Storage (S3 endpoint), Ceph, and others.
 *
 * Credentials come from the AWS SDK's usual chain (AWS_ACCESS_KEY_ID and
 * AWS_SECRET_ACCESS_KEY, a profile, or an instance or workload role); they
 * stay on the server. Objects are private: the browser gets images only
 * through the API, after the token is checked.
 */
import { createHash } from "node:crypto";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { BlobRepository } from "../types.ts";

export type S3Settings = {
  bucket: string;
  region?: string;
  endpoint?: string;
  forcePathStyle?: boolean;
  prefix?: string;
};

export function createS3Blobs(settings: S3Settings): BlobRepository {
  const client = new S3Client({
    region: settings.region || "us-east-1",
    endpoint: settings.endpoint || undefined,
    forcePathStyle: settings.forcePathStyle,
  });
  const prefix = settings.prefix ? `${settings.prefix.replace(/\/+$/, "")}/` : "";
  const userPrefix = (userId: string) => `${prefix}${createHash("sha256").update(userId).digest("hex")}/`;
  const key = (userId: string, hash: string) => `${userPrefix(userId)}${hash}`;

  return {
    async put(userId, hash, blob) {
      try {
        await client.send(new HeadObjectCommand({ Bucket: settings.bucket, Key: key(userId, hash) }));
        return; // Same hash, same bytes: already stored.
      } catch {
        // Not there yet.
      }
      await client.send(
        new PutObjectCommand({
          Bucket: settings.bucket,
          Key: key(userId, hash),
          Body: blob.bytes,
          ContentType: blob.contentType,
        }),
      );
    },
    async get(userId, hash) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: settings.bucket, Key: key(userId, hash) }));
        if (!result.Body) return null;
        return {
          contentType: result.ContentType ?? "application/octet-stream",
          bytes: await result.Body.transformToByteArray(),
        };
      } catch (error) {
        const name = (error as { name?: string }).name;
        if (name === "NoSuchKey" || name === "NotFound") return null;
        throw error;
      }
    },
    async removeAll(userId) {
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket: settings.bucket, Prefix: userPrefix(userId), ContinuationToken: token }),
        );
        const objects = (page.Contents ?? []).flatMap((item) => (item.Key ? [{ Key: item.Key }] : []));
        if (objects.length > 0) {
          await client.send(new DeleteObjectsCommand({ Bucket: settings.bucket, Delete: { Objects: objects } }));
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
    },
    async usage(userId) {
      let bytes = 0;
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket: settings.bucket, Prefix: userPrefix(userId), ContinuationToken: token }),
        );
        for (const item of page.Contents ?? []) bytes += item.Size ?? 0;
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
      return { bytes };
    },
    async close() {
      client.destroy();
    },
  };
}
