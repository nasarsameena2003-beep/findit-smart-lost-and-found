import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashAnswer,
  hashSecret,
  resolveSafeUploadPath,
  validateImageMagicBytes,
  validatePasswordStrength,
  validateUniversityEmail,
  verifyOwnershipAnswers,
  verifySecret,
} from './security.ts';

test('scrypt password hashing verifies matching secrets and rejects mismatches', () => {
  const hash = hashSecret('FindIt2026!');
  assert.ok(hash.includes(':'));
  assert.notEqual(hash, 'FindIt2026!');
  assert.equal(verifySecret('FindIt2026!', hash), true);
  assert.equal(verifySecret('WrongPass123', hash), false);
});

test('ownership verification normalizes whitespace/case and never leaks hashes', () => {
  const stored = [hashAnswer('Crescent Moon'), hashAnswer('KP-42')];
  const pass = verifyOwnershipAnswers(['  crescent   moon ', 'kp42'], stored);
  assert.equal(pass.passed, true);
  assert.equal(pass.passedCount, 2);

  const fail = verifyOwnershipAnswers(['star icon', 'kp42'], stored);
  assert.equal(fail.passed, false);
  assert.equal(fail.passedCount, 1);
});

test('validateUniversityEmail allows only University of Vavuniya community domains', () => {
  assert.equal(validateUniversityEmail('student@student.vau.ac.lk'), true);
  assert.equal(validateUniversityEmail('lecturer@vau.ac.lk'), true);
  assert.equal(validateUniversityEmail('staff@fas.vau.ac.lk'), true);
  assert.equal(validateUniversityEmail('outsider@gmail.com'), false);
  assert.equal(validateUniversityEmail('spoof@vau.ac.lk.evil.com'), false);
});

test('validatePasswordStrength enforces complexity', () => {
  assert.equal(validatePasswordStrength('Strong123'), null);
  assert.ok(validatePasswordStrength('weak'));
  assert.ok(validatePasswordStrength('alllowercase1'));
});

test('validateImageMagicBytes accepts JPEG/PNG/WebP and rejects arbitrary text', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const fake = Buffer.from('<?php echo "not an image"; ?>');
  assert.equal(validateImageMagicBytes(jpeg), 'jpeg');
  assert.equal(validateImageMagicBytes(png), 'png');
  assert.equal(validateImageMagicBytes(fake), null);
});

test('resolveSafeUploadPath prevents path traversal', () => {
  assert.ok(resolveSafeUploadPath('/tmp/uploads', 'safe-file.jpg'));
  assert.equal(resolveSafeUploadPath('/tmp/uploads', '../../etc/passwd'), null);
  assert.equal(resolveSafeUploadPath('/tmp/uploads', 'foo\0bar.jpg'), null);
});
