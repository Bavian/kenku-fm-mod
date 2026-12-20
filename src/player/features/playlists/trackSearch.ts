/**
 * trackSearch — pure, dependency-free fuzzy search core for playlist tracks.
 *
 * Role in the app:
 *   `Playlist.tsx` builds a track index with `buildTrackIndex` (memoized per
 *   playlist) and runs `searchTracks` / `getHighlightRanges` (memoized per
 *   query) inside `useMemo`. This module has no React/Electron/DOM imports
 *   and no side effects, so it can be imported and exercised in any plain
 *   Node/TypeScript environment.
 *
 * Testing guide (for when a test runner is added — e.g. vitest/jest):
 *   This module is intentionally test-ready:
 *   - Every export is a pure function: same input -> same output, no I/O,
 *     no global state.
 *   - Ranking is deterministic: ties are broken by original track order
 *     (`Array.prototype.sort` is stable per ES2019), so results are
 *     reproducible and assertable.
 *   - Internal helpers (`normalize`, `tokenize`, `damerauLevenshtein`,
 *     `maxDistance`) are exported so tests can target them individually,
 *     not just the public API.
 *   - No Electron needed: import the module from any test runner and call
 *     the functions directly.
 *
 *   Documented test cases (ready to be turned into unit tests):
 *   1. Typo tolerance: `scoreTerm("pate", index of "Sky Plate")` -> 25
 *      (fuzzy, distance 1; no first-word bonus because "plate" is not the
 *      first word). Also "plete" -> "plate" (distance 1) and "palte" ->
 *      "plate" (transposition, distance 1).
 *   2. Prefix: "cant" prefix-matches "Cantina" -> 60.
 *   3. Word order: query "band cantina" matches "Cantina Band" (AND over
 *      query terms; each term matches any single word).
 *   4. Numbers: "01" alone -> `tokenize` drops it -> `searchTracks` returns
 *      no results (query was non-empty but produced no terms);
 *      "cant 01" -> still matches "Cantina Band" (number ignored, not fatal).
 *   5. Diacritics: `normalize("Bänd")` -> "band", so query "bänd" finds
 *      track "Band".
 *   6. Short-word guard: `maxDistance(3)` -> 0, so "cat" never fuzzy-matches
 *      "dog" (`scoreTerm` returns 0).
 *   7. Ranking: exact (100) > prefix (60) > substring (40) > fuzzy
 *      (30 - 5*distance); +10 bonus when the matching word is the track's
 *      first word.
 *   8. Empty query: `searchTracks(index, "")` -> all tracks, original order.
 *   9. Early exit sentinel: `damerauLevenshtein("abc", "xyz", 0)` -> 1
 *      (meaning "distance exceeds maxDist").
 *  10. Highlights: `getHighlightRanges(index, "cant")` on "Cantina Band"
 *      -> Map { trackId -> [0] } (index 0 = "Cantina" in the parallel
 *      originalWords array).
 */

/**
 * Minimal structural shape of a track for search purposes.
 *
 * Deliberately does NOT import `Track` from `playlistsSlice` (which pulls in
 * redux) so this module stays dependency-free. `Track` is structurally
 * compatible, so callers can pass `Track[]` directly.
 */
export type SearchableTrack = {
  id: string;
  title: string;
};

/**
 * Per-track preprocessed search data.
 *
 * `normalizedWords` and `originalWords` are parallel arrays: index i of one
 * corresponds to index i of the other. That lets highlighting map a match
 * back to the original title word without recomputing character offsets
 * (diacritic stripping changes string lengths, so offsets are not stable).
 * Pure-number words ("01") are dropped from BOTH arrays to keep them aligned.
 */
export type TrackIndexEntry = {
  track: SearchableTrack;
  /** Lowercased, diacritic-free words used for matching. */
  normalizedWords: string[];
  /** The same words as they appear in the title (for highlighting/tests). */
  originalWords: string[];
  /** All normalized words joined by spaces; handy for debugging/asserts. */
  searchString: string;
};

/** Matches a maximal run of letters/digits (Unicode-aware). */
const WORD_PATTERN = /[\p{L}\p{N}]+/gu;

/**
 * Whether a word consists only of Unicode decimal digits (e.g. "01", "42").
 *
 * Pure-number words are excluded from the search index (they carry no
 * searchable signal in file-derived titles like "01 - Cantina Band.mp3"),
 * but they still occupy a position in the raw title. UI code that maps
 * highlight indices back onto a title must skip these words the same way
 * `buildTrackIndex` does — use this helper to stay in sync.
 *
 * @example
 * isPureNumber("01")  // -> true
 * isPureNumber("mp3") // -> false (contains a letter)
 */
