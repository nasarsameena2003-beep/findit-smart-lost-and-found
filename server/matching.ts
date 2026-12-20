export interface MetadataInput {
  category: string;
  colour?: string | null;
  brand?: string | null;
  location?: string | null;
  description?: string | null;
  title?: string | null;
}

export interface MetadataMatchResult {
  score: number;
  matchedFields: string[];
  breakdown: {
    category: number;
    colour: number;
    brand: number;
    location: number;
    description: number;
  };
}

export type SimilarityLabel = 'High Similarity' | 'Medium Similarity' | 'Low Similarity';

export interface CombinedMatchResult {
  imageSimilarity: number | null;
  metadataScore: number;
  overallScore: number;
  hammingDistance: number | null;
  similarityLabel: SimilarityLabel;
  matchedFields: string[];
  usedImageWeight: number;
  usedMetadataWeight: number;
  breakdown: MetadataMatchResult['breakdown'];
}

export interface MatchingConfig {
  imageWeight: number;
  metadataWeight: number;
  minScoreThreshold: number;
}

const DEFAULT_STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
  'by', 'is', 'was', 'were', 'are', 'it', 'this', 'that', 'my', 'i', 'near',
  'from', 'left', 'lost', 'found', 'item', 'very', 'has', 'have', 'been',
]);

// Precompute 32x32 DCT-II cosine matrix for deterministic pHash calculation
const DCT_SIZE = 32;
const DCT_LOW = 8;

const COS_TABLE: number[][] = Array.from({ length: DCT_LOW }, (_, u) =>
  Array.from({ length: DCT_SIZE }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * DCT_SIZE)))
);

/**
 * Computes a 64-bit Perceptual Hash (pHash) from a 32x32 grayscale pixel array (1024 values).
 * Applies 2D DCT-II, selects the top-left 8x8 low-frequency coefficients, computes the median
 * excluding the DC term (0,0), and emits a 16-character hexadecimal hash string.
 */
export function computePHashFromGrayscale(pixels: ArrayLike<number>): string {
  if (pixels.length !== DCT_SIZE * DCT_SIZE) {
    throw new Error(`Expected ${DCT_SIZE * DCT_SIZE} grayscale pixels, received ${pixels.length}`);
  }

  // Separable 2D DCT: first transform rows for u in [0..7]
  const rowTransformed: number[] = new Array(DCT_SIZE * DCT_LOW).fill(0);
  for (let y = 0; y < DCT_SIZE; y++) {
    const rowOffset = y * DCT_SIZE;
    for (let u = 0; u < DCT_LOW; u++) {
      let sum = 0;
      const cosRow = COS_TABLE[u];
      for (let x = 0; x < DCT_SIZE; x++) {
        sum += pixels[rowOffset + x] * cosRow[x];
      }
      rowTransformed[y * DCT_LOW + u] = sum;
    }
  }

  // Then transform columns for v in [0..7]
  const dctCoeffs: number[] = new Array(DCT_LOW * DCT_LOW).fill(0);
  for (let v = 0; v < DCT_LOW; v++) {
    const cosCol = COS_TABLE[v];
    for (let u = 0; u < DCT_LOW; u++) {
      let sum = 0;
      for (let y = 0; y < DCT_SIZE; y++) {
        sum += rowTransformed[y * DCT_LOW + u] * cosCol[y];
      }
      const cu = u === 0 ? Math.SQRT1_2 : 1;
      const cv = v === 0 ? Math.SQRT1_2 : 1;
      dctCoeffs[v * DCT_LOW + u] = 0.25 * cu * cv * sum;
    }
  }

  // Median of the 63 AC coefficients (excludes DC term at index 0 for brightness invariance)
  const acCoeffs = dctCoeffs.slice(1).sort((a, b) => a - b);
  const median = acCoeffs[Math.floor(acCoeffs.length / 2)];

  let hex = '';
  for (let nibble = 0; nibble < 16; nibble++) {
    let val = 0;
    for (let bit = 0; bit < 4; bit++) {
      const idx = nibble * 4 + bit;
      val = (val << 1) | (dctCoeffs[idx] > median + 1e-9 ? 1 : 0);
    }
    hex += val.toString(16);
  }
  return hex;
}

