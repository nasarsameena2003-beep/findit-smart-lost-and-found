import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  createNotification,
  db,
  getMatchingSettings,
  logAudit,
  recordStatusHistory,
  UPLOADS_DIR,
} from './db.ts';
import { computeImagePHash } from './image.ts';
import { evaluateDataset } from './matching.ts';
import { hashAnswer } from './security.ts';

const GENERATED_SOURCES = {
  bottle: 'src/assets/images/item_water_bottle_1797684341124.jpg',
  laptop: 'src/assets/images/item_laptop_sleeve_1797684341116.jpg',
  backpack: 'src/assets/images/item_backpack_navy_1797684340855.jpg',
  wallet: 'src/assets/images/item_wallet_leather_1797684342733.jpg',
  earbuds: 'src/assets/images/item_earbuds_case_1797684343188.jpg',
};

async function createVariant(
  srcRel: string,
  destName: string,
  mode: 'original' | 'bright' | 'crop_light' | 'warm' | 'compress' | 'angle' | 'distance'
): Promise<{ url: string; phash: string }> {
  const srcPath = path.resolve(process.cwd(), srcRel);
  const destPath = path.join(UPLOADS_DIR, destName);

  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing seed source image: ${srcPath}`);
  }

  let pipeline = sharp(srcPath).rotate();
  const meta = await pipeline.metadata();
  const width = meta.width ?? 800;
  const height = meta.height ?? 600;

  if (mode === 'bright') {
    pipeline = pipeline.modulate({ brightness: 1.09, saturation: 0.94 }).jpeg({ quality: 84 });
  } else if (mode === 'crop_light') {
    const dx = Math.floor(width * 0.04);
    const dy = Math.floor(height * 0.04);
    pipeline = pipeline
      .extract({ left: dx, top: dy, width: width - dx * 2, height: height - dy * 2 })
      .modulate({ brightness: 1.04 })
      .jpeg({ quality: 82 });
  } else if (mode === 'warm') {
    pipeline = pipeline.modulate({ brightness: 0.95, saturation: 1.08 }).jpeg({ quality: 80 });
  } else if (mode === 'compress') {
    pipeline = pipeline.resize(Math.max(400, Math.floor(width * 0.72))).jpeg({ quality: 68 });
  } else if (mode === 'angle') {
    // Simulates a photo taken from a tilted viewing angle
    pipeline = pipeline
      .rotate(11, { background: { r: 226, g: 232, b: 240, alpha: 1 } })
      .resize(width, height, { fit: 'cover' })
      .modulate({ brightness: 0.97 })
      .jpeg({ quality: 82 });
  } else if (mode === 'distance') {
    // Simulates a photo captured from further away on a neutral surface
    const innerW = Math.max(200, Math.floor(width * 0.6));
    const innerH = Math.max(150, Math.floor(height * 0.6));
    const innerBuf = await sharp(srcPath)
      .rotate()
      .resize(innerW, innerH, { fit: 'inside' })
      .toBuffer();
    pipeline = sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 229, g: 231, b: 235 },
      },
    })
      .composite([{ input: innerBuf, gravity: 'center' }])
      .jpeg({ quality: 82 });
  } else {
    pipeline = pipeline.jpeg({ quality: 88 });
  }

  const buf = await pipeline.toBuffer();
  fs.writeFileSync(destPath, buf);
  const phash = await computeImagePHash(buf);
  return { url: `/uploads/${destName}`, phash };
}

/**
 * Idempotently enriches match_evaluation_dataset so both fresh and existing SQLite
 * databases match Section 7's Image-Matching Evaluation Plan (lighting, viewing angle,
 * distance, incomplete descriptions, visually similar distractors, and K availability).
 */
export async function ensureEvaluationPlanDataset(): Promise<void> {
  // Tag existing baseline rows with accurate variation_type and explanatory notes
  const tagRules: Array<{ match: string; variationType: string; notes: string }> = [
    { match: 'Exact brightness variant', variationType: 'lighting', notes: 'Brighter exposure simulating indoor vs daylight camera capture.' },
    { match: 'Warm lighting variant', variationType: 'lighting', notes: 'Warmer white balance and slightly lower brightness.' },
    { match: 'Bright lighting variant', variationType: 'lighting', notes: 'Increased exposure under overhead lighting.' },
    { match: 'Cropped angle variant', variationType: 'angle', notes: 'Slightly cropped and shifted framing simulating off-center camera angle.' },
    { match: 'Compressed upload', variationType: 'compression', notes: 'Resized and recompressed JPEG simulating messaging-app upload.' },
    { match: 'Same image reference', variationType: 'original', notes: 'Baseline identical reference image with partial metadata.' },
    { match: 'Hard negative (earbuds)', variationType: 'similar_distractor', notes: 'Same category and dark-blue palette, but a completely different object.' },
    { match: 'Hard negative (backpack)', variationType: 'similar_distractor', notes: 'Different item sharing similar navy colour family.' },
    { match: 'Hard negative (wallet)', variationType: 'unrelated', notes: 'Unrelated item across category, colour, and location.' },
    { match: 'Hard negative (bottle)', variationType: 'unrelated', notes: 'Unrelated item across category, colour, and location.' },
    { match: 'Hard negative (laptop)', variationType: 'unrelated', notes: 'Unrelated item across category, colour, and location.' },
  ];
  const updateTag = db.prepare(
    `UPDATE match_evaluation_dataset
     SET variation_type = ?, notes = ?
     WHERE label = ? AND (notes = '' OR variation_type = 'original')`
  );
  for (const rule of tagRules) {
    updateTag.run(rule.variationType, rule.notes, rule.match);
  }

  // Generate real angle & distance transformed image files (idempotent)
  const bottleLost = await createVariant(GENERATED_SOURCES.bottle, 'seed_bottle_lost.jpg', 'original');
  const bottleAngle = await createVariant(GENERATED_SOURCES.bottle, 'seed_bottle_angle.jpg', 'angle');
  const bottleDist = await createVariant(GENERATED_SOURCES.bottle, 'seed_bottle_distance.jpg', 'distance');
  const laptopLost = await createVariant(GENERATED_SOURCES.laptop, 'seed_laptop_lost.jpg', 'original');
  const laptopFound = await createVariant(GENERATED_SOURCES.laptop, 'seed_laptop_found.jpg', 'warm');
  const backpackLost = await createVariant(GENERATED_SOURCES.backpack, 'seed_backpack_lost.jpg', 'original');
  const backpackFound = await createVariant(GENERATED_SOURCES.backpack, 'seed_backpack_found.jpg', 'crop_light');
  const backpackDist = await createVariant(GENERATED_SOURCES.backpack, 'seed_backpack_distance.jpg', 'distance');
  const walletLost = await createVariant(GENERATED_SOURCES.wallet, 'seed_wallet_lost.jpg', 'original');
  const walletAngle = await createVariant(GENERATED_SOURCES.wallet, 'seed_wallet_angle.jpg', 'angle');
  const walletFound = await createVariant(GENERATED_SOURCES.wallet, 'seed_wallet_found.jpg', 'bright');
  const bottleFound = await createVariant(GENERATED_SOURCES.bottle, 'seed_bottle_found.jpg', 'bright');
  const earbudsLost = await createVariant(GENERATED_SOURCES.earbuds, 'seed_earbuds_lost.jpg', 'original');
  const earbudsFound = await createVariant(GENERATED_SOURCES.earbuds, 'seed_earbuds_found.jpg', 'compress');

  const checkExists = db.prepare(
    `SELECT 1 FROM match_evaluation_dataset WHERE query_group = ? AND label = ? LIMIT 1`
  );
  const insertExtra = db.prepare(`
    INSERT INTO match_evaluation_dataset (
      query_group, label, lost_item_name, found_item_name,
      lost_image_url, found_image_url, lost_phash, found_phash,
      lost_category, found_category, lost_colour, found_colour,
      lost_brand, found_brand, lost_location, found_location,
      lost_description, found_description, is_relevant,
      variation_type, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const extraRows: Array<Array<string | number>> = [
    // Q1 additions: tilted viewing angle & zoomed-out distance
    [
      'Q1 · Water Bottle', 'Viewing angle variant (11°)', 'Matte Teal Water Bottle', 'Teal Flask (Tilted Photo)',
      bottleLost.url, bottleAngle.url, bottleLost.phash, bottleAngle.phash,
      'Water Bottles', 'Water Bottles', 'Teal', 'Teal', 'HydroPeak', 'HydroPeak',
      'Main Library', 'Main Library', 'matte teal bottle mountain sticker', 'teal stainless bottle tilted angle photo',
      1, 'angle', 'Rotated 11° to measure pHash sensitivity to camera viewing angle.',
    ],
    [
      'Q1 · Water Bottle', 'Distance variant (zoomed out)', 'Matte Teal Water Bottle', 'Teal Bottle (Far Shot)',
      bottleLost.url, bottleDist.url, bottleLost.phash, bottleDist.phash,
      'Water Bottles', 'Water Bottles', 'Teal', 'Teal', 'HydroPeak', '',
      'Main Library', 'Library Courtyard', 'matte teal bottle mountain sticker', 'blue green bottle far distance desk',
      1, 'distance', 'Scaled down to 60% inside a neutral frame to simulate greater capture distance.',
    ],
    // Q2 addition: incomplete description test case
    [
      'Q2 · Laptop Sleeve', 'Incomplete description', 'Silver Laptop Navy Sleeve', 'Blue Case',
      laptopLost.url, laptopFound.url, laptopLost.phash, laptopFound.phash,
      'Laptops and Electronics', 'Laptops and Electronics', 'Silver & Navy', '', '', '',
      'Lecture Hall LT-04', '', 'silver laptop navy woven sleeve tan zipper', 'blue item',
      1, 'incomplete_desc', 'Missing brand, colour, location, and detailed description to observe metadata score drop.',
    ],
    // Q3 addition: tilted viewing angle
    [
      'Q3 · Leather Wallet', 'Viewing angle variant (11°)', 'Brown Leather Bifold Wallet', 'Brown Wallet (Angled Photo)',
      walletLost.url, walletAngle.url, walletLost.phash, walletAngle.phash,
      'Wallets', 'Wallets', 'Dark Brown', 'Brown', 'Bellroy', 'Bellroy',
      'Main Canteen', 'Main Canteen', 'dark brown stitched leather bifold wallet', 'brown stitched wallet angled shot',
      1, 'angle', 'Rotated 11° to test whether wallet remains ranked near the top.',
    ],
    // Q4: Navy Backpack (5 candidates -> eligible for K=3 & K=5)
    [
      'Q4 · Navy Backpack', 'Cropped angle variant', 'Deep Navy Canvas Backpack', 'Navy Backpack (Found)',
      backpackLost.url, backpackFound.url, backpackLost.phash, backpackFound.phash,
      'Bags', 'Bags', 'Navy Blue', 'Navy Blue', 'Harborline', 'Harborline',
      'Campus Walkway Bench', 'Campus Walkway Bench', 'navy canvas backpack leather zipper compass charm', 'dark blue canvas backpack compass charm',
      1, 'angle', 'Cropped and shifted framing of the same backpack.',
    ],
    [
      'Q4 · Navy Backpack', 'Distance variant (zoomed out)', 'Deep Navy Canvas Backpack', 'Blue Backpack (Far Shot)',
      backpackLost.url, backpackDist.url, backpackLost.phash, backpackDist.phash,
      'Bags', 'Bags', 'Navy Blue', 'Blue', 'Harborline', 'Harborline',
      'Campus Walkway Bench', 'Main Gate', 'navy canvas backpack leather zipper compass charm', 'navy blue backpack found near bench',
      1, 'distance', 'Zoomed-out shot testing pHash resilience to capture distance.',
    ],
    [
      'Q4 · Navy Backpack', 'Incomplete description', 'Deep Navy Canvas Backpack', 'Bag Found',
      backpackLost.url, backpackLost.url, backpackLost.phash, backpackLost.phash,
      'Bags', 'Bags', 'Navy Blue', '', '', '',
      'Campus Walkway Bench', '', 'navy canvas backpack leather zipper compass charm', 'found bag',
      1, 'incomplete_desc', 'Minimal 2-word report with blank brand, colour, and location.',
    ],
    [
      'Q4 · Navy Backpack', 'Visually similar distractor (sleeve)', 'Deep Navy Canvas Backpack', 'Navy Laptop Sleeve',
      backpackLost.url, laptopFound.url, backpackLost.phash, laptopFound.phash,
      'Bags', 'Laptops and Electronics', 'Navy Blue', 'Navy', 'Harborline', 'Apple',
      'Campus Walkway Bench', 'LT-04', 'navy canvas backpack leather zipper', 'navy woven fabric laptop sleeve',
      0, 'similar_distractor', 'Shares dark navy colour and woven texture but is a different object.',
    ],
    [
      'Q4 · Navy Backpack', 'Unrelated item (bottle)', 'Deep Navy Canvas Backpack', 'Teal Water Bottle',
      backpackLost.url, bottleFound.url, backpackLost.phash, bottleFound.phash,
      'Bags', 'Water Bottles', 'Navy Blue', 'Teal', 'Harborline', 'HydroPeak',
      'Campus Walkway Bench', 'Main Library', 'navy canvas backpack leather zipper', 'teal stainless steel flask',
      0, 'unrelated', 'Clearly unrelated item for negative control.',
    ],
    // Q5: Small query group with ONLY 2 candidates -> verifies K=3 & K=5 are skipped when insufficient results exist
    [
      'Q5 · Earbuds Case', 'Compressed upload', 'Indigo Earbuds Case', 'Blue Earbuds Case (Compressed)',
      earbudsLost.url, earbudsFound.url, earbudsLost.phash, earbudsFound.phash,
      'Laptops and Electronics', 'Laptops and Electronics', 'Indigo', 'Indigo', 'SoundCore', 'SoundCore',
      'ICT Lab 02', 'ICT Lab 02', 'wireless earbuds matte indigo silicone case', 'blue silicone wireless earbuds case',
      1, 'compression', 'Compressed photo; group intentionally has 2 candidates so K=3 and K=5 report N/A.',
    ],
    [
      'Q5 · Earbuds Case', 'Unrelated item (wallet)', 'Indigo Earbuds Case', 'Brown Leather Wallet',
      earbudsLost.url, walletFound.url, earbudsLost.phash, walletFound.phash,
      'Laptops and Electronics', 'Wallets', 'Indigo', 'Brown', 'SoundCore', 'Bellroy',
      'ICT Lab 02', 'Main Canteen', 'wireless earbuds matte indigo silicone case', 'espresso brown leather wallet',
      0, 'unrelated', 'Negative control inside small 2-candidate query group.',
    ],
  ];

  for (const row of extraRows) {
    const queryGroup = String(row[0]);
    const label = String(row[1]);
    if (!checkExists.get(queryGroup, label)) {
      insertExtra.run(...row);
    }
  }
}

export async function seedIfEmpty(): Promise<void> {
  const userCountRow = db.prepare(`SELECT COUNT(*) as cnt FROM users`).get() as { cnt: number };
  if (userCountRow.cnt > 0) {
    return;
  }

  // Generate authentic original + found-camera-variant images and compute real 64-bit pHashes
  const bottleLost = await createVariant(GENERATED_SOURCES.bottle, 'seed_bottle_lost.jpg', 'original');
  const bottleFound = await createVariant(GENERATED_SOURCES.bottle, 'seed_bottle_found.jpg', 'bright');
  const bottleEvalCrop = await createVariant(GENERATED_SOURCES.bottle, 'seed_bottle_crop.jpg', 'crop_light');

  const laptopLost = await createVariant(GENERATED_SOURCES.laptop, 'seed_laptop_lost.jpg', 'original');
  const laptopFound = await createVariant(GENERATED_SOURCES.laptop, 'seed_laptop_found.jpg', 'warm');
  const laptopEvalComp = await createVariant(GENERATED_SOURCES.laptop, 'seed_laptop_comp.jpg', 'compress');

  const backpackLost = await createVariant(GENERATED_SOURCES.backpack, 'seed_backpack_lost.jpg', 'original');
  const backpackFound = await createVariant(GENERATED_SOURCES.backpack, 'seed_backpack_found.jpg', 'crop_light');

  const walletLost = await createVariant(GENERATED_SOURCES.wallet, 'seed_wallet_lost.jpg', 'original');
  const walletFound = await createVariant(GENERATED_SOURCES.wallet, 'seed_wallet_found.jpg', 'bright');

  const earbudsLost = await createVariant(GENERATED_SOURCES.earbuds, 'seed_earbuds_lost.jpg', 'original');
  const earbudsFound = await createVariant(GENERATED_SOURCES.earbuds, 'seed_earbuds_found.jpg', 'compress');

  // Seed Users — Administrator account starts unclaimed (empty password_hash) until claimed via first-run setup
  // or overridden by process.env.ADMIN_PASSWORD
  const insertUser = db.prepare(`
    INSERT INTO users (full_name, reg_number, email, department, role, contact_number, password_hash, account_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const adminId = Number(
    insertUser.run(
      'University Administrator',
      'ADM-2026-001',
      'admin@vau.ac.lk',
      'ICT Center & Student Affairs',
      'Administrator',
      '+94 24 222 2265',
      '',
      'approved'
    ).lastInsertRowid
  );

  const student1Id = Number(
    insertUser.run(
      'Kasun Perera',
      '2021/ICT/042',
      'kasun.perera@student.vau.ac.lk',
      'Faculty of Technological Studies',
      'Student',
      '+94 77 412 8831',
      '',
      'approved'
    ).lastInsertRowid
  );

  const student2Id = Number(
    insertUser.run(
      'Tharushi Silva',
      '2022/ASP/019',
      'tharushi.silva@student.vau.ac.lk',
      'Faculty of Applied Science',
      'Student',
      '+94 71 908 4412',
      '',
      'approved'
    ).lastInsertRowid
  );

  const staff1Id = Number(
    insertUser.run(
      'Dr. Nimal Fernando',
      'STF-ACAD-118',
      'nimal.fernando@staff.vau.ac.lk',
      'Department of Information Technology',
      'Academic Staff',
      '+94 77 201 6640',
      '',
      'approved'
    ).lastInsertRowid
  );

  const nonAcadId = Number(
    insertUser.run(
      'Ramesh Kumar',
      'STF-NAC-204',
      'ramesh.kumar@staff.vau.ac.lk',
      'Main Library Security Desk',
      'Non-Academic Staff',
      '+94 76 551 0923',
      '',
      'approved'
    ).lastInsertRowid
  );

  const pendingUserId = Number(
    insertUser.run(
      'Dilini Jayawardena',
      '2023/BUS/088',
      'dilini.j@student.vau.ac.lk',
      'Faculty of Business Studies',
      'Student',
      '+94 70 339 7781',
      '',
      'pending'
    ).lastInsertRowid
  );

  // Seed Lost and Found Items
  const insertItem = db.prepare(`
    INSERT INTO items (
      reference_id, reporter_id, type, name, category, description, brand, colour,
      event_date, location, image_url, phash, additional_details, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertQ = db.prepare(`
    INSERT INTO ownership_questions (item_id, question_text, answer_hash, sort_order)
    VALUES (?, ?, ?, ?)
  `);

  // 1. Bottle Lost + Found (Active Open match candidate)
  const lostBottleId = Number(
    insertItem.run(
      'LST-2026-B101',
      student1Id,
      'lost',
      'Matte Teal Insulated Water Bottle',
      'Water Bottles',
      '750ml matte teal stainless steel insulated flask with a small black mountain outline sticker near the bottom.',
      'HydroPeak',
      'Teal',
      '2026-12-14',
      'Main Library Reading Hall',
      bottleLost.url,
      bottleLost.phash,
      'Left beside desk 14 near the west window during afternoon revision.',
      'Open'
    ).lastInsertRowid
  );
  insertQ.run(lostBottleId, 'What small symbol appears above the mountain sticker on the bottle?', hashAnswer('crescent moon'), 0);
  insertQ.run(lostBottleId, 'What initials are scratched underneath the base rim?', hashAnswer('KP 42'), 1);
  recordStatusHistory(lostBottleId, null, 'Open', student1Id, 'Lost report submitted');

  const foundBottleId = Number(
    insertItem.run(
      'FND-2026-B204',
      nonAcadId,
      'found',
      'Teal Stainless Steel Flask',
      'Water Bottles',
      'Insulated teal water bottle with black handle lid and subtle mountain drawing on the lower front.',
      'HydroPeak',
      'Teal',
      '2026-12-14',
      'Main Library Reading Hall',
      bottleFound.url,
      bottleFound.phash,
      'Collected at closing time and held safely at the Library Front Desk.',
      'Open'
    ).lastInsertRowid
  );
  recordStatusHistory(foundBottleId, null, 'Open', nonAcadId, 'Found item logged at Library Desk');

  // 2. Laptop Sleeve Lost + Found (Claim Pending)
  const lostLaptopId = Number(
    insertItem.run(
      'LST-2026-L302',
      staff1Id,
      'lost',
      'Silver Laptop in Navy Woven Sleeve',
      'Laptops and Electronics',
      '14-inch silver aluminum laptop inside a dark navy woven fabric zip sleeve with a tan leather pull tab.',
      'Apple',
      'Silver & Navy',
      '2026-12-12',
      'Lecture Hall LT-04',
      laptopLost.url,
      laptopLost.phash,
      'Left on the front podium table after the Software Engineering lecture.',
      'Claim Pending'
    ).lastInsertRowid
  );
  insertQ.run(lostLaptopId, 'What small sticker or marking is inside the sleeve front pocket?', hashAnswer('room 204'), 0);
  insertQ.run(lostLaptopId, 'What colour is the stitching along the top border of the sleeve?', hashAnswer('white'), 1);
  recordStatusHistory(lostLaptopId, null, 'Open', staff1Id, 'Lost report submitted');
  recordStatusHistory(lostLaptopId, 'Open', 'Claim Pending', staff1Id, 'Ownership claim submitted for review');

  const foundLaptopId = Number(
    insertItem.run(
      'FND-2026-L409',
      nonAcadId,
      'found',
      'Aluminum Laptop with Dark Blue Sleeve',
      'Laptops and Electronics',
      'Slim silver laptop inside a navy canvas zipper sleeve with light leather zipper tab.',
      'Apple',
      'Navy',
      '2026-12-12',
      'Lecture Hall LT-04',
      laptopFound.url,
      laptopFound.phash,
      'Secured in the ICT Center locked storage cabinet.',
      'Claim Pending'
    ).lastInsertRowid
  );
  recordStatusHistory(foundLaptopId, null, 'Open', nonAcadId, 'Found item submitted');
  recordStatusHistory(foundLaptopId, 'Open', 'Claim Pending', staff1Id, 'Claim awaiting admin handover decision');

  // 3. Navy Backpack Lost + Found (Returned!)
  const lostBackpackId = Number(
    insertItem.run(
      'LST-2026-P501',
      student2Id,
      'lost',
      'Deep Navy Canvas Backpack',
      'Bags',
      'Minimalist navy blue canvas daypack with brown leather zipper pulls and a silver compass keychain.',
      'Harborline',
      'Navy Blue',
      '2026-12-08',
      'Campus Walkway Bench',
      backpackLost.url,
      backpackLost.phash,
      'Contained Applied Mathematics lecture binders and a pencil pouch.',
      'Returned'
    ).lastInsertRowid
  );
  insertQ.run(lostBackpackId, 'What keychain is clipped to the front zipper loop?', hashAnswer('silver compass'), 0);
  insertQ.run(lostBackpackId, 'What colour is the notebook inside the main compartment?', hashAnswer('dark green'), 1);
  recordStatusHistory(lostBackpackId, null, 'Open', student2Id, 'Lost report submitted');
  recordStatusHistory(lostBackpackId, 'Open', 'Verified', adminId, 'Ownership answers verified');
  recordStatusHistory(lostBackpackId, 'Verified', 'Returned', adminId, 'Handed over at Student Affairs Office');

  const foundBackpackId = Number(
    insertItem.run(
      'FND-2026-P512',
      nonAcadId,
      'found',
      'Navy Student Backpack with Keychain',
      'Bags',
      'Dark blue canvas backpack with leather zipper tags and circular compass charm on the front pocket.',
      'Harborline',
      'Navy Blue',
      '2026-12-08',
      'Campus Walkway Bench',
      backpackFound.url,
      backpackFound.phash,
      'Verified and collected by owner after ID check.',
      'Returned'
    ).lastInsertRowid
  );
  recordStatusHistory(foundBackpackId, null, 'Open', nonAcadId, 'Found backpack turned in');
  recordStatusHistory(foundBackpackId, 'Open', 'Returned', adminId, 'Returned to Tharushi Silva');

  // 4. Leather Wallet Lost + Found (Open)
  const lostWalletId = Number(
    insertItem.run(
      'LST-2026-W603',
      student1Id,
      'lost',
      'Dark Brown Leather Bifold Wallet',
      'Wallets',
      'Classic espresso brown stitched leather bifold wallet, slim profile with worn grain on the spine.',
      'Bellroy',
      'Dark Brown',
      '2026-12-16',
      'Main Canteen Courtyard',
      walletLost.url,
      walletLost.phash,
      'Slipped out of jacket pocket near the outdoor tables.',
      'Open'
    ).lastInsertRowid
  );
  insertQ.run(lostWalletId, 'Which transport card is tucked in the rear hidden slot?', hashAnswer('sltb bus pass'), 0);
  insertQ.run(lostWalletId, 'What year is printed on the student library sticker inside?', hashAnswer('2024'), 1);
  recordStatusHistory(lostWalletId, null, 'Open', student1Id, 'Lost report submitted');

  const foundWalletId = Number(
    insertItem.run(
      'FND-2026-W618',
      student2Id,
      'found',
      'Espresso Leather Bifold Wallet',
      'Wallets',
      'Dark brown stitched leather wallet found beside the canteen steps.',
      'Bellroy',
      'Brown',
      '2026-12-16',
      'Main Canteen Courtyard',
      walletFound.url,
      walletFound.phash,
      'Handed in to the Student Affairs counter immediately.',
      'Open'
    ).lastInsertRowid
  );
  recordStatusHistory(foundWalletId, null, 'Open', student2Id, 'Found wallet reported');

  // 5. Earbuds Case Lost + Found (Open)
  const lostEarbudsId = Number(
    insertItem.run(
      'LST-2026-E705',
      student2Id,
      'lost',
      'Wireless Earbuds in Indigo Silicone Case',
      'Laptops and Electronics',
      'Compact white wireless earbuds charging case wearing a matte navy-indigo protective silicone shell.',
      'SoundCore',
      'Indigo',
      '2026-12-17',
      'ICT Laboratory 02',
      earbudsLost.url,
      earbudsLost.phash,
      'Left next to workstation 19 after the networking lab session.',
      'Open'
    ).lastInsertRowid
  );
  insertQ.run(lostEarbudsId, 'What mark is inside the top lid of the white charging case?', hashAnswer('blue dot'), 0);
  insertQ.run(lostEarbudsId, 'Which earbud tip size is currently attached?', hashAnswer('small'), 1);
  recordStatusHistory(lostEarbudsId, null, 'Open', student2Id, 'Lost report submitted');

  const foundEarbudsId = Number(
    insertItem.run(
      'FND-2026-E719',
      staff1Id,
      'found',
      'Blue Silicone Wireless Earbuds Case',
      'Laptops and Electronics',
      'Matte indigo rubberized earbuds case discovered beside the desktop monitors.',
      'SoundCore',
      'Indigo',
      '2026-12-17',
      'ICT Laboratory 02',
      earbudsFound.url,
      earbudsFound.phash,
      'Stored securely inside the lab technician cabinet.',
      'Open'
    ).lastInsertRowid
  );
  recordStatusHistory(foundEarbudsId, null, 'Open', staff1Id, 'Found item logged after lab');

  // 6. Metadata-only Lost Item (no photo)
  const lostIdCardId = Number(
    insertItem.run(
      'LST-2026-C801',
      student1Id,
      'lost',
      'University Student ID Card',
      'ID Cards',
      'Student identification card on a thin navy university lanyard with a clear plastic vertical holder.',
      'University of Vavuniya',
      'Navy',
      '2026-12-18',
      'Main Auditorium Entrance',
      null,
      null,
      'Misplaced during ICT Expo 5.0 rehearsal.',
      'Open'
    ).lastInsertRowid
  );
  insertQ.run(lostIdCardId, 'What batch code is printed directly under the portrait photo?', hashAnswer('2021 ict'), 0);
  insertQ.run(lostIdCardId, 'What sticker is placed on the back of the clear plastic holder?', hashAnswer('library pass'), 1);
  recordStatusHistory(lostIdCardId, null, 'Open', student1Id, 'Lost report submitted without image');

  // Seed Claims + Verification Attempts
  const insertClaim = db.prepare(`
    INSERT INTO claims (
      reference_id, found_item_id, lost_item_id, claimant_id, notes, status,
      matched_score, verification_passed_count, verification_total_count, admin_remarks,
      reviewed_by, reviewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const claimPendingId = Number(
    insertClaim.run(
      'CLM-2026-041',
      foundLaptopId,
      lostLaptopId,
      staff1Id,
      'I left this sleeve on the LT-04 podium right after the 10:30 AM lecture.',
      'Verification Passed',
      94.5,
      2,
      2,
      'Awaiting physical serial check during office hours.',
      null,
      null
    ).lastInsertRowid
  );

  db.prepare(`
    INSERT INTO claim_verification_attempts (claim_id, user_id, passed_count, total_count, outcome)
    VALUES (?, ?, ?, ?, ?)
  `).run(claimPendingId, staff1Id, 2, 2, 'passed');

  const claimApprovedId = Number(
    insertClaim.run(
      'CLM-2026-028',
      foundBackpackId,
      lostBackpackId,
      student2Id,
      'My compass keychain and green math notebook are inside.',
      'Approved',
      96.2,
      2,
      2,
      'Verified in person with Student ID card at Student Affairs Desk.',
      adminId,
      '2026-12-09 14:20:00'
    ).lastInsertRowid
  );

  db.prepare(`
    INSERT INTO claim_verification_attempts (claim_id, user_id, passed_count, total_count, outcome)
    VALUES (?, ?, ?, ?, ?)
  `).run(claimApprovedId, student2Id, 2, 2, 'passed');

  // Seed Notifications
  createNotification(student1Id, 'Possible match detected', 'A found teal flask logged at Main Library Reading Hall scored highly against LST-2026-B101.', 'match', foundBottleId, null);
  createNotification(student1Id, 'Possible match detected', 'A dark brown leather wallet found at Main Canteen Courtyard closely matches LST-2026-W603.', 'match', foundWalletId, null);
  createNotification(staff1Id, 'Claim verification passed', 'Your ownership answers for CLM-2026-041 passed automated comparison and await administrator review.', 'claim', foundLaptopId, claimPendingId);
  createNotification(student2Id, 'Item marked returned', 'Your claim CLM-2026-028 for Deep Navy Canvas Backpack has been approved and marked Returned.', 'claim', foundBackpackId, claimApprovedId);
  createNotification(adminId, 'Pending account approval', 'Dilini Jayawardena (2023/BUS/088) submitted a university registration awaiting review.', 'account', null, null);
  createNotification(adminId, 'Claim awaiting final decision', 'Claim CLM-2026-041 passed ownership verification and is ready for handover approval.', 'claim', foundLaptopId, claimPendingId);

  // Seed Labelled Evaluation Dataset (using real images + real pHashes across 3 query groups of 5 candidates each = 15 labelled pairs)
  const insertEval = db.prepare(`
    INSERT INTO match_evaluation_dataset (
      query_group, label, lost_item_name, found_item_name,
      lost_image_url, found_image_url, lost_phash, found_phash,
      lost_category, found_category, lost_colour, found_colour,
      lost_brand, found_brand, lost_location, found_location,
      lost_description, found_description, is_relevant
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const evalRows: Array<Array<string | number>> = [
    // Query 1: Teal Water Bottle (3 relevant, 2 distractors)
    ['Q1 · Water Bottle', 'Exact brightness variant', 'Matte Teal Water Bottle', 'Teal Stainless Steel Flask', bottleLost.url, bottleFound.url, bottleLost.phash, bottleFound.phash, 'Water Bottles', 'Water Bottles', 'Teal', 'Teal', 'HydroPeak', 'HydroPeak', 'Main Library', 'Main Library', 'matte teal bottle mountain sticker', 'teal stainless flask mountain drawing', 1],
    ['Q1 · Water Bottle', 'Cropped angle variant', 'Matte Teal Water Bottle', 'Teal Bottle (Desk Photo)', bottleLost.url, bottleEvalCrop.url, bottleLost.phash, bottleEvalCrop.phash, 'Water Bottles', 'Water Bottles', 'Teal', 'Teal', 'HydroPeak', 'HydroPeak', 'Main Library', 'Library West Wing', 'matte teal bottle mountain sticker', 'teal flask lid desk photo', 1],
    ['Q1 · Water Bottle', 'Same image reference', 'Matte Teal Water Bottle', 'Teal Flask Archive Photo', bottleLost.url, bottleLost.url, bottleLost.phash, bottleLost.phash, 'Water Bottles', 'Water Bottles', 'Teal', 'Teal', 'HydroPeak', '', 'Main Library', 'Reading Hall', 'matte teal insulated water bottle', 'insulated teal water bottle', 1],
    ['Q1 · Water Bottle', 'Hard negative (backpack)', 'Matte Teal Water Bottle', 'Navy Canvas Backpack', bottleLost.url, backpackFound.url, bottleLost.phash, backpackFound.phash, 'Water Bottles', 'Bags', 'Teal', 'Navy', 'HydroPeak', 'Harborline', 'Main Library', 'Campus Bench', 'matte teal water bottle', 'navy blue canvas backpack', 0],
    ['Q1 · Water Bottle', 'Hard negative (wallet)', 'Matte Teal Water Bottle', 'Brown Leather Wallet', bottleLost.url, walletFound.url, bottleLost.phash, walletFound.phash, 'Water Bottles', 'Wallets', 'Teal', 'Brown', 'HydroPeak', 'Bellroy', 'Main Library', 'Main Canteen', 'matte teal water bottle', 'brown leather bifold wallet', 0],

    // Query 2: Silver Laptop & Navy Sleeve (3 relevant, 2 distractors)
    ['Q2 · Laptop Sleeve', 'Warm lighting variant', 'Silver Laptop Navy Sleeve', 'Aluminum Laptop Blue Sleeve', laptopLost.url, laptopFound.url, laptopLost.phash, laptopFound.phash, 'Laptops and Electronics', 'Laptops and Electronics', 'Silver & Navy', 'Navy', 'Apple', 'Apple', 'Lecture Hall LT-04', 'Lecture Hall LT-04', 'silver laptop navy woven sleeve tan zipper', 'aluminum laptop navy zipper sleeve', 1],
    ['Q2 · Laptop Sleeve', 'Compressed upload', 'Silver Laptop Navy Sleeve', 'Laptop Sleeve Compressed Capture', laptopLost.url, laptopEvalComp.url, laptopLost.phash, laptopEvalComp.phash, 'Laptops and Electronics', 'Laptops and Electronics', 'Silver & Navy', 'Navy', 'Apple', 'Apple', 'Lecture Hall LT-04', 'ICT Center', 'silver laptop navy woven sleeve', 'silver laptop navy fabric case', 1],
    ['Q2 · Laptop Sleeve', 'Same image reference', 'Silver Laptop Navy Sleeve', 'Laptop Podium Archive', laptopLost.url, laptopLost.url, laptopLost.phash, laptopLost.phash, 'Laptops and Electronics', 'Laptops and Electronics', 'Silver & Navy', 'Silver & Navy', 'Apple', '', 'Lecture Hall LT-04', 'LT-04', 'silver laptop navy sleeve', 'laptop woven fabric sleeve', 1],
    ['Q2 · Laptop Sleeve', 'Hard negative (earbuds)', 'Silver Laptop Navy Sleeve', 'Indigo Earbuds Case', laptopLost.url, earbudsFound.url, laptopLost.phash, earbudsFound.phash, 'Laptops and Electronics', 'Laptops and Electronics', 'Silver & Navy', 'Indigo', 'Apple', 'SoundCore', 'Lecture Hall LT-04', 'ICT Lab 02', 'silver laptop navy woven sleeve', 'indigo silicone earbuds case', 0],
    ['Q2 · Laptop Sleeve', 'Hard negative (backpack)', 'Silver Laptop Navy Sleeve', 'Navy Canvas Backpack', laptopLost.url, backpackLost.url, laptopLost.phash, backpackLost.phash, 'Laptops and Electronics', 'Bags', 'Silver & Navy', 'Navy', 'Apple', 'Harborline', 'Lecture Hall LT-04', 'Campus Walkway', 'silver laptop navy woven sleeve', 'navy canvas daypack compass charm', 0],

    // Query 3: Leather Wallet (2 relevant, 3 distractors)
    ['Q3 · Leather Wallet', 'Bright lighting variant', 'Brown Leather Bifold Wallet', 'Espresso Leather Wallet', walletLost.url, walletFound.url, walletLost.phash, walletFound.phash, 'Wallets', 'Wallets', 'Dark Brown', 'Brown', 'Bellroy', 'Bellroy', 'Main Canteen', 'Main Canteen', 'dark brown stitched leather bifold wallet', 'dark brown leather wallet canteen steps', 1],
    ['Q3 · Leather Wallet', 'Same image reference', 'Brown Leather Bifold Wallet', 'Leather Wallet Reference', walletLost.url, walletLost.url, walletLost.phash, walletLost.phash, 'Wallets', 'Wallets', 'Dark Brown', 'Dark Brown', 'Bellroy', '', 'Main Canteen', 'Student Affairs', 'dark brown leather bifold wallet', 'espresso brown bifold wallet', 1],
    ['Q3 · Leather Wallet', 'Hard negative (bottle)', 'Brown Leather Bifold Wallet', 'Teal Water Bottle', walletLost.url, bottleFound.url, walletLost.phash, bottleFound.phash, 'Wallets', 'Water Bottles', 'Dark Brown', 'Teal', 'Bellroy', 'HydroPeak', 'Main Canteen', 'Main Library', 'dark brown leather wallet', 'teal stainless flask', 0],
    ['Q3 · Leather Wallet', 'Hard negative (earbuds)', 'Brown Leather Bifold Wallet', 'Indigo Earbuds Case', walletLost.url, earbudsLost.url, walletLost.phash, earbudsLost.phash, 'Wallets', 'Laptops and Electronics', 'Dark Brown', 'Indigo', 'Bellroy', 'SoundCore', 'Main Canteen', 'ICT Lab 02', 'dark brown leather wallet', 'white earbuds indigo silicone cover', 0],
    ['Q3 · Leather Wallet', 'Hard negative (laptop)', 'Brown Leather Bifold Wallet', 'Silver Laptop Sleeve', walletLost.url, laptopFound.url, walletLost.phash, laptopFound.phash, 'Wallets', 'Laptops and Electronics', 'Dark Brown', 'Navy', 'Bellroy', 'Apple', 'Main Canteen', 'LT-04', 'dark brown leather wallet', 'silver laptop navy sleeve', 0],
  ];

  for (const row of evalRows) {
    insertEval.run(...row);
  }

  // Enrich with Section 7 angle, distance, incomplete-description, distractor, and small-query test cases
  await ensureEvaluationPlanDataset();

  // Record initial baseline evaluation run computed directly from real DB hashes
  const settings = getMatchingSettings();
  const evalInput = (
    db.prepare(`SELECT * FROM match_evaluation_dataset`).all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    queryGroup: String(r.query_group),
    label: String(r.label),
    variationType: String(r.variation_type ?? 'original') as import('./matching.ts').VariationType,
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

  const evalSummary = evaluateDataset(evalInput, settings);
  db.prepare(`
    INSERT INTO evaluation_results (
      run_label, image_weight, metadata_weight, min_threshold,
      dataset_size, query_count, precision_at_3, precision_at_5, executed_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'Baseline pHash (70/30)',
    settings.imageWeight,
    settings.metadataWeight,
    settings.minScoreThreshold,
    evalSummary.totalPairs,
    evalSummary.totalQueries,
    evalSummary.meanPrecisionAt3 ?? 0,
    evalSummary.meanPrecisionAt5 ?? 0,
    adminId
  );

  logAudit(adminId, 'System Seed', 'DATABASE_INIT', 'Initialized FindIt SQLite schema, sample University of Vavuniya items, real pHashes, and Precision@K benchmark dataset.');
  logAudit(student1Id, 'Kasun Perera', 'LOST_REPORT_CREATED', 'Submitted lost report LST-2026-B101 (Matte Teal Insulated Water Bottle).');
  logAudit(nonAcadId, 'Ramesh Kumar', 'FOUND_REPORT_CREATED', 'Submitted found report FND-2026-B204 (Teal Stainless Steel Flask).');
  logAudit(adminId, 'University Administrator', 'CLAIM_APPROVED', 'Approved claim CLM-2026-028 and marked Deep Navy Canvas Backpack as Returned.');
  logAudit(pendingUserId, 'Dilini Jayawardena', 'ACCOUNT_REGISTERED', 'New student account awaiting administrator approval.');
}