export function isPureNumber(word: string): boolean {
  return /^\p{Nd}+$/u.test(word);
}

/**
 * Normalize text for matching: lowercase, strip diacritics, punctuation to
 * spaces.
 *
 * Steps: lowercase -> NFD decompose -> remove combining marks -> replace any
 * run of non-letter/non-digit characters with a single space.
 *
 * Note: NFD (canonical decomposition) handles precomposed characters like
 * "ö"; compatibility ligatures like "ﬁ" are not decomposed (known limit).
 *
 * @example
 * normalize("Bänd! - Cantina") // -> "band cantina"
 */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
}

/**
 * Split text into matchable words, dropping pure-number tokens ("01").
 *
 * Safe to call on raw or normalized text: the word pattern treats any
 * non-letter/non-digit run as a separator.
 *
 * Note: tokenize does NOT lowercase — pass `normalize(text)` output for
 * case-insensitive matching (that is what `searchTracks` does internally).
 *
 * @example
 * tokenize("01 - Cantina Band.mp3")             // -> ["Cantina", "Band", "mp3"]
 * tokenize(normalize("01 - Cantina Band.mp3"))  // -> ["cantina", "band", "mp3"]
 * tokenize("band cantina")                      // -> ["band", "cantina"]
 */
export function tokenize(normalized: string): string[] {
  return (normalized.match(WORD_PATTERN) ?? []).filter(
    (word) => !isPureNumber(word),
  );
}

/**
 * Damerau-Levenshtein distance (with transpositions), with early exit.
 *
 * Aborts as soon as the current row minimum exceeds `maxDist` (row minima are
 * non-decreasing, so the final distance cannot come back under the limit).
 *
 * @param maxDist - maximum distance of interest.
 * @returns the distance if it is <= `maxDist`, otherwise `maxDist + 1`
 *          (a sentinel meaning "too far to matter").
 *
 * @example
 * damerauLevenshtein("plate", "pate", 1)   // -> 1 (deletion)
 * damerauLevenshtein("plate", "palte", 1)  // -> 1 (transposition)
 * damerauLevenshtein("abc", "xyz", 0)      // -> 1 (sentinel: exceeds maxDist)
 */
