import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  createNotification,
  db,
  getMatchingSettings,
  initSchema,
  logAudit,
  recordStatusHistory,
  UPLOADS_DIR,
} from './server/db.ts';
import { MAX_IMAGE_BYTES, processAndStoreUploadedImage } from './server/image.ts';
import {
  computeCombinedMatch,
  escapeCsvCell,
  evaluateDataset,
  type EvalPairInput,
  type VariationType,
} from './server/matching.ts';
import {
  createSessionToken,
  generateReferenceId,
  hashAnswer,
  hashSecret,
  hashToken,
  resolveSafeUploadPath,
  validatePasswordStrength,
  validateUniversityEmail,
  verifyOwnershipAnswers,
  verifySecret,
} from './server/security.ts';
import { ensureEvaluationPlanDataset, seedIfEmpty } from './server/seed.ts';

dotenv.config();

interface SafeUser {
  id: number;
  full_name: string;
  reg_number: string;
  email: string;
  department: string;
  role: 'Student' | 'Academic Staff' | 'Non-Academic Staff' | 'Administrator';
  contact_number: string;
  account_status: 'pending' | 'approved' | 'rejected' | 'deactivated';
  created_at: string;
}

interface AuthRequest extends Request {
  user?: SafeUser;
}

const VALID_CATEGORIES = new Set([
  'ID Cards',
  'Books and Notes',
  'Mobile Phones',
  'Laptops and Electronics',
  'Bags',
  'Wallets',
  'Keys',
  'Water Bottles',
  'Clothing',
  'Accessories',
  'Other',
]);

const VALID_ROLES = new Set(['Student', 'Academic Staff', 'Non-Academic Staff']);
const VALID_ITEM_STATUSES = new Set(['Open', 'Claim Pending', 'Verified', 'Returned', 'Rejected']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
});

function toSafeUser(row: Record<string, unknown>): SafeUser {
  return {
    id: Number(row.id),
    full_name: String(row.full_name),
    reg_number: String(row.reg_number),
    email: String(row.email),
    department: String(row.department),
    role: row.role as SafeUser['role'],
    contact_number: String(row.contact_number),
    account_status: row.account_status as SafeUser['account_status'],
    created_at: String(row.created_at),
  };
}

function getAdminSetupState(): { adminNeedsSetup: boolean; envOverrideActive: boolean } {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    return { adminNeedsSetup: false, envOverrideActive: true };
  }
  const admin = db
    .prepare(`SELECT password_hash FROM users WHERE role = 'Administrator' ORDER BY id ASC LIMIT 1`)
    .get() as { password_hash: string } | undefined;
  return {
    adminNeedsSetup: !admin || !admin.password_hash,
    envOverrideActive: false,
  };
}

