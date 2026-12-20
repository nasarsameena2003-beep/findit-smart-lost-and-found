import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { computePHashFromGrayscale } from './matching.ts';
import { UPLOADS_DIR } from './db.ts';
import { validateImageMagicBytes } from './security.ts';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Decodes an image buffer to a 32x32 grayscale pixel array and computes its real 64-bit pHash.
 */
export async function computeImagePHash(input: Buffer | string): Promise<string> {
  const { data } = await sharp(input)
    .rotate()
    .resize(32, 32, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (data.length !== 32 * 32) {
    throw new Error(`Unexpected grayscale buffer size: ${data.length}`);
  }
  return computePHashFromGrayscale(data);
}

/**
 * Validates magic bytes & size, normalizes image into a safe UUID JPEG file in uploads/,
 * and returns the relative URL plus computed 64-bit pHash.
 */
export async function processAndStoreUploadedImage(buffer: Buffer): Promise<{
  imageUrl: string;
  phash: string;
  filename: string;
}> {
  if (buffer.length === 0) {
    throw new Error('Image file is empty.');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Image file exceeds the 5 MB upload limit.');
  }
  const detected = validateImageMagicBytes(buffer);
  if (!detected) {
    throw new Error('Only valid JPEG, PNG, and WebP images are accepted.');
  }

  const normalized = await sharp(buffer)
    .rotate()
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer();

  const filename = `${crypto.randomUUID()}.jpg`;
  const targetPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(targetPath, normalized);

  const phash = await computeImagePHash(normalized);
  return {
    imageUrl: `/uploads/${filename}`,
    phash,
    filename,
  };
}
