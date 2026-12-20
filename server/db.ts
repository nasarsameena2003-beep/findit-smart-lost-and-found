import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const INSTANCE_DIR = path.resolve(process.cwd(), 'instance');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const DB_PATH = path.join(INSTANCE_DIR, 'findit.sqlite');

fs.mkdirSync(INSTANCE_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

export function initSchema(): void {
  db.exec(`PRAGMA foreign_keys = ON;`);
  db.exec(`PRAGMA journal_mode = WAL;`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      reg_number TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      department TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('Student', 'Academic Staff', 'Non-Academic Staff', 'Administrator')),
      contact_number TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      account_status TEXT NOT NULL DEFAULT 'pending' CHECK (account_status IN ('pending', 'approved', 'rejected', 'deactivated')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_id TEXT NOT NULL UNIQUE,
      reporter_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('lost', 'found')),
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      brand TEXT DEFAULT '',
      colour TEXT NOT NULL,
      event_date TEXT NOT NULL,
      location TEXT NOT NULL,
      image_url TEXT,
      phash TEXT,
      additional_details TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Claim Pending', 'Verified', 'Returned', 'Rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ownership_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      question_text TEXT NOT NULL,
      answer_hash TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_id TEXT NOT NULL UNIQUE,
      found_item_id INTEGER NOT NULL,
      lost_item_id INTEGER,
      claimant_id INTEGER NOT NULL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Under Review', 'Verification Passed', 'Verification Failed', 'Approved', 'Rejected')),
      matched_score REAL DEFAULT 0,
      verification_passed_count INTEGER DEFAULT 0,
      verification_total_count INTEGER DEFAULT 0,
      admin_remarks TEXT DEFAULT '',
      reviewed_by INTEGER,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (found_item_id) REFERENCES items(id) ON DELETE CASCADE,
      FOREIGN KEY (lost_item_id) REFERENCES items(id) ON DELETE SET NULL,
      FOREIGN KEY (claimant_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS claim_verification_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      claim_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      passed_count INTEGER NOT NULL,
      total_count INTEGER NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('passed', 'failed')),
      attempted_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'system',
      is_read INTEGER NOT NULL DEFAULT 0,
      related_item_id INTEGER,
      related_claim_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (related_item_id) REFERENCES items(id) ON DELETE SET NULL,
      FOREIGN KEY (related_claim_id) REFERENCES claims(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS match_evaluation_dataset (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query_group TEXT NOT NULL,
      label TEXT NOT NULL,
      lost_item_name TEXT NOT NULL,
      found_item_name TEXT NOT NULL,
      lost_image_url TEXT NOT NULL,
      found_image_url TEXT NOT NULL,
      lost_phash TEXT NOT NULL,
      found_phash TEXT NOT NULL,
      lost_category TEXT NOT NULL,
      found_category TEXT NOT NULL,
      lost_colour TEXT NOT NULL,
      found_colour TEXT NOT NULL,
      lost_brand TEXT DEFAULT '',
      found_brand TEXT DEFAULT '',
      lost_location TEXT NOT NULL,
      found_location TEXT NOT NULL,
      lost_description TEXT NOT NULL,
      found_description TEXT NOT NULL,
      is_relevant INTEGER NOT NULL CHECK (is_relevant IN (0, 1)),
      variation_type TEXT NOT NULL DEFAULT 'original',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS evaluation_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_label TEXT NOT NULL,
      image_weight REAL NOT NULL,
      metadata_weight REAL NOT NULL,
      min_threshold REAL NOT NULL,
      dataset_size INTEGER NOT NULL,
      query_count INTEGER NOT NULL,
      precision_at_3 REAL NOT NULL,
      precision_at_5 REAL NOT NULL,
      executed_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (executed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_label TEXT NOT NULL,
      action TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS item_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      changed_by INTEGER,
      remarks TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE,
      FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_items_type_status ON items(type, status);
    CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(status);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
  `);

  // Additive schema migration for existing databases
  const evalCols = db.prepare(`PRAGMA table_info(match_evaluation_dataset)`).all() as Array<{ name: string }>;
  const evalColNames = new Set(evalCols.map((c) => c.name));
  if (!evalColNames.has('variation_type')) {
    db.exec(`ALTER TABLE match_evaluation_dataset ADD COLUMN variation_type TEXT NOT NULL DEFAULT 'original'`);
  }
  if (!evalColNames.has('notes')) {
    db.exec(`ALTER TABLE match_evaluation_dataset ADD COLUMN notes TEXT NOT NULL DEFAULT ''`);
  }

  const setDefault = db.prepare(`INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)`);
  setDefault.run('image_weight', '0.7');
  setDefault.run('metadata_weight', '0.3');
  setDefault.run('min_score_threshold', '45');
}

export function getMatchingSettings(): { imageWeight: number; metadataWeight: number; minScoreThreshold: number } {
  const rows = db.prepare(`SELECT key, value FROM system_settings`).all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const imageWeight = Number.parseFloat(map.get('image_weight') ?? '0.7');
  const metadataWeight = Number.parseFloat(map.get('metadata_weight') ?? '0.3');
  const minScoreThreshold = Number.parseFloat(map.get('min_score_threshold') ?? '45');
  return {
    imageWeight: Number.isFinite(imageWeight) ? imageWeight : 0.7,
    metadataWeight: Number.isFinite(metadataWeight) ? metadataWeight : 0.3,
    minScoreThreshold: Number.isFinite(minScoreThreshold) ? minScoreThreshold : 45,
  };
}

export function logAudit(userId: number | null, userLabel: string, action: string, description: string): void {
  db.prepare(`INSERT INTO audit_logs (user_id, user_label, action, description) VALUES (?, ?, ?, ?)`).run(
    userId,
    userLabel,
    action,
    description
  );
}

export function recordStatusHistory(
  itemId: number,
  previousStatus: string | null,
  newStatus: string,
  changedBy: number | null,
  remarks = ''
): void {
  db.prepare(
    `INSERT INTO item_status_history (item_id, previous_status, new_status, changed_by, remarks) VALUES (?, ?, ?, ?, ?)`
  ).run(itemId, previousStatus, newStatus, changedBy, remarks);
}

export function createNotification(
  userId: number,
  title: string,
  message: string,
  category: string,
  relatedItemId: number | null = null,
  relatedClaimId: number | null = null
): void {
  db.prepare(
    `INSERT INTO notifications (user_id, title, message, category, related_item_id, related_claim_id) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, title, message, category, relatedItemId, relatedClaimId);
}