export function damerauLevenshtein(
  a: string,
  b: string,
  maxDist: number,
): number {
  if (a === b) {
    return 0;
  }
  const aLen = a.length;
  const bLen = b.length;
  if (Math.abs(aLen - bLen) > maxDist) {
    return maxDist + 1;
  }

  // Rolling rows: row2 = d[i-2][*], row1 = d[i-1][*], curr = d[i][*].
  let row2: number[] | null = null;
  let row1: number[] = Array.from({ length: bLen + 1 }, (_, j) => j);
  let curr: number[] = new Array(bLen + 1);

  for (let i = 1; i <= aLen; i++) {
    curr[0] = i;
    let rowMin = i;
    for (let j = 1; j <= bLen; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        row1[j] + 1, // deletion
        curr[j - 1] + 1, // insertion
        row1[j - 1] + cost, // substitution
      );
      if (
        row2 !== null &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        // Transposition of two adjacent characters.
        val = Math.min(val, row2[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) {
        rowMin = val;
      }
    }
    if (rowMin > maxDist) {
      return maxDist + 1;
    }
    row2 = row1;
    row1 = curr;
    curr = new Array(bLen + 1);
  }

  const dist = row1[bLen];
  return dist > maxDist ? maxDist + 1 : dist;
}

/**
 * Maximum allowed edit distance for fuzzy matching a word of a given length.
 *
 * Short words are never fuzzy-matched (too many false positives): length
 * <= 3 -> 0 (fuzzy disabled), 4-7 -> 1, >= 8 -> 2.
 *
 * @example
 * maxDistance(3) // -> 0
 * maxDistance(5) // -> 1
 * maxDistance(9) // -> 2
 */
export function maxDistance(wordLen: number): number {
  if (wordLen >= 8) {
    return 2;
  }
  if (wordLen >= 4) {
    return 1;
  }
  return 0;
}

/**
 * Build the search index for a list of tracks.
 *
 * Pure: same input array (by value) -> same output. The index is meant to be
 * memoized per playlist; `searchTracks` then runs per keystroke against it.
 *
 * @example
 * buildTrackIndex([{ id: "t1", title: "01 - Cantina Band.mp3" }])
 * // -> [{ track: {...}, normalizedWords: ["cantina", "band", "mp3"],
 * //       originalWords: ["Cantina", "Band", "mp3"],
 * //       searchString: "cantina band mp3" }]
 */
export function buildTrackIndex(items: SearchableTrack[]): TrackIndexEntry[] {
  return items.map((track) => {
    const originalWords = track.title.match(WORD_PATTERN) ?? [];
    const normalizedWords: string[] = [];
    const keptOriginal: string[] = [];
    for (const word of originalWords) {
      const normalized = normalize(word);
      if (!isPureNumber(normalized)) {
        normalizedWords.push(normalized);
        keptOriginal.push(word);
      }
    }
    return {
      track,
      normalizedWords,
      originalWords: keptOriginal,
      searchString: normalizedWords.join(" "),
    };
  });
}

/**
 * Score a single query term against a single normalized word (no bonus).
 *
 * Staged, best match wins:
 *   exact word      -> 100
 *   prefix          -> 60
 *   substring       -> 40
 *   fuzzy (DL dist) -> 30 - 5 * distance (only if within `maxDistance`)
 *   no match        -> 0
 *
 * @internal-ish but exported for future unit tests.
 *
 * @example
 * scoreWord("plate", "plate")   // -> 100
 * scoreWord("cant", "cantina")  // -> 60
 * scoreWord("ant", "cantina")   // -> 40
 * scoreWord("pate", "plate")    // -> 25 (distance 1)
 * scoreWord("cat", "dog")       // -> 0   (short word: no fuzzy)
 */
export function scoreWord(term: string, word: string): number {
  if (word === term) {
    return 100;
  }
  if (word.startsWith(term)) {
    return 60;
  }
  if (word.includes(term)) {
    return 40;
  }
  const limit = maxDistance(word.length);
  if (limit > 0) {
    const dist = damerauLevenshtein(term, word, limit);
    if (dist <= limit) {
      return 30 - 5 * dist;
    }
  }
  return 0;
}

/**
 * Score a query term against an indexed track.
 *
 * The term matches if it matches ANY single word of the track; the best
 * word wins. A +10 bonus applies when the matching word is the track's first
 * word. Early exit on an exact match (best possible score).
 *
 * @example
 * // Track "Plate Sky": "plate" is the first word.
 * scoreTerm("plate", entry) // -> 110 (100 exact + 10 first-word bonus)
 * // Track "Sky Plate":
 * scoreTerm("plate", entry) // -> 100 (exact, not first word)
 * scoreTerm("pate", entry)  // -> 25  (fuzzy distance 1, not first word)
 */
export function scoreTerm(term: string, indexed: TrackIndexEntry): number {
  const words = indexed.normalizedWords;
  // Fast path: exact match anywhere is the best possible base score.
  for (let i = 0; i < words.length; i++) {
    if (words[i] === term) {
      return i === 0 ? 110 : 100;
    }
  }
  let best = 0;
  for (let i = 0; i < words.length; i++) {
    const score = scoreWord(term, words[i]);
    if (score === 0) {
      continue;
    }
    const withBonus = i === 0 ? score + 10 : score;
    if (withBonus > best) {
      best = withBonus;
    }
  }
  return best;
}

/**
 * Find all word indices in an indexed track that match a query term.
 *
 * A word "matches" if `scoreWord` returns > 0 (exact/prefix/substring/fuzzy).
 * All matching words are returned (union across stages), which is what the
 * highlighter uses to show why a track matched.
 *
 * @example
 * matchTerm("cant", { normalizedWords: ["cantina", "band"], ... })
 * // -> [0]
 */
export function matchTerm(
  term: string,
  indexed: TrackIndexEntry,
): number[] {
  const indices: number[] = [];
  const words = indexed.normalizedWords;
  for (let i = 0; i < words.length; i++) {
    if (scoreWord(term, words[i]) > 0) {
      indices.push(i);
    }
  }
  return indices;
}

/**
 * Search a track index: filter + rank.
 *
 * Semantics:
 *   - Query is normalized and tokenized; pure-number tokens are dropped.
 *   - AND over query terms: a track matches only if EVERY term matches at
 *     least one word (each term independently, any word order).
 *   - Score is the sum of per-term scores (`scoreTerm`); higher is better.
 *   - Deterministic: ties keep original track order (stable sort).
 *   - Empty/whitespace-only query -> all tracks in original order.
 *   - Non-empty query that produces no terms (e.g. "01", "---") -> no
 *     results (the user typed something; showing everything would ignore it).
 *
 * @example
 * const index = buildTrackIndex([
 *   { id: "t1", title: "Cantina Band" },
 *   { id: "t2", title: "Plate Sky" },
 * ]);
 * searchTracks(index, "cant").map((t) => t.id)   // -> ["t1"]
 * searchTracks(index, "band cantina").map((t) => t.id) // -> ["t1"]
 * searchTracks(index, "").length                 // -> 2 (original order)
 */
export function searchTracks(
  index: TrackIndexEntry[],
  query: string,
): SearchableTrack[] {
  if (query.trim() === "") {
    return index.map((entry) => entry.track);
  }
  const terms = tokenize(normalize(query));
  if (terms.length === 0) {
    return [];
  }

  const results: { track: SearchableTrack; score: number }[] = [];
  for (const entry of index) {
    let total = 0;
    let matchesAll = true;
    for (const term of terms) {
      const score = scoreTerm(term, entry);
      if (score === 0) {
        matchesAll = false;
        break;
      }
      total += score;
    }
    if (matchesAll) {
      results.push({ track: entry.track, score: total });
    }
  }

  // Stable sort: equal scores keep original track order.
  results.sort((a, b) => b.score - a.score);
  return results.map((result) => result.track);
}

/**
 * Compute highlight ranges for a query: which original words matched.
 *
 * Returns a map from track id to the indices (into the parallel
 * `normalizedWords`/`originalWords` arrays) of every word that matched any
 * query term. Only tracks matching ALL terms (same AND semantics as
 * `searchTracks`) get an entry; tracks with no matches are absent from the
 * map. Indices are sorted ascending and deduplicated.
 *
 * @example
 * const index = buildTrackIndex([{ id: "t1", title: "Cantina Band" }]);
 * getHighlightRanges(index, "cant")
 * // -> Map { "t1" -> [0] }   (0 = "Cantina")
 * getHighlightRanges(index, "band cantina")
 * // -> Map { "t1" -> [0, 1] }
 */
export function getHighlightRanges(
  index: TrackIndexEntry[],
  query: string,
): Map<string, number[]> {
  const ranges = new Map<string, number[]>();
  if (query.trim() === "") {
    return ranges;
  }
  const terms = tokenize(normalize(query));
  if (terms.length === 0) {
    return ranges;
  }

  for (const entry of index) {
    let matchesAll = true;
    const matched = new Set<number>();
    for (const term of terms) {
      const indices = matchTerm(term, entry);
      if (indices.length === 0) {
        matchesAll = false;
        break;
      }
      for (const i of indices) {
        matched.add(i);
      }
    }
    if (matchesAll) {
      ranges.set(
        entry.track.id,
        [...matched].sort((a, b) => a - b),
      );
    }
  }
  return ranges;
}

/**
 * A piece of a track title, tagged with its word index (if any).
 *
 * Produced by `splitTitleSegments`; UI code renders each segment as-is and
 * highlights the ones whose `wordIndex` appears in a `getHighlightRanges`
 * result.
 */
export type TitleSegment = {
  /** The raw text of this segment (separator or word), verbatim. */
  text: string;
  /**
   * Index into the `originalWords` array of the track's index entry, or
   * `null` for separators and pure-number words (which are skipped by
   * `buildTrackIndex` and therefore never highlighted).
   */
  wordIndex: number | null;
};

/**
 * Split a raw track title into segments tagged with their word indices.
 *
 * Uses the same word pattern and pure-number filtering as `buildTrackIndex`,
 * so `wordIndex` values line up 1:1 with the indices returned by
 * `getHighlightRanges`. Concatenating all `text` values reproduces the
 * original title exactly.
 *
 * @example
 * splitTitleSegments("01 - Cantina Band.mp3")
 * // -> [
 * //      { text: "",      wordIndex: null },
 * //      { text: "01",    wordIndex: null },  // pure number: skipped
 * //      { text: " - ",   wordIndex: null },
 * //      { text: "Cantina", wordIndex: 0 },
 * //      { text: " ",     wordIndex: null },
 * //      { text: "Band",  wordIndex: 1 },
 * //      { text: ".",     wordIndex: null },
 * //      { text: "mp3",   wordIndex: 2 },
 * //    ]
 */
export function splitTitleSegments(title: string): TitleSegment[] {
  // Splitting with a capture group keeps the word runs as their own
  // segments: even indices are separators, odd indices are words.
  const parts = title.split(/([\p{L}\p{N}]+)/gu);
  const segments: TitleSegment[] = [];
  let wordIndex = 0;
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      if (isPureNumber(part)) {
        segments.push({ text: part, wordIndex: null });
      } else {
        segments.push({ text: part, wordIndex });
        wordIndex += 1;
      }
    } else {
      segments.push({ text: part, wordIndex: null });
    }
  });
  return segments;
}
