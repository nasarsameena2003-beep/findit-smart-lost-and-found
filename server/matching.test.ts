import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySimilarity,
  computeCombinedMatch,
  computeMetadataSimilarity,
  computePHashFromGrayscale,
  computePrecisionAtK,
  escapeCsvCell,
  evaluateDataset,
  hammingDistance,
  imageSimilarityFromDistance,
} from './matching.ts';

test('computePHashFromGrayscale produces deterministic 16-char hex hashes', () => {
  const gradA = new Uint8Array(1024);
  const gradB = new Uint8Array(1024);
  const distinct = new Uint8Array(1024);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const base = Math.floor(((x / 31) * 0.6 + (y / 31) * 0.4) * 190);
      gradA[y * 32 + x] = base;
      // Uniform brightness shift should yield identical pHash (DC excluded)
      gradB[y * 32 + x] = Math.min(255, base + 25);
      // Inverted / checkerboard pattern should yield high Hamming distance
      distinct[y * 32 + x] = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? 230 : 20);
    }
  }
  const hashA = computePHashFromGrayscale(gradA);
  const hashB = computePHashFromGrayscale(gradB);
  const hashC = computePHashFromGrayscale(distinct);

  assert.equal(hashA.length, 16);
  assert.match(hashA, /^[0-9a-f]{16}$/);
  assert.equal(hammingDistance(hashA, hashB), 0);
  assert.ok(hammingDistance(hashA, hashC) >= 16);
});

test('hammingDistance and imageSimilarityFromDistance calculate exact bit deltas', () => {
  assert.equal(hammingDistance('0000000000000000', '0000000000000000'), 0);
  assert.equal(hammingDistance('0000000000000000', 'ffffffffffffffff'), 64);
  assert.equal(hammingDistance('f000000000000000', '0000000000000000'), 4);
  assert.equal(imageSimilarityFromDistance(0), 100);
  assert.equal(imageSimilarityFromDistance(16), 75);
  assert.equal(imageSimilarityFromDistance(64), 0);
});

test('computeMetadataSimilarity weights category, colour, brand, location, and description', () => {
  const identical = computeMetadataSimilarity(
    { category: 'Water Bottles', colour: 'Teal', brand: 'HydroPeak', location: 'Main Library', description: 'teal bottle mountain sticker' },
    { category: 'Water Bottles', colour: 'Teal', brand: 'HydroPeak', location: 'Main Library', description: 'teal bottle mountain sticker' }
  );
  assert.equal(identical.score, 100);
  assert.ok(identical.matchedFields.includes('Category'));
  assert.ok(identical.matchedFields.includes('Location'));

  const unrelated = computeMetadataSimilarity(
    { category: 'Water Bottles', colour: 'Teal', brand: 'HydroPeak', location: 'Main Library', description: 'metal flask' },
    { category: 'Wallets', colour: 'Brown', brand: 'Bellroy', location: 'Canteen', description: 'leather bifold' }
  );
  assert.equal(unrelated.score, 0);
  assert.equal(unrelated.matchedFields.length, 0);
});

test('computeCombinedMatch respects configurable 70/30 weights and metadata-only fallback', () => {
  const res = computeCombinedMatch({
    lostHash: 'abcd1234abcd1234',
    foundHash: 'abcd1234abcd1234',
    lostMeta: { category: 'Bags', colour: 'Navy', brand: 'Harbor', location: 'Library', description: 'navy canvas bag' },
    foundMeta: { category: 'Bags', colour: 'Navy', brand: 'Harbor', location: 'Library', description: 'navy canvas bag' },
    config: { imageWeight: 0.7, metadataWeight: 0.3 },
  });
  assert.equal(res.imageSimilarity, 100);
  assert.equal(res.metadataScore, 100);
  assert.equal(res.overallScore, 100);
  assert.equal(res.similarityLabel, 'High Similarity');

  const metaOnly = computeCombinedMatch({
    lostHash: null,
    foundHash: 'abcd1234abcd1234',
    lostMeta: { category: 'ID Cards', colour: 'Navy', brand: 'UoV', location: 'Auditorium', description: 'student card' },
    foundMeta: { category: 'ID Cards', colour: 'Navy', brand: 'UoV', location: 'Auditorium', description: 'student card' },
  });
  assert.equal(metaOnly.imageSimilarity, null);
  assert.equal(metaOnly.usedMetadataWeight, 100);
  assert.equal(classifySimilarity(62), 'Medium Similarity');
  assert.equal(classifySimilarity(32), 'Low Similarity');
});