const HEX_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * Exact Hamming distance between two equal-length hexadecimal perceptual hashes.
 */
export function hammingDistance(hashA: string, hashB: string): number {
  const a = hashA.trim().toLowerCase();
  const b = hashB.trim().toLowerCase();
  if (!a || !b || a.length !== b.length) {
    throw new Error('Perceptual hashes must be non-empty strings of equal length');
  }
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    const na = parseInt(a[i], 16);
    const nb = parseInt(b[i], 16);
    if (Number.isNaN(na) || Number.isNaN(nb)) {
      throw new Error('Invalid hexadecimal character in perceptual hash');
    }
    distance += HEX_POPCOUNT[na ^ nb];
  }
  return distance;
}

/**
 * Converts a 64-bit Hamming distance (0..64) into an image similarity percentage (0..100).
 */
export function imageSimilarityFromDistance(distance: number, hashBits = 64): number {
  const clamped = Math.max(0, Math.min(hashBits, distance));
  return Math.round(((hashBits - clamped) / hashBits) * 10000) / 100;
}

function normalizeText(value?: string | null): string {
  return (value ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function tokenize(value?: string | null): Set<string> {
  const norm = normalizeText(value);
  if (!norm) return new Set();
  const tokens = norm.split(' ').filter((w) => w.length > 1 && !DEFAULT_STOP_WORDS.has(w));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function fuzzyFieldScore(a?: string | null, b?: string | null): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;
  return jaccardSimilarity(tokenize(na), tokenize(nb));
}

/**
 * Computes metadata similarity percentage across category, colour, brand, location, and description.
 */
export function computeMetadataSimilarity(
  lost: MetadataInput,
  found: MetadataInput
): MetadataMatchResult {
  const categoryScore = fuzzyFieldScore(lost.category, found.category);
  const colourScore = fuzzyFieldScore(lost.colour, found.colour);
  const brandScore = fuzzyFieldScore(lost.brand, found.brand);
  const locationScore = fuzzyFieldScore(lost.location, found.location);

  const lostDescTokens = tokenize(`${lost.title ?? ''} ${lost.description ?? ''}`);
  const foundDescTokens = tokenize(`${found.title ?? ''} ${found.description ?? ''}`);
  const descriptionScore = jaccardSimilarity(lostDescTokens, foundDescTokens);

  const matchedFields: string[] = [];
  if (categoryScore >= 0.8) matchedFields.push('Category');
  if (colourScore >= 0.6) matchedFields.push('Colour');
  if (brandScore >= 0.6) matchedFields.push('Brand');
  if (locationScore >= 0.5) matchedFields.push('Location');
  if (descriptionScore >= 0.2) matchedFields.push('Description');

  const weighted =
    categoryScore * 0.3 +
    colourScore * 0.2 +
    brandScore * 0.15 +
    locationScore * 0.2 +
    descriptionScore * 0.15;

  return {
    score: Math.round(weighted * 10000) / 100,
    matchedFields,
    breakdown: {
      category: Math.round(categoryScore * 100),
      colour: Math.round(colourScore * 100),
      brand: Math.round(brandScore * 100),
      location: Math.round(locationScore * 100),
      description: Math.round(descriptionScore * 100),
    },
  };
}

export function classifySimilarity(score: number): SimilarityLabel {
  if (score >= 75) return 'High Similarity';
  if (score >= 50) return 'Medium Similarity';
  return 'Low Similarity';
}

/**
 * Combines pHash image similarity and metadata similarity using configurable weights.
 * Defaults to 70% image similarity and 30% metadata similarity.
 */
export function computeCombinedMatch(params: {
  lostHash?: string | null;
  foundHash?: string | null;
  lostMeta: MetadataInput;
  foundMeta: MetadataInput;
  config?: Partial<MatchingConfig>;
}): CombinedMatchResult {
  const rawImgW = params.config?.imageWeight ?? 0.7;
  const rawMetaW = params.config?.metadataWeight ?? 0.3;
  const totalW = rawImgW + rawMetaW || 1;
  const imgW = rawImgW / totalW;
  const metaW = rawMetaW / totalW;

  const meta = computeMetadataSimilarity(params.lostMeta, params.foundMeta);

  if (params.lostHash && params.foundHash) {
    const distance = hammingDistance(params.lostHash, params.foundHash);
    const imgSim = imageSimilarityFromDistance(distance);
    const overall = Math.round((imgSim * imgW + meta.score * metaW) * 100) / 100;
    return {
      imageSimilarity: imgSim,
      metadataScore: meta.score,
      overallScore: overall,
      hammingDistance: distance,
      similarityLabel: classifySimilarity(overall),
      matchedFields: meta.matchedFields,
      usedImageWeight: Math.round(imgW * 100),
      usedMetadataWeight: Math.round(metaW * 100),
      breakdown: meta.breakdown,
    };
  }

  return {
    imageSimilarity: null,
    metadataScore: meta.score,
    overallScore: meta.score,
    hammingDistance: null,
    similarityLabel: classifySimilarity(meta.score),
    matchedFields: meta.matchedFields,
    usedImageWeight: 0,
    usedMetadataWeight: 100,
    breakdown: meta.breakdown,
  };
}

/**
 * Precision@K = Relevant items among top K results / K
 */
export function computePrecisionAtK(rankedRelevances: boolean[], k: number): number {
  if (k <= 0) return 0;
  const topK = rankedRelevances.slice(0, k);
  const relevantCount = topK.filter(Boolean).length;
  return Math.round((relevantCount / k) * 10000) / 10000;
}

export type VariationType =
  | 'original'
  | 'lighting'
  | 'angle'
  | 'distance'
  | 'compression'
  | 'incomplete_desc'
  | 'similar_distractor'
  | 'unrelated';

export interface EvalPairInput {
  id: number;
  queryGroup: string;
  label: string;
  variationType?: VariationType;
  notes?: string;
  lostItemName: string;
  foundItemName: string;
  lostImageUrl: string;
  foundImageUrl: string;
  lostPhash: string;
  foundPhash: string;
  lostMeta: MetadataInput;
  foundMeta: MetadataInput;
  isRelevant: boolean;
}

export type LimitationFlag =
  | 'visually_similar_distractor'
  | 'lighting_angle_drop'
  | 'incomplete_description'
  | 'below_threshold_relevant';

export interface EvaluatedPair extends EvalPairInput {
  variationType: VariationType;
  notes: string;
  hammingDistance: number;
  imageSimilarity: number;
  metadataScore: number;
  overallScore: number;
  similarityLabel: SimilarityLabel;
  matchedFields: string[];
  rank: number;
  limitationFlags: LimitationFlag[];
}

export interface QueryEvaluationSummary {
  queryGroup: string;
  totalCandidates: number;
  relevantCount: number;
  hasEnoughForK3: boolean;
  hasEnoughForK5: boolean;
  precisionAt3: number | null;
  precisionAt5: number | null;
  top3RelevantCount: number;
  top5RelevantCount: number;
  firstRelevantRank: number | null;
  pairs: EvaluatedPair[];
}

export interface LimitationSummary {
  visuallySimilarFalsePositives: Array<{
    id: number;
    queryGroup: string;
    label: string;
    foundItemName: string;
    rank: number;
    overallScore: number;
    imageSimilarity: number;
    metadataScore: number;
  }>;
  lightingAngleDrops: Array<{
    id: number;
    queryGroup: string;
    label: string;
    foundItemName: string;
    variationType: VariationType;
    hammingDistance: number;
    imageSimilarity: number;
    rank: number;
  }>;
  incompleteDescriptionCases: Array<{
    id: number;
    queryGroup: string;
    label: string;
    foundItemName: string;
    metadataScore: number;
    overallScore: number;
    rank: number;
  }>;
  lowScoringRelevant: Array<{
    id: number;
    queryGroup: string;
    label: string;
    foundItemName: string;
    overallScore: number;
    rank: number;
  }>;
}

export function evaluateDataset(
  dataset: EvalPairInput[],
  config?: Partial<MatchingConfig>
): {
  totalPairs: number;
  totalQueries: number;
  relevantPairs: number;
  nonRelevantPairs: number;
  eligibleQueriesForK3: number;
  eligibleQueriesForK5: number;
  meanPrecisionAt3: number | null;
  meanPrecisionAt5: number | null;
  top3HitRate: number;
  meanFirstRelevantRank: number | null;
  variationBreakdown: Record<string, number>;
  limitations: LimitationSummary;
  queries: QueryEvaluationSummary[];
  rankedPairs: EvaluatedPair[];
} {
  const threshold = config?.minScoreThreshold ?? 45;
  const byGroup = new Map<string, EvalPairInput[]>();
  const variationBreakdown: Record<string, number> = {};

  for (const row of dataset) {
    const existing = byGroup.get(row.queryGroup) ?? [];
    existing.push(row);
    byGroup.set(row.queryGroup, existing);
    const vKey = row.variationType ?? 'original';
    variationBreakdown[vKey] = (variationBreakdown[vKey] ?? 0) + 1;
  }

  const queries: QueryEvaluationSummary[] = [];
  const allRanked: EvaluatedPair[] = [];
  const limitations: LimitationSummary = {
    visuallySimilarFalsePositives: [],
    lightingAngleDrops: [],
    incompleteDescriptionCases: [],
    lowScoringRelevant: [],
  };

  for (const [queryGroup, rows] of byGroup.entries()) {
    const scored: EvaluatedPair[] = rows.map((row) => {
      const result = computeCombinedMatch({
        lostHash: row.lostPhash,
        foundHash: row.foundPhash,
        lostMeta: row.lostMeta,
        foundMeta: row.foundMeta,
        config,
      });
      return {
        ...row,
        variationType: row.variationType ?? 'original',
        notes: row.notes ?? '',
        hammingDistance: result.hammingDistance ?? 64,
        imageSimilarity: result.imageSimilarity ?? 0,
        metadataScore: result.metadataScore,
        overallScore: result.overallScore,
        similarityLabel: result.similarityLabel,
        matchedFields: result.matchedFields,
        rank: 0,
        limitationFlags: [],
      };
    });

    scored.sort((a, b) => b.overallScore - a.overallScore || a.hammingDistance - b.hammingDistance);
    scored.forEach((item, index) => {
      item.rank = index + 1;
      const flags: LimitationFlag[] = [];

      const isNonRelevantHigh =
        !item.isRelevant &&
        (item.overallScore >= threshold || item.imageSimilarity >= 65 || item.rank <= 3 && rows.length >= 4 && item.overallScore >= 35);
      if (isNonRelevantHigh || (!item.isRelevant && item.variationType === 'similar_distractor' && item.overallScore >= 35)) {
        flags.push('visually_similar_distractor');
        limitations.visuallySimilarFalsePositives.push({
          id: item.id,
          queryGroup,
          label: item.label,
          foundItemName: item.foundItemName,
          rank: item.rank,
          overallScore: item.overallScore,
          imageSimilarity: item.imageSimilarity,
          metadataScore: item.metadataScore,
        });
      }

      const isVisualVariation =
        item.variationType === 'lighting' ||
        item.variationType === 'angle' ||
        item.variationType === 'distance' ||
        item.variationType === 'compression';
      if (item.isRelevant && isVisualVariation && (item.imageSimilarity < 82 || item.hammingDistance > 11)) {
        flags.push('lighting_angle_drop');
        limitations.lightingAngleDrops.push({
          id: item.id,
          queryGroup,
          label: item.label,
          foundItemName: item.foundItemName,
          variationType: item.variationType,
          hammingDistance: item.hammingDistance,
          imageSimilarity: item.imageSimilarity,
          rank: item.rank,
        });
      }

      const foundDescLen = (item.foundMeta.description ?? '').trim().split(/\s+/).filter(Boolean).length;
      const isIncompleteDesc =
        item.isRelevant &&
        (item.variationType === 'incomplete_desc' ||
          foundDescLen <= 3 ||
          !(item.foundMeta.brand ?? '').trim() && item.metadataScore < 55);
      if (isIncompleteDesc) {
        flags.push('incomplete_description');
        limitations.incompleteDescriptionCases.push({
          id: item.id,
          queryGroup,
          label: item.label,
          foundItemName: item.foundItemName,
          metadataScore: item.metadataScore,
          overallScore: item.overallScore,
          rank: item.rank,
        });
      }

      if (item.isRelevant && (item.overallScore < threshold || item.rank > 3)) {
        flags.push('below_threshold_relevant');
        limitations.lowScoringRelevant.push({
          id: item.id,
          queryGroup,
          label: item.label,
          foundItemName: item.foundItemName,
          overallScore: item.overallScore,
          rank: item.rank,
        });
      }

      item.limitationFlags = flags;
    });

    const relevances = scored.map((s) => s.isRelevant);
    const hasEnoughForK3 = scored.length >= 3;
    const hasEnoughForK5 = scored.length >= 5;
    const p3 = hasEnoughForK3 ? computePrecisionAtK(relevances, 3) : null;
    const p5 = hasEnoughForK5 ? computePrecisionAtK(relevances, 5) : null;
    const firstRelIdx = relevances.findIndex(Boolean);

    queries.push({
      queryGroup,
      totalCandidates: scored.length,
      relevantCount: relevances.filter(Boolean).length,
      hasEnoughForK3,
      hasEnoughForK5,
      precisionAt3: p3,
      precisionAt5: p5,
      top3RelevantCount: relevances.slice(0, 3).filter(Boolean).length,
      top5RelevantCount: relevances.slice(0, 5).filter(Boolean).length,
      firstRelevantRank: firstRelIdx >= 0 ? firstRelIdx + 1 : null,
      pairs: scored,
    });
    allRanked.push(...scored);
  }

  const k3Queries = queries.filter((q) => q.precisionAt3 !== null);
  const k5Queries = queries.filter((q) => q.precisionAt5 !== null);
  const meanP3 =
    k3Queries.length > 0
      ? Math.round((k3Queries.reduce((acc, q) => acc + (q.precisionAt3 ?? 0), 0) / k3Queries.length) * 10000) / 10000
      : null;
  const meanP5 =
    k5Queries.length > 0
      ? Math.round((k5Queries.reduce((acc, q) => acc + (q.precisionAt5 ?? 0), 0) / k5Queries.length) * 10000) / 10000
      : null;

  const queriesWithRelevant = queries.filter((q) => q.firstRelevantRank !== null);
  const top3Hits = queriesWithRelevant.filter((q) => (q.firstRelevantRank ?? 999) <= 3).length;
  const top3HitRate =
    queriesWithRelevant.length > 0
      ? Math.round((top3Hits / queriesWithRelevant.length) * 10000) / 10000
      : 0;
  const meanFirstRelevantRank =
    queriesWithRelevant.length > 0
      ? Math.round(
          (queriesWithRelevant.reduce((acc, q) => acc + (q.firstRelevantRank ?? 0), 0) / queriesWithRelevant.length) *
            100
        ) / 100
      : null;

  const relevantPairs = dataset.filter((d) => d.isRelevant).length;

  return {
    totalPairs: dataset.length,
    totalQueries: queries.length,
    relevantPairs,
    nonRelevantPairs: dataset.length - relevantPairs,
    eligibleQueriesForK3: k3Queries.length,
    eligibleQueriesForK5: k5Queries.length,
    meanPrecisionAt3: meanP3,
    meanPrecisionAt5: meanP5,
    top3HitRate,
    meanFirstRelevantRank,
    variationBreakdown,
    limitations,
    queries,
    rankedPairs: allRanked,
  };
}

/**
 * Neutralizes spreadsheet formula prefixes and escapes RFC 4180 CSV fields.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