function createSessionForUser(userId: number): string {
  const token = createSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`).run(
    tokenHash,
    userId,
    expiresAt
  );
  return token;
}

function extractBearerUser(req: Request): SafeUser | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;
  if (!row) return null;
  const user = toSafeUser(row);
  if (user.account_status === 'deactivated') return null;
  return user;
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const user = extractBearerUser(req);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to access this resource.' });
    return;
  }
  req.user = user;
  next();
}

function requireApproved(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user!.account_status !== 'approved') {
      res.status(403).json({
        error: `Your account status is "${req.user!.account_status}". An administrator must approve your account before using this feature.`,
      });
      return;
    }
    next();
  });
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user!.role !== 'Administrator') {
      res.status(403).json({ error: 'Administrator privileges are required.' });
      return;
    }
    next();
  });
}

function loadEvalDatasetRows(): EvalPairInput[] {
  const rows = db.prepare(`SELECT * FROM match_evaluation_dataset ORDER BY query_group ASC, id ASC`).all() as Array<
    Record<string, unknown>
  >;
  return rows.map((r) => ({
    id: Number(r.id),
    queryGroup: String(r.query_group),
    label: String(r.label),
    variationType: (String(r.variation_type ?? 'original') as VariationType),
    notes: String(r.notes ?? ''),
    lostItemName: String(r.lost_item_name),
    foundItemName: String(r.found_item_name),
    lostImageUrl: String(r.lost_image_url),
    foundImageUrl: String(r.found_image_url),
    lostPhash: String(r.lost_phash),
    foundPhash: String(r.found_phash),
    lostMeta: {
      category: String(r.lost_category),
      colour: String(r.lost_colour),
      brand: String(r.lost_brand ?? ''),
      location: String(r.lost_location),
      description: String(r.lost_description),
    },
    foundMeta: {
      category: String(r.found_category),
      colour: String(r.found_colour),
      brand: String(r.found_brand ?? ''),
      location: String(r.found_location),
      description: String(r.found_description),
    },
    isRelevant: Number(r.is_relevant) === 1,
  }));
}

function computeMatchesForItem(itemRow: Record<string, unknown>, includeLow = false) {
  const settings = getMatchingSettings();
  const oppositeType = itemRow.type === 'lost' ? 'found' : 'lost';
  const candidates = db
    .prepare(
      `SELECT i.*, u.full_name as reporter_name, u.department as reporter_department
       FROM items i
       JOIN users u ON u.id = i.reporter_id
       WHERE i.type = ? AND i.status != 'Rejected'
       ORDER BY i.created_at DESC`
    )
    .all(oppositeType) as Array<Record<string, unknown>>;

  const results = candidates
    .map((cand) => {
      const lost = itemRow.type === 'lost' ? itemRow : cand;
      const found = itemRow.type === 'found' ? itemRow : cand;
      const score = computeCombinedMatch({
        lostHash: lost.phash ? String(lost.phash) : null,
        foundHash: found.phash ? String(found.phash) : null,
        lostMeta: {
          title: String(lost.name),
          category: String(lost.category),
          colour: String(lost.colour),
          brand: String(lost.brand ?? ''),
          location: String(lost.location),
          description: String(lost.description),
        },
        foundMeta: {
          title: String(found.name),
          category: String(found.category),
          colour: String(found.colour),
          brand: String(found.brand ?? ''),
          location: String(found.location),
          description: String(found.description),
        },
        config: settings,
      });

      return {
        lostItem: {
          id: Number(lost.id),
          reference_id: String(lost.reference_id),
          reporter_id: Number(lost.reporter_id),
          name: String(lost.name),
          category: String(lost.category),
          colour: String(lost.colour),
          brand: String(lost.brand ?? ''),
          location: String(lost.location),
          event_date: String(lost.event_date),
          description: String(lost.description),
          image_url: lost.image_url ? String(lost.image_url) : null,
          phash: lost.phash ? String(lost.phash) : null,
          status: String(lost.status),
        },
        foundItem: {
          id: Number(found.id),
          reference_id: String(found.reference_id),
          reporter_id: Number(found.reporter_id),
          name: String(found.name),
          category: String(found.category),
          colour: String(found.colour),
          brand: String(found.brand ?? ''),
          location: String(found.location),
          event_date: String(found.event_date),
          description: String(found.description),
          image_url: found.image_url ? String(found.image_url) : null,
          phash: found.phash ? String(found.phash) : null,
          status: String(found.status),
        },
        ...score,
      };
    })
    .filter((m) => includeLow || m.overallScore >= settings.minScoreThreshold)
    .sort((a, b) => b.overallScore - a.overallScore)
    .map((m, idx) => ({ ...m, rank: idx + 1 }));

  return results;
}

async function start(): Promise<void> {
  initSchema();
  await seedIfEmpty();
  await ensureEvaluationPlanDataset();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Serve uploaded images safely (confined strictly to UPLOADS_DIR)
  app.get('/uploads/:filename', (req: Request, res: Response) => {
    const safePath = resolveSafeUploadPath(UPLOADS_DIR, String(req.params.filename));
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(safePath);
  });

  // Public stats calculated directly from real SQLite records
  app.get('/api/stats/public', (_req: Request, res: Response) => {
    const totalLost = (db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE type = 'lost'`).get() as { cnt: number }).cnt;
    const totalFound = (db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE type = 'found'`).get() as { cnt: number }).cnt;
    const returned = (db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE status = 'Returned'`).get() as { cnt: number }).cnt;
    const active = (
      db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE status IN ('Open', 'Claim Pending', 'Verified')`).get() as {
        cnt: number;
      }
    ).cnt;
    res.json({ totalLost, totalFound, returned, active });
  });

  // Auth status / first-run admin bootstrap status
  app.get('/api/auth/setup-status', (_req: Request, res: Response) => {
    res.json(getAdminSetupState());
  });

  // One-time first-run administrator password claim (locks itself once claimed or when ADMIN_PASSWORD env is set)
  app.post('/api/auth/claim-admin', (req: Request, res: Response) => {
    const state = getAdminSetupState();
    if (!state.adminNeedsSetup) {
      res.status(403).json({ error: 'Administrator credentials are already configured.' });
      return;
    }
    const password = String(req.body?.password ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');
    const fullName = String(req.body?.fullName ?? 'University Administrator').trim();

    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }
    const strengthErr = validatePasswordStrength(password);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }

    const hash = hashSecret(password);
    db.prepare(
      `UPDATE users SET password_hash = ?, full_name = ?, updated_at = datetime('now')
       WHERE role = 'Administrator' AND (password_hash = '' OR password_hash IS NULL)`
    ).run(hash, fullName || 'University Administrator');

    const admin = db.prepare(`SELECT * FROM users WHERE role = 'Administrator' ORDER BY id ASC LIMIT 1`).get() as Record<
      string,
      unknown
    >;
    const token = createSessionForUser(Number(admin.id));
    logAudit(Number(admin.id), String(admin.full_name), 'ADMIN_CLAIMED', 'Initial administrator credentials claimed via first-run setup.');
    res.status(201).json({ token, user: toSafeUser(admin) });
  });

  // Register university community member (pending admin approval)
  app.post('/api/auth/register', (req: Request, res: Response) => {
    const fullName = String(req.body?.fullName ?? '').trim();
    const regNumber = String(req.body?.regNumber ?? '').trim().toUpperCase();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const department = String(req.body?.department ?? '').trim();
    const role = String(req.body?.role ?? '').trim();
    const contactNumber = String(req.body?.contactNumber ?? '').trim();
    const password = String(req.body?.password ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');

    if (!fullName || !regNumber || !email || !department || !contactNumber) {
      res.status(400).json({ error: 'All registration fields are required.' });
      return;
    }
    if (!VALID_ROLES.has(role)) {
      res.status(400).json({ error: 'Please select a valid university role.' });
      return;
    }
    if (!validateUniversityEmail(email)) {
      res.status(400).json({ error: 'Registration is restricted to University of Vavuniya email addresses (@vau.ac.lk).' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Password and confirm password do not match.' });
      return;
    }
    const strengthErr = validatePasswordStrength(password);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }

    const exists = db
      .prepare(`SELECT id FROM users WHERE email = ? OR reg_number = ?`)
      .get(email, regNumber);
    if (exists) {
      res.status(409).json({ error: 'An account with this email or registration number already exists.' });
      return;
    }

    const passwordHash = hashSecret(password);
    const result = db
      .prepare(
        `INSERT INTO users (full_name, reg_number, email, department, role, contact_number, password_hash, account_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .run(fullName, regNumber, email, department, role, contactNumber, passwordHash);

    const newUserId = Number(result.lastInsertRowid);
    const admins = db.prepare(`SELECT id FROM users WHERE role = 'Administrator'`).all() as Array<{ id: number }>;
    for (const adm of admins) {
      createNotification(
        adm.id,
        'New account approval required',
        `${fullName} (${regNumber}, ${role}) registered and is awaiting approval.`,
        'account'
      );
    }
    logAudit(newUserId, fullName, 'ACCOUNT_REGISTERED', `Registered ${role} account (${regNumber}) pending approval.`);
    res.status(201).json({
      message: 'Registration submitted. Your account is pending administrator approval before protected features unlock.',
    });
  });

  // Login
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as Record<string, unknown> | undefined;
    if (!row) {
      logAudit(null, email, 'LOGIN_FAILED', 'Failed login attempt (unknown email).');
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    let valid = false;
    const envAdminPass = process.env.ADMIN_PASSWORD?.trim();
    if (row.role === 'Administrator' && envAdminPass && password === envAdminPass) {
      valid = true;
    } else if (row.password_hash) {
      valid = verifySecret(password, String(row.password_hash));
    }

    if (!valid) {
      logAudit(Number(row.id), String(row.full_name), 'LOGIN_FAILED', 'Failed login attempt (incorrect password).');
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = toSafeUser(row);
    if (user.account_status === 'deactivated') {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }

    const token = createSessionForUser(user.id);
    logAudit(user.id, user.full_name, 'LOGIN_SUCCESS', `${user.role} signed in.`);
    res.json({ token, user });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res: Response) => {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      const tokenHash = hashToken(header.slice('Bearer '.length).trim());
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    }
    logAudit(req.user!.id, req.user!.full_name, 'LOGOUT', 'Signed out of session.');
    res.json({ message: 'Signed out.' });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
    res.json({ user: req.user });
  });

  // Profile management
  app.put('/api/auth/profile', requireAuth, (req: AuthRequest, res: Response) => {
    const fullName = String(req.body?.fullName ?? '').trim();
    const department = String(req.body?.department ?? '').trim();
    const contactNumber = String(req.body?.contactNumber ?? '').trim();
    if (!fullName || !department || !contactNumber) {
      res.status(400).json({ error: 'Name, department, and contact number are required.' });
      return;
    }
    db.prepare(
      `UPDATE users SET full_name = ?, department = ?, contact_number = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(fullName, department, contactNumber, req.user!.id);
    const updated = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.user!.id) as Record<string, unknown>;
    logAudit(req.user!.id, fullName, 'PROFILE_UPDATED', 'Updated personal contact details.');
    res.json({ user: toSafeUser(updated) });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthRequest, res: Response) => {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');

    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New passwords do not match.' });
      return;
    }
    const strengthErr = validatePasswordStrength(newPassword);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }

    const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(req.user!.id) as {
      password_hash: string;
    };
    if (!verifySecret(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashSecret(newPassword),
      req.user!.id
    );
    logAudit(req.user!.id, req.user!.full_name, 'PASSWORD_CHANGED', 'Changed account password.');
    res.json({ message: 'Password updated successfully.' });
  });

  // Local prototype password reset workflow (issues a short-lived single-use reset token)
  app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const regNumber = String(req.body?.regNumber ?? '').trim().toUpperCase();
    if (!email || !regNumber) {
      res.status(400).json({ error: 'Please provide both university email and registration number / staff ID.' });
      return;
    }
    const row = db
      .prepare(`SELECT id, full_name FROM users WHERE email = ? AND reg_number = ?`)
      .get(email, regNumber) as { id: number; full_name: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'No matching university account was found for those details.' });
      return;
    }
    const token = createSessionToken().slice(0, 12).toUpperCase();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 15).toISOString();
    db.prepare(`INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(
      row.id,
      hashToken(token),
      expiresAt
    );
    logAudit(row.id, row.full_name, 'RESET_TOKEN_ISSUED', 'Local prototype password reset token generated.');
    res.json({
      message: 'Local prototype reset token issued (valid for 15 minutes).',
      prototypeResetToken: token,
      expiresAt,
    });
  });

  app.post('/api/auth/reset-password', (req: Request, res: Response) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const token = String(req.body?.token ?? '').trim().toUpperCase();
    const newPassword = String(req.body?.newPassword ?? '');
    const strengthErr = validatePasswordStrength(newPassword);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }
    const user = db.prepare(`SELECT id, full_name FROM users WHERE email = ?`).get(email) as
      | { id: number; full_name: string }
      | undefined;
    if (!user) {
      res.status(400).json({ error: 'Invalid reset token or email.' });
      return;
    }
    const record = db
      .prepare(
        `SELECT id FROM password_reset_tokens
         WHERE user_id = ? AND token_hash = ? AND used = 0 AND expires_at > datetime('now')
         ORDER BY id DESC LIMIT 1`
      )
      .get(user.id, hashToken(token)) as { id: number } | undefined;
    if (!record) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }
    db.prepare(`UPDATE password_reset_tokens SET used = 1 WHERE id = ?`).run(record.id);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashSecret(newPassword),
      user.id
    );
    logAudit(user.id, user.full_name, 'PASSWORD_RESET', 'Password reset using verified local token.');
    res.json({ message: 'Password reset successfully. You may now sign in.' });
  });

  // Public Browse & Search Items (never exposes private verification answers!)
  app.get('/api/items', (req: Request, res: Response) => {
    const search = String(req.query.q ?? '').trim();
    const category = String(req.query.category ?? '').trim();
    const location = String(req.query.location ?? '').trim();
    const type = String(req.query.type ?? '').trim();
    const dateFrom = String(req.query.dateFrom ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(24, Math.max(1, Number.parseInt(String(req.query.limit ?? '9'), 10) || 9));
    const offset = (page - 1) * limit;

    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (search) {
      clauses.push(`(i.name LIKE ? OR i.description LIKE ? OR i.brand LIKE ? OR i.reference_id LIKE ?)`);
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern);
    }
    if (category && category !== 'All') {
      clauses.push(`i.category = ?`);
      params.push(category);
    }
    if (location) {
      clauses.push(`i.location LIKE ?`);
      params.push(`%${location}%`);
    }
    if (type === 'lost' || type === 'found') {
      clauses.push(`i.type = ?`);
      params.push(type);
    }
    if (dateFrom) {
      clauses.push(`i.event_date >= ?`);
      params.push(dateFrom);
    }
    if (status && status !== 'All') {
      clauses.push(`i.status = ?`);
      params.push(status);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = (
      db.prepare(`SELECT COUNT(*) as cnt FROM items i ${whereSql}`).get(...params) as { cnt: number }
    ).cnt;

    const rows = db
      .prepare(
        `SELECT i.id, i.reference_id, i.reporter_id, i.type, i.name, i.category, i.description,
                i.brand, i.colour, i.event_date, i.location, i.image_url, i.phash,
                i.additional_details, i.status, i.created_at, i.updated_at,
                u.department as reporter_department, u.role as reporter_role
         FROM items i
         JOIN users u ON u.id = i.reporter_id
         ${whereSql}
         ORDER BY i.created_at DESC, i.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({ items: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
  });

  app.get('/api/items/:id', (req: Request, res: Response) => {
    const id = Number.parseInt(String(req.params.id), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    const item = db
      .prepare(
        `SELECT i.id, i.reference_id, i.reporter_id, i.type, i.name, i.category, i.description,
                i.brand, i.colour, i.event_date, i.location, i.image_url, i.phash,
                i.additional_details, i.status, i.created_at, i.updated_at,
                u.department as reporter_department, u.role as reporter_role
         FROM items i
         JOIN users u ON u.id = i.reporter_id
         WHERE i.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!item) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }

    // NEVER return answer_hash or private answers! Only question_text is returned.
    const questions = db
      .prepare(`SELECT id, question_text, sort_order FROM ownership_questions WHERE item_id = ? ORDER BY sort_order ASC`)
      .all(id);

    const history = db
      .prepare(
        `SELECT h.id, h.previous_status, h.new_status, h.remarks, h.created_at, u.full_name as changed_by_name
         FROM item_status_history h
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.item_id = ?
         ORDER BY h.created_at DESC, h.id DESC`
      )
      .all(id);

    const matches = computeMatchesForItem(item, false).slice(0, 5);
    res.json({ item, questionPrompts: questions, statusHistory: history, possibleMatches: matches });
  });

  // Report Lost Item (image optional, >=2 private verification Q&As required)
  app.post('/api/items/lost', requireApproved, upload.single('image'), async (req: AuthRequest, res: Response) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const category = String(req.body?.category ?? '').trim();
      const description = String(req.body?.description ?? '').trim();
      const brand = String(req.body?.brand ?? '').trim();
      const colour = String(req.body?.colour ?? '').trim();
      const eventDate = String(req.body?.eventDate ?? '').trim();
      const location = String(req.body?.location ?? '').trim();
      const additionalDetails = String(req.body?.additionalDetails ?? '').trim();

      let rawQuestions: Array<{ question: string; answer: string }> = [];
      try {
        const parsed = JSON.parse(String(req.body?.questions ?? '[]'));
        if (Array.isArray(parsed)) rawQuestions = parsed;
      } catch {
        rawQuestions = [];
      }

      if (!name || !VALID_CATEGORIES.has(category) || !description || !colour || !eventDate || !location) {
        res.status(400).json({ error: 'Please fill in all required lost item fields with valid values.' });
        return;
      }

      const validQuestions = rawQuestions.filter(
        (q) => q && String(q.question ?? '').trim().length >= 5 && String(q.answer ?? '').trim().length >= 1
      );
      if (validQuestions.length < 2) {
        res.status(400).json({ error: 'At least two private ownership verification questions and answers are required.' });
        return;
      }

      let imageUrl: string | null = null;
      let phash: string | null = null;
      if (req.file) {
        const processed = await processAndStoreUploadedImage(req.file.buffer);
        imageUrl = processed.imageUrl;
        phash = processed.phash;
      }

      const refId = generateReferenceId('LST');
      const result = db
        .prepare(
          `INSERT INTO items (
            reference_id, reporter_id, type, name, category, description, brand, colour,
            event_date, location, image_url, phash, additional_details, status
          ) VALUES (?, ?, 'lost', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open')`
        )
        .run(
          refId,
          req.user!.id,
          name,
          category,
          description,
          brand,
          colour,
          eventDate,
          location,
          imageUrl,
          phash,
          additionalDetails
        );

      const itemId = Number(result.lastInsertRowid);
      const insertQ = db.prepare(
        `INSERT INTO ownership_questions (item_id, question_text, answer_hash, sort_order) VALUES (?, ?, ?, ?)`
      );
      validQuestions.forEach((q, idx) => {
        insertQ.run(itemId, String(q.question).trim(), hashAnswer(String(q.answer)), idx);
      });

      recordStatusHistory(itemId, null, 'Open', req.user!.id, 'Lost item report submitted');
      createNotification(
        req.user!.id,
        'Lost report submitted',
        `Your lost report ${refId} (${name}) is now active and scanned for possible matches.`,
        'report',
        itemId
      );
      logAudit(req.user!.id, req.user!.full_name, 'LOST_REPORT_CREATED', `Created lost report ${refId}: ${name}.`);

      const itemRow = db.prepare(`SELECT * FROM items WHERE id = ?`).get(itemId) as Record<string, unknown>;
      const matches = computeMatchesForItem(itemRow, false);
      if (matches.length > 0) {
        createNotification(
          req.user!.id,
          `${matches.length} possible match${matches.length > 1 ? 'es' : ''} found`,
          `Perceptual matching suggested candidate found reports for ${refId}. Review them under Possible Matches.`,
          'match',
          itemId
        );
      }

      res.status(201).json({ item: itemRow, matches });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not submit lost item report.' });
    }
  });

  // Report Found Item (image MANDATORY)
  app.post('/api/items/found', requireApproved, upload.single('image'), async (req: AuthRequest, res: Response) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const category = String(req.body?.category ?? '').trim();
      const description = String(req.body?.description ?? '').trim();
      const brand = String(req.body?.brand ?? '').trim();
      const colour = String(req.body?.colour ?? '').trim();
      const eventDate = String(req.body?.eventDate ?? '').trim();
      const location = String(req.body?.location ?? '').trim();
      const additionalDetails = String(req.body?.additionalDetails ?? '').trim();

      if (!name || !VALID_CATEGORIES.has(category) || !description || !colour || !eventDate || !location) {
        res.status(400).json({ error: 'Please complete all required found item fields.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'An item image is mandatory for found item reports.' });
        return;
      }

      const { imageUrl, phash } = await processAndStoreUploadedImage(req.file.buffer);
      const refId = generateReferenceId('FND');

      const result = db
        .prepare(
          `INSERT INTO items (
            reference_id, reporter_id, type, name, category, description, brand, colour,
            event_date, location, image_url, phash, additional_details, status
          ) VALUES (?, ?, 'found', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open')`
        )
        .run(
          refId,
          req.user!.id,
          name,
          category,
          description,
          brand,
          colour,
          eventDate,
          location,
          imageUrl,
          phash,
          additionalDetails
        );

      const itemId = Number(result.lastInsertRowid);
      recordStatusHistory(itemId, null, 'Open', req.user!.id, 'Found item report submitted');
      createNotification(
        req.user!.id,
        'Found report recorded',
        `Thank you for logging ${refId} (${name}). Perceptual hash generated for candidate matching.`,
        'report',
        itemId
      );
      logAudit(req.user!.id, req.user!.full_name, 'FOUND_REPORT_CREATED', `Created found report ${refId}: ${name}.`);

      const itemRow = db.prepare(`SELECT * FROM items WHERE id = ?`).get(itemId) as Record<string, unknown>;
      const matches = computeMatchesForItem(itemRow, false);
      for (const m of matches.slice(0, 3)) {
        if (m.overallScore >= 65) {
          createNotification(
            m.lostItem.reporter_id,
            'New possible match suggested',
            `A newly logged found item (${refId}) scored ${m.overallScore.toFixed(1)}% against your lost report ${m.lostItem.reference_id}.`,
            'match',
            m.foundItem.id
          );
        }
      }

      res.status(201).json({ item: itemRow, matches });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not submit found item report.' });
    }
  });

  // Update / Delete own item report
  app.put('/api/items/:id', requireApproved, (req: AuthRequest, res: Response) => {
    const id = Number.parseInt(String(req.params.id), 10);
    const existing = db.prepare(`SELECT * FROM items WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    if (Number(existing.reporter_id) !== req.user!.id && req.user!.role !== 'Administrator') {
      res.status(403).json({ error: 'You can only edit your own reports.' });
      return;
    }
    const name = String(req.body?.name ?? existing.name).trim();
    const location = String(req.body?.location ?? existing.location).trim();
    const description = String(req.body?.description ?? existing.description).trim();
    const colour = String(req.body?.colour ?? existing.colour).trim();
    const brand = String(req.body?.brand ?? existing.brand ?? '').trim();
    db.prepare(
      `UPDATE items SET name = ?, location = ?, description = ?, colour = ?, brand = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(name, location, description, colour, brand, id);
    logAudit(req.user!.id, req.user!.full_name, 'ITEM_UPDATED', `Updated report ${String(existing.reference_id)}.`);
    res.json({ item: db.prepare(`SELECT * FROM items WHERE id = ?`).get(id) });
  });

  app.delete('/api/items/:id', requireApproved, (req: AuthRequest, res: Response) => {
    const id = Number.parseInt(String(req.params.id), 10);
    const existing = db.prepare(`SELECT * FROM items WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    if (Number(existing.reporter_id) !== req.user!.id && req.user!.role !== 'Administrator') {
      res.status(403).json({ error: 'You can only delete your own reports.' });
      return;
    }
    db.prepare(`DELETE FROM items WHERE id = ?`).run(id);
    logAudit(req.user!.id, req.user!.full_name, 'ITEM_DELETED', `Deleted report ${String(existing.reference_id)}.`);
    res.json({ message: 'Report deleted.' });
  });

  // My Dashboard & My Reports
  app.get('/api/dashboard/me', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.id;
    const myLost = (
      db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE reporter_id = ? AND type = 'lost'`).get(uid) as {
        cnt: number;
      }
    ).cnt;
    const myFound = (
      db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE reporter_id = ? AND type = 'found'`).get(uid) as {
        cnt: number;
      }
    ).cnt;
    const pendingClaims = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM claims
           WHERE claimant_id = ? AND status IN ('Pending', 'Under Review', 'Verification Passed')`
        )
        .get(uid) as { cnt: number }
    ).cnt;
    const recovered = (
      db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE reporter_id = ? AND status = 'Returned'`).get(uid) as {
        cnt: number;
      }
    ).cnt;
    const unreadNotifications = (
      db.prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0`).get(uid) as {
        cnt: number;
      }
    ).cnt;
    const recentItems = db
      .prepare(`SELECT * FROM items WHERE reporter_id = ? ORDER BY created_at DESC LIMIT 5`)
      .all(uid);
    const recentNotifications = db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`)
      .all(uid);

    res.json({
      stats: { myLost, myFound, pendingClaims, recovered, unreadNotifications },
      recentItems,
      recentNotifications,
    });
  });

  app.get('/api/my/items', requireAuth, (req: AuthRequest, res: Response) => {
    const items = db
      .prepare(`SELECT * FROM items WHERE reporter_id = ? ORDER BY created_at DESC, id DESC`)
      .all(req.user!.id);
    res.json({ items });
  });

  // Possible Matches (perceptual pHash + metadata ranking)
  app.get('/api/matches', requireApproved, (req: AuthRequest, res: Response) => {
    const settings = getMatchingSettings();
    const scope = String(req.query.scope ?? (req.user!.role === 'Administrator' ? 'all' : 'mine'));

    const lostRows =
      scope === 'all' && req.user!.role === 'Administrator'
        ? (db.prepare(`SELECT * FROM items WHERE type = 'lost' AND status != 'Rejected' ORDER BY created_at DESC`).all() as Array<
            Record<string, unknown>
          >)
        : (db
            .prepare(
              `SELECT * FROM items WHERE type = 'lost' AND reporter_id = ? AND status != 'Rejected' ORDER BY created_at DESC`
            )
            .all(req.user!.id) as Array<Record<string, unknown>>);

    const effectiveLost =
      lostRows.length > 0
        ? lostRows
        : (db
            .prepare(`SELECT * FROM items WHERE type = 'lost' AND status != 'Rejected' ORDER BY created_at DESC LIMIT 6`)
            .all() as Array<Record<string, unknown>>);

    const foundRows = db
      .prepare(`SELECT * FROM items WHERE type = 'found' AND status != 'Rejected' ORDER BY created_at DESC`)
      .all() as Array<Record<string, unknown>>;

    const pairs = [];
    for (const lost of effectiveLost) {
      for (const found of foundRows) {
        const result = computeCombinedMatch({
          lostHash: lost.phash ? String(lost.phash) : null,
          foundHash: found.phash ? String(found.phash) : null,
          lostMeta: {
            title: String(lost.name),
            category: String(lost.category),
            colour: String(lost.colour),
            brand: String(lost.brand ?? ''),
            location: String(lost.location),
            description: String(lost.description),
          },
          foundMeta: {
            title: String(found.name),
            category: String(found.category),
            colour: String(found.colour),
            brand: String(found.brand ?? ''),
            location: String(found.location),
            description: String(found.description),
          },
          config: settings,
        });

        if (result.overallScore >= settings.minScoreThreshold) {
          pairs.push({
            lostItem: {
              id: Number(lost.id),
              reference_id: String(lost.reference_id),
              reporter_id: Number(lost.reporter_id),
              name: String(lost.name),
              category: String(lost.category),
              colour: String(lost.colour),
              brand: String(lost.brand ?? ''),
              location: String(lost.location),
              event_date: String(lost.event_date),
              description: String(lost.description),
              image_url: lost.image_url ? String(lost.image_url) : null,
              phash: lost.phash ? String(lost.phash) : null,
              status: String(lost.status),
            },
            foundItem: {
              id: Number(found.id),
              reference_id: String(found.reference_id),
              reporter_id: Number(found.reporter_id),
              name: String(found.name),
              category: String(found.category),
              colour: String(found.colour),
              brand: String(found.brand ?? ''),
              location: String(found.location),
              event_date: String(found.event_date),
              description: String(found.description),
              image_url: found.image_url ? String(found.image_url) : null,
              phash: found.phash ? String(found.phash) : null,
              status: String(found.status),
            },
            ...result,
          });
        }
      }
    }

    pairs.sort((a, b) => b.overallScore - a.overallScore);
    const ranked = pairs.map((p, idx) => ({ ...p, rank: idx + 1 }));
    res.json({
      matches: ranked,
      settings,
      showingCommunityFallback: lostRows.length === 0,
    });
  });

  // Verification questions for submitting a claim (NEVER returns saved answers)
  app.get('/api/claims/questions/:lostItemId', requireApproved, (req: AuthRequest, res: Response) => {
    const lostItemId = Number.parseInt(String(req.params.lostItemId), 10);
    const questions = db
      .prepare(`SELECT id, question_text, sort_order FROM ownership_questions WHERE item_id = ? ORDER BY sort_order ASC`)
      .all(lostItemId);
    res.json({ questions });
  });

  // Submit Ownership Claim
  app.post('/api/claims', requireApproved, (req: AuthRequest, res: Response) => {
    const foundItemId = Number.parseInt(String(req.body?.foundItemId ?? ''), 10);
    const lostItemIdRaw = req.body?.lostItemId ? Number.parseInt(String(req.body.lostItemId), 10) : null;
    const notes = String(req.body?.notes ?? '').trim();
    const submittedAnswers: string[] = Array.isArray(req.body?.answers)
      ? req.body.answers.map((a: unknown) => String(a ?? ''))
      : [];

    const foundItem = db
      .prepare(`SELECT * FROM items WHERE id = ? AND type = 'found'`)
      .get(foundItemId) as Record<string, unknown> | undefined;
    if (!foundItem) {
      res.status(404).json({ error: 'Found item not found.' });
      return;
    }
    if (foundItem.status === 'Returned') {
      res.status(400).json({ error: 'This item has already been returned to its owner.' });
      return;
    }

    let matchedScore = 0;
    let passedCount = 0;
    let totalCount = 0;
    let claimStatus: string = 'Under Review';

    if (lostItemIdRaw) {
      const lostItem = db
        .prepare(`SELECT * FROM items WHERE id = ? AND type = 'lost'`)
        .get(lostItemIdRaw) as Record<string, unknown> | undefined;
      if (!lostItem) {
        res.status(404).json({ error: 'Referenced lost item not found.' });
        return;
      }

      const settings = getMatchingSettings();
      const scoreResult = computeCombinedMatch({
        lostHash: lostItem.phash ? String(lostItem.phash) : null,
        foundHash: foundItem.phash ? String(foundItem.phash) : null,
        lostMeta: {
          title: String(lostItem.name),
          category: String(lostItem.category),
          colour: String(lostItem.colour),
          brand: String(lostItem.brand ?? ''),
          location: String(lostItem.location),
          description: String(lostItem.description),
        },
        foundMeta: {
          title: String(foundItem.name),
          category: String(foundItem.category),
          colour: String(foundItem.colour),
          brand: String(foundItem.brand ?? ''),
          location: String(foundItem.location),
          description: String(foundItem.description),
        },
        config: settings,
      });
      matchedScore = scoreResult.overallScore;

      const questionRows = db
        .prepare(`SELECT answer_hash FROM ownership_questions WHERE item_id = ? ORDER BY sort_order ASC`)
        .all(lostItemIdRaw) as Array<{ answer_hash: string }>;

      if (questionRows.length > 0) {
        const verification = verifyOwnershipAnswers(
          submittedAnswers,
          questionRows.map((q) => q.answer_hash)
        );
        passedCount = verification.passedCount;
        totalCount = verification.totalCount;
        claimStatus = verification.passed ? 'Verification Passed' : 'Verification Failed';
      }
    }

    const refId = generateReferenceId('CLM');
    const result = db
      .prepare(
        `INSERT INTO claims (
          reference_id, found_item_id, lost_item_id, claimant_id, notes, status,
          matched_score, verification_passed_count, verification_total_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(refId, foundItemId, lostItemIdRaw, req.user!.id, notes, claimStatus, matchedScore, passedCount, totalCount);

    const claimId = Number(result.lastInsertRowid);

    if (totalCount > 0) {
      db.prepare(
        `INSERT INTO claim_verification_attempts (claim_id, user_id, passed_count, total_count, outcome)
         VALUES (?, ?, ?, ?, ?)`
      ).run(claimId, req.user!.id, passedCount, totalCount, claimStatus === 'Verification Passed' ? 'passed' : 'failed');
    }

    const prevStatus = String(foundItem.status);
    if (prevStatus === 'Open') {
      db.prepare(`UPDATE items SET status = 'Claim Pending', updated_at = datetime('now') WHERE id = ?`).run(foundItemId);
      recordStatusHistory(foundItemId, prevStatus, 'Claim Pending', req.user!.id, `Claim ${refId} submitted`);
    }

    const admins = db.prepare(`SELECT id FROM users WHERE role = 'Administrator'`).all() as Array<{ id: number }>;
    for (const adm of admins) {
      createNotification(
        adm.id,
        'New ownership claim submitted',
        `${req.user!.full_name} submitted ${refId} for ${String(foundItem.reference_id)} (${claimStatus}).`,
        'claim',
        foundItemId,
        claimId
      );
    }

    createNotification(
      req.user!.id,
      'Ownership claim received',
      `Your claim ${refId} has status "${claimStatus}". Final handover requires administrator review.`,
      'claim',
      foundItemId,
      claimId
    );

    logAudit(
      req.user!.id,
      req.user!.full_name,
      'CLAIM_SUBMITTED',
      `Submitted claim ${refId} for ${String(foundItem.reference_id)} — verification outcome: ${claimStatus} (${passedCount}/${totalCount}).`
    );

    // Return claim summary WITHOUT exposing answers
    res.status(201).json({
      claim: {
        id: claimId,
        reference_id: refId,
        status: claimStatus,
        matched_score: matchedScore,
        verification_passed_count: passedCount,
        verification_total_count: totalCount,
      },
    });
  });

  app.get('/api/my/claims', requireAuth, (req: AuthRequest, res: Response) => {
    const claims = db
      .prepare(
        `SELECT c.id, c.reference_id, c.found_item_id, c.lost_item_id, c.status, c.notes,
                c.matched_score, c.verification_passed_count, c.verification_total_count,
                c.admin_remarks, c.reviewed_at, c.created_at,
                f.name as found_item_name, f.reference_id as found_reference_id, f.image_url as found_image_url,
                l.name as lost_item_name, l.reference_id as lost_reference_id
         FROM claims c
         JOIN items f ON f.id = c.found_item_id
         LEFT JOIN items l ON l.id = c.lost_item_id
         WHERE c.claimant_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(req.user!.id);
    res.json({ claims });
  });

  // Notifications
  app.get('/api/notifications', requireAuth, (req: AuthRequest, res: Response) => {
    const notifications = db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(req.user!.id);
    const unreadCount = (
      db.prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0`).get(req.user!.id) as {
        cnt: number;
      }
    ).cnt;
    res.json({ notifications, unreadCount });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthRequest, res: Response) => {
    const id = Number.parseInt(String(req.params.id), 10);
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(id, req.user!.id);
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthRequest, res: Response) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.user!.id);
    res.json({ ok: true });
  });

  // ================= ADMIN ENDPOINTS =================
  app.get('/api/admin/overview', requireAdmin, (_req: AuthRequest, res: Response) => {
    const totalUsers = (db.prepare(`SELECT COUNT(*) as cnt FROM users`).get() as { cnt: number }).cnt;
    const pendingUsers = (
      db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE account_status = 'pending'`).get() as { cnt: number }
    ).cnt;
    const totalLost = (db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE type = 'lost'`).get() as { cnt: number }).cnt;
    const totalFound = (db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE type = 'found'`).get() as { cnt: number }).cnt;
    const pendingClaims = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM claims
           WHERE status IN ('Pending', 'Under Review', 'Verification Passed', 'Verification Failed')`
        )
        .get() as { cnt: number }
    ).cnt;
    const approvedClaims = (
      db.prepare(`SELECT COUNT(*) as cnt FROM claims WHERE status = 'Approved'`).get() as { cnt: number }
    ).cnt;
    const recoveredItems = (
      db.prepare(`SELECT COUNT(*) as cnt FROM items WHERE status = 'Returned'`).get() as { cnt: number }
    ).cnt;
    const recentAudits = db
      .prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 8`)
      .all();

    res.json({
      stats: { totalUsers, pendingUsers, totalLost, totalFound, pendingClaims, approvedClaims, recoveredItems },
      recentAudits,
    });
  });

  app.get('/api/admin/users', requireAdmin, (_req: AuthRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, full_name, reg_number, email, department, role, contact_number, account_status, created_at
         FROM users ORDER BY CASE account_status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC`
      )
      .all();
    res.json({ users: rows });
  });

  app.post('/api/admin/users/:id/status', requireAdmin, (req: AuthRequest, res: Response) => {
    const id = Number.parseInt(String(req.params.id), 10);
    const status = String(req.body?.status ?? '');
    if (!['approved', 'rejected', 'deactivated'].includes(status)) {
      res.status(400).json({ error: 'Invalid account status.' });
      return;
    }
    const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role === 'Administrator' && status !== 'approved') {
      res.status(400).json({ error: 'Cannot deactivate or reject the administrator account.' });
      return;
    }
    db.prepare(`UPDATE users SET account_status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, id);
    const actionLabel =
      status === 'approved' ? 'ACCOUNT_APPROVED' : status === 'rejected' ? 'ACCOUNT_REJECTED' : 'ACCOUNT_DEACTIVATED';
    logAudit(req.user!.id, req.user!.full_name, actionLabel, `Set ${String(target.full_name)} (${String(target.reg_number)}) to ${status}.`);
    createNotification(
      id,
      status === 'approved' ? 'Account approved' : `Account ${status}`,
      status === 'approved'
        ? 'Your University of Vavuniya account is now approved. You can submit reports and ownership claims.'
        : `Your account status was updated to ${status} by an administrator.`,
      'account'
    );
    res.json({ ok: true });
  });

  app.get('/api/admin/claims', requireAdmin, (_req: AuthRequest, res: Response) => {
    const claims = db
      .prepare(
        `SELECT c.*, u.full_name as claimant_name, u.reg_number as claimant_reg, u.email as claimant_email,
                f.name as found_item_name, f.reference_id as found_reference_id, f.image_url as found_image_url, f.status as found_status,
                l.name as lost_item_name, l.reference_id as lost_reference_id, l.image_url as lost_image_url
         FROM claims c
         JOIN users u ON u.id = c.claimant_id
         JOIN items f ON f.id = c.found_item_id
         LEFT JOIN items l ON l.id = c.lost_item_id
         ORDER BY c.created_at DESC`
      )
      .all();
    res.json({ claims });
  });

  app.post('/api/admin/claims/:id/decision', requireAdmin, (req: AuthRequest, res: Response) => {
    const id = Number.parseInt(String(req.params.id), 10);
    const decision = String(req.body?.decision ?? '');
    const remarks = String(req.body?.remarks ?? '').trim();
    if (decision !== 'Approved' && decision !== 'Rejected') {
      res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
      return;
    }

    const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!claim) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }

    db.prepare(
      `UPDATE claims SET status = ?, admin_remarks = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(decision, remarks, req.user!.id, id);

    const foundItemId = Number(claim.found_item_id);
    const lostItemId = claim.lost_item_id ? Number(claim.lost_item_id) : null;
    const foundItem = db.prepare(`SELECT status, reference_id FROM items WHERE id = ?`).get(foundItemId) as {
      status: string;
      reference_id: string;
    };

    if (decision === 'Approved') {
      db.prepare(`UPDATE items SET status = 'Returned', updated_at = datetime('now') WHERE id = ?`).run(foundItemId);
      recordStatusHistory(foundItemId, foundItem.status, 'Returned', req.user!.id, `Claim ${String(claim.reference_id)} approved — ${remarks}`);
      if (lostItemId) {
        const lostItem = db.prepare(`SELECT status FROM items WHERE id = ?`).get(lostItemId) as { status: string } | undefined;
        if (lostItem) {
          db.prepare(`UPDATE items SET status = 'Returned', updated_at = datetime('now') WHERE id = ?`).run(lostItemId);
          recordStatusHistory(lostItemId, lostItem.status, 'Returned', req.user!.id, `Matched claim ${String(claim.reference_id)} approved`);
        }
      }
      logAudit(req.user!.id, req.user!.full_name, 'CLAIM_APPROVED', `Approved ${String(claim.reference_id)} and marked ${foundItem.reference_id} Returned.`);
      createNotification(
        Number(claim.claimant_id),
        'Handover approved',
        `Claim ${String(claim.reference_id)} was approved. ${remarks || 'Please collect your item from the Student Affairs Office.'}`,
        'claim',
        foundItemId,
        id
      );
    } else {
      db.prepare(`UPDATE items SET status = 'Open', updated_at = datetime('now') WHERE id = ?`).run(foundItemId);
      recordStatusHistory(foundItemId, foundItem.status, 'Open', req.user!.id, `Claim ${String(claim.reference_id)} rejected — ${remarks}`);
      logAudit(req.user!.id, req.user!.full_name, 'CLAIM_REJECTED', `Rejected claim ${String(claim.reference_id)}. ${remarks}`);
      createNotification(
        Number(claim.claimant_id),
        'Claim rejected',
        `Claim ${String(claim.reference_id)} was rejected. ${remarks || 'Please contact Student Affairs if you need clarification.'}`,
        'claim',
        foundItemId,
        id
      );
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/items/:id/status', requireAdmin, (req: AuthRequest, res: Response) => {
    const id = Number.parseInt(String(req.params.id), 10);
    const status = String(req.body?.status ?? '');
    const remarks = String(req.body?.remarks ?? '').trim();
    if (!VALID_ITEM_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid item status.' });
      return;
    }
    const existing = db.prepare(`SELECT status, reference_id, reporter_id FROM items WHERE id = ?`).get(id) as
      | { status: string; reference_id: string; reporter_id: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    db.prepare(`UPDATE items SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, id);
    recordStatusHistory(id, existing.status, status, req.user!.id, remarks || 'Updated by administrator');
    logAudit(req.user!.id, req.user!.full_name, 'ITEM_STATUS_CHANGED', `${existing.reference_id}: ${existing.status} -> ${status}.`);
    createNotification(
      existing.reporter_id,
      `Item status updated: ${status}`,
      `Your report ${existing.reference_id} moved from ${existing.status} to ${status}.`,
      'report',
      id
    );
    res.json({ ok: true });
  });

  app.get('/api/admin/audit-logs', requireAdmin, (_req: AuthRequest, res: Response) => {
    const logs = db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 200`).all();
    res.json({ logs });
  });

  app.get('/api/admin/settings', requireAdmin, (_req: AuthRequest, res: Response) => {
    res.json(getMatchingSettings());
  });

  app.put('/api/admin/settings', requireAdmin, (req: AuthRequest, res: Response) => {
    const imageWeight = Number(req.body?.imageWeight);
    const metadataWeight = Number(req.body?.metadataWeight);
    const minScoreThreshold = Number(req.body?.minScoreThreshold);

    if (
      !Number.isFinite(imageWeight) ||
      !Number.isFinite(metadataWeight) ||
      imageWeight < 0 ||
      metadataWeight < 0 ||
      imageWeight + metadataWeight <= 0
    ) {
      res.status(400).json({ error: 'Image and metadata weights must be non-negative numbers summing above zero.' });
      return;
    }
    if (!Number.isFinite(minScoreThreshold) || minScoreThreshold < 0 || minScoreThreshold > 100) {
      res.status(400).json({ error: 'Minimum score threshold must be between 0 and 100.' });
      return;
    }

    const sum = imageWeight + metadataWeight;
    const normImg = (imageWeight / sum).toFixed(2);
    const normMeta = (metadataWeight / sum).toFixed(2);

    const upsert = db.prepare(
      `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );
    upsert.run('image_weight', normImg);
    upsert.run('metadata_weight', normMeta);
    upsert.run('min_score_threshold', String(Math.round(minScoreThreshold)));

    logAudit(
      req.user!.id,
      req.user!.full_name,
      'SETTINGS_UPDATED',
      `Updated matching weights: Image ${Math.round(Number(normImg) * 100)}% / Metadata ${Math.round(Number(normMeta) * 100)}%, min threshold ${Math.round(minScoreThreshold)}%.`
    );
    res.json(getMatchingSettings());
  });

  const VALID_VARIATION_TYPES = new Set<VariationType>([
    'original',
    'lighting',
    'angle',
    'distance',
    'compression',
    'incomplete_desc',
    'similar_distractor',
    'unrelated',
  ]);

  // Evaluation Dashboard (Section 7: real Precision@3 & Precision@5 computed where enough candidates exist)
  app.get('/api/admin/evaluation', requireAdmin, (req: AuthRequest, res: Response) => {
    const settings = getMatchingSettings();
    const rawImg = req.query.imageWeight !== undefined ? Number(req.query.imageWeight) : settings.imageWeight;
    const rawMeta = req.query.metadataWeight !== undefined ? Number(req.query.metadataWeight) : settings.metadataWeight;
    const rawThresh = req.query.minThreshold !== undefined ? Number(req.query.minThreshold) : settings.minScoreThreshold;

    const imgW = Number.isFinite(rawImg) ? Math.max(0, Math.min(1, rawImg)) : settings.imageWeight;
    const metaW = Number.isFinite(rawMeta) ? Math.max(0, Math.min(1, rawMeta)) : settings.metadataWeight;
    const totalW = imgW + metaW;
    const normImgW = totalW > 0 ? Math.round((imgW / totalW) * 100) / 100 : 0.7;
    const normMetaW = totalW > 0 ? Math.round((metaW / totalW) * 100) / 100 : 0.3;
    const minScoreThreshold = Number.isFinite(rawThresh) ? Math.max(0, Math.min(100, rawThresh)) : settings.minScoreThreshold;

    const dataset = loadEvalDatasetRows();
    const summary = evaluateDataset(dataset, {
      imageWeight: normImgW,
      metadataWeight: normMetaW,
      minScoreThreshold,
    });
    const history = db.prepare(`SELECT * FROM evaluation_results ORDER BY created_at DESC, id DESC LIMIT 15`).all();
    res.json({
      ...summary,
      activeConfig: {
        imageWeight: normImgW,
        metadataWeight: normMetaW,
        minScoreThreshold,
      },
      savedConfig: settings,
      history,
    });
  });

  app.post('/api/admin/evaluation/cases', requireAdmin, (req: AuthRequest, res: Response) => {
    const lostItemId = Number(req.body?.lostItemId);
    const foundItemId = Number(req.body?.foundItemId);
    const queryGroup = String(req.body?.queryGroup ?? '').trim();
    const label = String(req.body?.label ?? '').trim();
    const variationRaw = String(req.body?.variationType ?? 'original').trim() as VariationType;
    const notes = String(req.body?.notes ?? '').trim().slice(0, 300);
    const isRelevant = Boolean(req.body?.isRelevant) ? 1 : 0;

    if (!Number.isInteger(lostItemId) || !Number.isInteger(foundItemId)) {
      res.status(400).json({ error: 'Select both a lost item and a found item.' });
      return;
    }
    if (!queryGroup || queryGroup.length > 60 || !label || label.length > 80) {
      res.status(400).json({ error: 'Query group and test case label are required.' });
      return;
    }
    const variationType: VariationType = VALID_VARIATION_TYPES.has(variationRaw) ? variationRaw : 'original';

    const lostItem = db.prepare(`SELECT * FROM items WHERE id = ? AND type = 'lost'`).get(lostItemId) as
      | Record<string, unknown>
      | undefined;
    const foundItem = db.prepare(`SELECT * FROM items WHERE id = ? AND type = 'found'`).get(foundItemId) as
      | Record<string, unknown>
      | undefined;

    if (!lostItem || !foundItem) {
      res.status(404).json({ error: 'Selected lost or found item was not found.' });
      return;
    }
    if (!lostItem.phash || !foundItem.phash || !lostItem.image_url || !foundItem.image_url) {
      res.status(400).json({ error: 'Both items must include photos with computed pHashes for image-matching evaluation.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO match_evaluation_dataset (
          query_group, label, lost_item_name, found_item_name,
          lost_image_url, found_image_url, lost_phash, found_phash,
          lost_category, found_category, lost_colour, found_colour,
          lost_brand, found_brand, lost_location, found_location,
          lost_description, found_description, is_relevant,
          variation_type, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        queryGroup,
        label,
        String(lostItem.name),
        String(foundItem.name),
        String(lostItem.image_url),
        String(foundItem.image_url),
        String(lostItem.phash),
        String(foundItem.phash),
        String(lostItem.category),
        String(foundItem.category),
        String(lostItem.colour),
        String(foundItem.colour),
        String(lostItem.brand ?? ''),
        String(foundItem.brand ?? ''),
        String(lostItem.location),
        String(foundItem.location),
        String(lostItem.description),
        String(foundItem.description),
        isRelevant,
        variationType,
        notes
      );

    logAudit(
      req.user!.id,
      req.user!.full_name,
      'EVAL_CASE_ADDED',
      `Added labelled evaluation pair #${result.lastInsertRowid} (${queryGroup}: ${label}).`
    );
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  app.delete('/api/admin/evaluation/cases/:id', requireAdmin, (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid evaluation case ID.' });
      return;
    }
    const existing = db.prepare(`SELECT id, query_group, label FROM match_evaluation_dataset WHERE id = ?`).get(id) as
      | { id: number; query_group: string; label: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Evaluation test case not found.' });
      return;
    }
    db.prepare(`DELETE FROM match_evaluation_dataset WHERE id = ?`).run(id);
    logAudit(
      req.user!.id,
      req.user!.full_name,
      'EVAL_CASE_REMOVED',
      `Removed evaluation pair #${id} (${existing.query_group}: ${existing.label}).`
    );
    res.json({ ok: true });
  });

  app.post('/api/admin/evaluation/run', requireAdmin, (req: AuthRequest, res: Response) => {
    const settings = getMatchingSettings();
    const rawImg = req.body?.imageWeight !== undefined ? Number(req.body.imageWeight) : settings.imageWeight;
    const rawMeta = req.body?.metadataWeight !== undefined ? Number(req.body.metadataWeight) : settings.metadataWeight;
    const totalW = (Number.isFinite(rawImg) ? rawImg : settings.imageWeight) + (Number.isFinite(rawMeta) ? rawMeta : settings.metadataWeight);
    const imgW = totalW > 0 ? Math.round((rawImg / totalW) * 100) / 100 : settings.imageWeight;
    const metaW = totalW > 0 ? Math.round((rawMeta / totalW) * 100) / 100 : settings.metadataWeight;
    const evalConfig = { imageWeight: imgW, metadataWeight: metaW, minScoreThreshold: settings.minScoreThreshold };

    const runLabel = String(
      req.body?.runLabel ?? `Evaluation (${Math.round(imgW * 100)}/${Math.round(metaW * 100)})`
    )
      .trim()
      .slice(0, 80);
    const dataset = loadEvalDatasetRows();
    const summary = evaluateDataset(dataset, evalConfig);

    db.prepare(
      `INSERT INTO evaluation_results (
        run_label, image_weight, metadata_weight, min_threshold,
        dataset_size, query_count, precision_at_3, precision_at_5, executed_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      runLabel,
      imgW,
      metaW,
      settings.minScoreThreshold,
      summary.totalPairs,
      summary.totalQueries,
      summary.meanPrecisionAt3 ?? 0,
      summary.meanPrecisionAt5 ?? 0,
      req.user!.id
    );

    const p3Txt = summary.meanPrecisionAt3 !== null ? `${(summary.meanPrecisionAt3 * 100).toFixed(1)}%` : 'N/A';
    const p5Txt = summary.meanPrecisionAt5 !== null ? `${(summary.meanPrecisionAt5 * 100).toFixed(1)}%` : 'N/A';
    logAudit(
      req.user!.id,
      req.user!.full_name,
      'EVALUATION_EXECUTED',
      `Ran Precision@K evaluation (${runLabel}): P@3=${p3Txt} (${summary.eligibleQueriesForK3} eligible), P@5=${p5Txt} (${summary.eligibleQueriesForK5} eligible).`
    );
    res.json({ ok: true, summary });
  });

  app.get('/api/admin/evaluation/export', requireAdmin, (req: AuthRequest, res: Response) => {
    const settings = getMatchingSettings();
    const rawImg = req.query.imageWeight !== undefined ? Number(req.query.imageWeight) : settings.imageWeight;
    const rawMeta = req.query.metadataWeight !== undefined ? Number(req.query.metadataWeight) : settings.metadataWeight;
    const totalW = (Number.isFinite(rawImg) ? rawImg : settings.imageWeight) + (Number.isFinite(rawMeta) ? rawMeta : settings.metadataWeight);
    const imgW = totalW > 0 ? Math.round((rawImg / totalW) * 100) / 100 : settings.imageWeight;
    const metaW = totalW > 0 ? Math.round((rawMeta / totalW) * 100) / 100 : settings.metadataWeight;

    const summary = evaluateDataset(loadEvalDatasetRows(), {
      imageWeight: imgW,
      metadataWeight: metaW,
      minScoreThreshold: settings.minScoreThreshold,
    });
    const queryMap = new Map(summary.queries.map((q) => [q.queryGroup, q]));

    const headers = [
      'Query Group',
      'Rank',
      'Label',
      'Variation Type',
      'Lost Item',
      'Found Item',
      'Relevant (Ground Truth)',
      'Hamming Distance',
      'Image Similarity (%)',
      'Metadata Score (%)',
      'Overall Score (%)',
      'Similarity Label',
      'Query P@3',
      'Query P@5',
      'Limitation Flags',
      'Test Case Notes',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const pair of summary.rankedPairs) {
      const q = queryMap.get(pair.queryGroup);
      lines.push(
        [
          pair.queryGroup,
          pair.rank,
          pair.label,
          pair.variationType,
          pair.lostItemName,
          pair.foundItemName,
          pair.isRelevant ? 'Relevant' : 'Not Relevant',
          pair.hammingDistance,
          pair.imageSimilarity.toFixed(2),
          pair.metadataScore.toFixed(2),
          pair.overallScore.toFixed(2),
          pair.similarityLabel,
          q && q.precisionAt3 !== null ? `${(q.precisionAt3 * 100).toFixed(1)}%` : 'N/A (<3)',
          q && q.precisionAt5 !== null ? `${(q.precisionAt5 * 100).toFixed(1)}%` : 'N/A (<5)',
          pair.limitationFlags.join('; ') || 'None',
          pair.notes,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    // Append dataset documentation summary rows for project report
    lines.push('');
    lines.push(['SUMMARY METRIC', 'VALUE'].map(escapeCsvCell).join(','));
    const summaryRows: Array<[string, string | number]> = [
      ['Dataset Size (Labelled Pairs)', summary.totalPairs],
      ['Query Groups', summary.totalQueries],
      ['Ground-Truth Relevant Pairs', summary.relevantPairs],
      ['Non-Relevant / Distractor Pairs', summary.nonRelevantPairs],
      ['Image Weight (%)', Math.round(imgW * 100)],
      ['Metadata Weight (%)', Math.round(metaW * 100)],
      ['Minimum Match Threshold (%)', settings.minScoreThreshold],
      ['Eligible Queries for K=3', summary.eligibleQueriesForK3],
      ['Mean Precision@3', summary.meanPrecisionAt3 !== null ? `${(summary.meanPrecisionAt3 * 100).toFixed(1)}%` : 'N/A'],
      ['Eligible Queries for K=5', summary.eligibleQueriesForK5],
      ['Mean Precision@5', summary.meanPrecisionAt5 !== null ? `${(summary.meanPrecisionAt5 * 100).toFixed(1)}%` : 'N/A'],
      ['Top-3 Hit Rate', `${(summary.top3HitRate * 100).toFixed(1)}%`],
      ['Mean First Relevant Rank', summary.meanFirstRelevantRank !== null ? summary.meanFirstRelevantRank.toFixed(2) : 'N/A'],
      ['Visually Similar Distractor Flags', summary.limitations.visuallySimilarFalsePositives.length],
      ['Lighting/Angle/Distance Sensitivity Flags', summary.limitations.lightingAngleDrops.length],
      ['Incomplete Description Flags', summary.limitations.incompleteDescriptionCases.length],
      ['Low-Scoring / Ranked >3 Relevant Flags', summary.limitations.lowScoringRelevant.length],
    ];
    for (const [metric, value] of summaryRows) {
      lines.push([metric, value].map(escapeCsvCell).join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="findit-evaluation-results.csv"');
    res.send(lines.join('\r\n'));
  });

  // Unknown API route returns JSON 404
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Mount Vite middleware in development, static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`FindIt server listening on http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start FindIt server:', err);
  process.exit(1);
});