test('computePrecisionAtK and evaluateDataset compute Precision@K only where enough results exist and flag limitations', () => {
  assert.equal(computePrecisionAtK([true, true, false, true, false], 3), 0.6667);
  assert.equal(computePrecisionAtK([true, true, false, true, false], 5), 0.6);

  const summary = evaluateDataset(
    [
      // Q_SMALL has only 2 candidates -> P@3 and P@5 must be null
      {
        id: 1,
        queryGroup: 'Q_SMALL',
        label: 'Exact match',
        variationType: 'original',
        lostItemName: 'Bottle A',
        foundItemName: 'Bottle B',
        lostImageUrl: '/a.jpg',
        foundImageUrl: '/b.jpg',
        lostPhash: '0000000000000000',
        foundPhash: '0000000000000000',
        lostMeta: { category: 'Water Bottles', colour: 'Teal', location: 'Library', description: 'teal flask' },
        foundMeta: { category: 'Water Bottles', colour: 'Teal', location: 'Library', description: 'teal flask' },
        isRelevant: true,
      },
      {
        id: 2,
        queryGroup: 'Q_SMALL',
        label: 'Negative',
        variationType: 'unrelated',
        lostItemName: 'Bottle A',
        foundItemName: 'Wallet Z',
        lostImageUrl: '/a.jpg',
        foundImageUrl: '/z.jpg',
        lostPhash: '0000000000000000',
        foundPhash: 'ffffffffffffffff',
        lostMeta: { category: 'Water Bottles', colour: 'Teal', location: 'Library', description: 'teal flask' },
        foundMeta: { category: 'Wallets', colour: 'Brown', location: 'Canteen', description: 'brown leather' },
        isRelevant: false,
      },
      // Q_FULL has 3 candidates -> eligible for P@3, NOT P@5
      {
        id: 3,
        queryGroup: 'Q_FULL',
        label: 'Incomplete desc',
        variationType: 'incomplete_desc',
        lostItemName: 'Laptop Sleeve',
        foundItemName: 'Blue Item',
        lostImageUrl: '/l1.jpg',
        foundImageUrl: '/l2.jpg',
        lostPhash: '0000000000000000',
        foundPhash: '0000000000000000',
        lostMeta: { category: 'Laptops and Electronics', colour: 'Navy', brand: 'Apple', location: 'LT-04', description: 'silver laptop navy sleeve' },
        foundMeta: { category: 'Laptops and Electronics', colour: '', brand: '', location: '', description: 'blue' },
        isRelevant: true,
      },
      {
        id: 4,
        queryGroup: 'Q_FULL',
        label: 'Angle drop',
        variationType: 'angle',
        lostItemName: 'Laptop Sleeve',
        foundItemName: 'Angled Sleeve',
        lostImageUrl: '/l1.jpg',
        foundImageUrl: '/l3.jpg',
        lostPhash: '0000000000000000',
        foundPhash: 'ffff000000000000',
        lostMeta: { category: 'Laptops and Electronics', colour: 'Navy', brand: 'Apple', location: 'LT-04', description: 'silver laptop navy sleeve' },
        foundMeta: { category: 'Laptops and Electronics', colour: 'Navy', brand: 'Apple', location: 'LT-04', description: 'navy laptop sleeve' },
        isRelevant: true,
      },
      {
        id: 5,
        queryGroup: 'Q_FULL',
        label: 'Similar distractor',
        variationType: 'similar_distractor',
        lostItemName: 'Laptop Sleeve',
        foundItemName: 'Navy Bag',
        lostImageUrl: '/l1.jpg',
        foundImageUrl: '/b1.jpg',
        lostPhash: '0000000000000000',
        foundPhash: '0f00000000000000',
        lostMeta: { category: 'Laptops and Electronics', colour: 'Navy', brand: 'Apple', location: 'LT-04', description: 'navy laptop sleeve' },
        foundMeta: { category: 'Bags', colour: 'Navy', brand: 'Harbor', location: 'LT-04', description: 'navy canvas bag' },
        isRelevant: false,
      },
    ],
    { minScoreThreshold: 45 }
  );

  assert.equal(summary.totalPairs, 5);
  assert.equal(summary.eligibleQueriesForK3, 1);
  assert.equal(summary.eligibleQueriesForK5, 0);
  assert.equal(summary.meanPrecisionAt3, 0.6667);
  assert.equal(summary.meanPrecisionAt5, null);

  const qSmall = summary.queries.find((q) => q.queryGroup === 'Q_SMALL')!;
  assert.equal(qSmall.precisionAt3, null);
  assert.equal(qSmall.precisionAt5, null);
  assert.equal(qSmall.hasEnoughForK3, false);

  assert.equal(summary.top3HitRate, 1);
  assert.equal(summary.meanFirstRelevantRank, 1);
  assert.ok(summary.limitations.incompleteDescriptionCases.length >= 1);
  assert.ok(summary.limitations.lightingAngleDrops.length >= 1);
  assert.ok(summary.limitations.visuallySimilarFalsePositives.length >= 1);
});

test('escapeCsvCell neutralizes spreadsheet formula prefixes', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('Normal "quoted" text'), `"Normal ""quoted"" text"`);
});
