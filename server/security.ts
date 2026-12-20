import crypto from 'node:crypto';
import path from 'node:path';

const ALLOWED_UNIVERSITY_DOMAINS = [
  'vau.ac.lk',
  'student.vau.ac.lk',
  'staff.vau.ac.lk',
  'fas.vau.ac.lk',
  'fbs.vau.ac.lk',
  'fts.vau.ac.lk',
];

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(plain: string, stored: string): boolean {
  if (!plain || !stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(plain, salt, keyBuf.length);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function normalizeAnswer(answer: string): string {
  return answer
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

export function hashAnswer(answer: string): string {
  return hashSecret(normalizeAnswer(answer));
}

export function verifyOwnershipAnswers(
  submittedAnswers: string[],
  storedHashes: string[]
): { passedCount: number; totalCount: number; passed: boolean; results: boolean[] } {
  const totalCount = storedHashes.length;
  const results = storedHashes.map((hash, idx) => {
    const submitted = submittedAnswers[idx] ?? '';
    const norm = normalizeAnswer(submitted);
    if (!norm) return false;
    return verifySecret(norm, hash);
  });
  const passedCount = results.filter(Boolean).length;
  const required = totalCount === 0 ? 1 : totalCount;
  return {
    passedCount,
    totalCount,
    passed: passedCount >= required,
    results,
  };
}

export function validateUniversityEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  const parts = trimmed.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length < 2 || !/^[a-z0-9._-]+$/.test(local)) return false;
  return ALLOWED_UNIVERSITY_DOMAINS.includes(domain) || domain.endsWith('.vau.ac.lk');
}

export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include uppercase, lowercase, and numeric characters.';
  }
  return null;
}

export function createSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateReferenceId(prefix: 'LST' | 'FND' | 'CLM'): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}

export function validateImageMagicBytes(buffer: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function resolveSafeUploadPath(uploadsDir: string, filename: string): string | null {
  if (!filename || filename.includes('\0') || filename.includes('..')) return null;
  const baseName = path.basename(filename);
  const resolvedBase = path.resolve(uploadsDir);
  const resolvedTarget = path.resolve(resolvedBase, baseName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
  return resolvedTarget;
}

export function isSafeImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return url.startsWith('/uploads/') || url.startsWith('/src/assets/images/');
}
