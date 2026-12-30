import { COMMON_DICT_ENCODED, FULL_DICT_ENCODED } from "./dictionary-data";
import type { ExplorerWord, Side } from "./protocol";

export interface FragmentStats {
  count: number;
  sampleWords: string[];
}

export interface MoveOptionAnalysis {
  side: Side;
  letter: string;
  nextFragment: string;
  completesWord: boolean;
  totalContinuations: number;
  commonContinuations: number;
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz";

function frontDecode(encoded: string): string[] {
  const words: string[] = [];
  let prev = "";
  let i = 0;
  const len = encoded.length;
  while (i < len) {
    const shared = encoded.charCodeAt(i) - 33;
    i++;
    const start = i;
    while (i < len && encoded.charCodeAt(i) >= 97) {
      i++;
    }
    const word = prev.slice(0, shared) + encoded.slice(start, i);
    words.push(word);
    prev = word;
  }
  return words;
}

export class DictionaryEngine {
  readonly wordSet: Set<string>;
  readonly commonSet: Set<string>;
  readonly words: string[];
  readonly commonWords: string[];
  private readonly joinedFull: string;
  private readonly joinedCommon: string;
  private readonly singleLetterCounts = new Map<string, number>();
  private readonly statsCache = new Map<string, FragmentStats>();

  constructor(fullWords: string[], commonWords: string[]) {
    this.words = fullWords;
    this.commonWords = commonWords;
    this.wordSet = new Set(fullWords);
    this.commonSet = new Set(commonWords);
    this.joinedFull = "\n" + fullWords.join("\n") + "\n";
    this.joinedCommon = "\n" + commonWords.join("\n") + "\n";
  }

  hasWord(rawWord: string, minLength = 4): boolean {
    const w = rawWord.toLowerCase().trim();
    return w.length >= minLength && this.wordSet.has(w);
  }

  isCommonWord(rawWord: string): boolean {
    return this.commonSet.has(rawWord.toLowerCase().trim());
  }

  /**
   * Validates a word submitted during CHALLENGE theater.
   */
  validateChallengeWord(
    rawWord: string,
    fragment: string,
    minLength = 4
  ): { valid: true; normalized: string } | { valid: false; reason: "too_short" | "missing_fragment" | "not_in_dictionary" } {
    const normalized = rawWord.toLowerCase().replace(/[^a-z]/g, "");
    const frag = fragment.toLowerCase();
    if (normalized.length < minLength) {
      return { valid: false, reason: "too_short" };
    }
    if (!normalized.includes(frag)) {
      return { valid: false, reason: "missing_fragment" };
    }
    if (!this.wordSet.has(normalized)) {
      return { valid: false, reason: "not_in_dictionary" };
    }
    return { valid: true, normalized };
  }

  /**
   * Counts all valid words (len >= minLength) containing `fragment` as a contiguous substring,
   * plus returns a small sample prioritizing common recognizable English words.
   */
  getFragmentStats(rawFragment: string, minLength = 4, sampleLimit = 5): FragmentStats {
    const frag = rawFragment.toLowerCase().replace(/[^a-z]/g, "");
    if (!frag) {
      return { count: this.words.length, sampleWords: this.commonWords.slice(0, sampleLimit) };
    }

    const cacheKey = `${frag}:${minLength}:${sampleLimit}`;
    const cached = this.statsCache.get(cacheKey);
    if (cached) return cached;

    let count = 0;
    const sampleWords: string[] = [];
    const seenSample = new Set<string>();

    // First pull common samples for recognizable hints
    const joinedCommon = this.joinedCommon;
    let cPos = 0;
    while (sampleWords.length < sampleLimit && (cPos = joinedCommon.indexOf(frag, cPos)) !== -1) {
      const lineEnd = joinedCommon.indexOf("\n", cPos);
      const lineStart = joinedCommon.lastIndexOf("\n", cPos) + 1;
      const wordLen = lineEnd - lineStart;
      if (wordLen >= minLength) {
        const w = joinedCommon.slice(lineStart, lineEnd);
        if (!seenSample.has(w)) {
          seenSample.add(w);
          sampleWords.push(w);
        }
      }
      cPos = lineEnd + 1;
    }

    // Fast path for 1-letter fragments with memoized counts
    if (frag.length === 1) {
      const letterKey = `${frag}:${minLength}`;
      const memoCount = this.singleLetterCounts.get(letterKey);
      if (memoCount !== undefined) {
        count = memoCount;
      } else {
        count = this.countInJoined(this.joinedFull, frag, minLength, sampleWords, seenSample, sampleLimit);
        this.singleLetterCounts.set(letterKey, count);
      }
    } else {
      count = this.countInJoined(this.joinedFull, frag, minLength, sampleWords, seenSample, sampleLimit);
    }

    const result: FragmentStats = { count, sampleWords };
    if (this.statsCache.size > 600) {
      const firstKey = this.statsCache.keys().next().value;
      if (firstKey) this.statsCache.delete(firstKey);
    }
    this.statsCache.set(cacheKey, result);
    return result;
  }

  private countInJoined(
    joined: string,
    frag: string,
    minLength: number,
    sampleWords: string[],
    seenSample: Set<string>,
    sampleLimit: number
  ): number {
    let count = 0;
    let pos = 0;
    while ((pos = joined.indexOf(frag, pos)) !== -1) {
      const lineEnd = joined.indexOf("\n", pos);
      const lineStart = joined.lastIndexOf("\n", pos) + 1;
      const wordLen = lineEnd - lineStart;
      if (wordLen >= minLength) {
        count++;
        if (sampleWords.length < sampleLimit) {
          const w = joined.slice(lineStart, lineEnd);
          if (!seenSample.has(w)) {
            seenSample.add(w);
            sampleWords.push(w);
          }
        }
      }
      pos = lineEnd + 1;
    }
    return count;
  }

  /**
   * Returns curated words containing `fragment` for the Post-Round Word Explorer,
   * prioritizing everyday common words of readable length (5-10 chars) before rarer words.
   */
  getExplorerWords(rawFragment: string, minLength = 4, limit = 16): { words: ExplorerWord[]; totalCount: number } {
    const frag = rawFragment.toLowerCase().replace(/[^a-z]/g, "");
    if (!frag) return { words: [], totalCount: 0 };

    const commonMatches: string[] = [];
    const joinedCommon = this.joinedCommon;
    let pos = 0;
    while ((pos = joinedCommon.indexOf(frag, pos)) !== -1) {
      const lineEnd = joinedCommon.indexOf("\n", pos);
      const lineStart = joinedCommon.lastIndexOf("\n", pos) + 1;
      const wordLen = lineEnd - lineStart;
      if (wordLen >= minLength) {
        commonMatches.push(joinedCommon.slice(lineStart, lineEnd));
      }
      pos = lineEnd + 1;
    }

    // Sort common words so crisp 5-9 letter words appear first
    commonMatches.sort((a, b) => {
      const scoreA = Math.abs(a.length - 7);
      const scoreB = Math.abs(b.length - 7);
      return scoreA - scoreB || a.length - b.length;
    });

    const selected: ExplorerWord[] = [];
    const seen = new Set<string>();
    for (const w of commonMatches) {
      if (selected.length >= limit) break;
      if (!seen.has(w)) {
        seen.add(w);
        selected.push({ word: w, isCommon: true });
      }
    }

    let totalCount = 0;
    const joinedFull = this.joinedFull;
    pos = 0;
    while ((pos = joinedFull.indexOf(frag, pos)) !== -1) {
      const lineEnd = joinedFull.indexOf("\n", pos);
      const lineStart = joinedFull.lastIndexOf("\n", pos) + 1;
      const wordLen = lineEnd - lineStart;
      if (wordLen >= minLength) {
        totalCount++;
        if (selected.length < limit) {
          const w = joinedFull.slice(lineStart, lineEnd);
          if (!seen.has(w)) {
            seen.add(w);
            selected.push({ word: w, isCommon: false });
          }
        }
      }
      pos = lineEnd + 1;
    }

    return { words: selected, totalCount };
  }

  /**
   * Finds a real word containing `fragment` for a bot defending a challenge.
   * Prefers common, natural-looking words.
   */
  findDefenseWord(rawFragment: string, minLength = 4): string | null {
    const frag = rawFragment.toLowerCase().replace(/[^a-z]/g, "");
    if (!frag) return null;

    const commonCandidates: string[] = [];
    let pos = 0;
    while ((pos = this.joinedCommon.indexOf(frag, pos)) !== -1 && commonCandidates.length < 40) {
      const lineEnd = this.joinedCommon.indexOf("\n", pos);
      const lineStart = this.joinedCommon.lastIndexOf("\n", pos) + 1;
      if (lineEnd - lineStart >= minLength) {
        commonCandidates.push(this.joinedCommon.slice(lineStart, lineEnd));
      }
      pos = lineEnd + 1;
    }
    if (commonCandidates.length > 0) {
      return commonCandidates[Math.floor(Math.random() * commonCandidates.length)];
    }

    const rareCandidates: string[] = [];
    pos = 0;
    while ((pos = this.joinedFull.indexOf(frag, pos)) !== -1 && rareCandidates.length < 25) {
      const lineEnd = this.joinedFull.indexOf("\n", pos);
      const lineStart = this.joinedFull.lastIndexOf("\n", pos) + 1;
      if (lineEnd - lineStart >= minLength) {
        rareCandidates.push(this.joinedFull.slice(lineStart, lineEnd));
      }
      pos = lineEnd + 1;
    }
    if (rareCandidates.length > 0) {
      return rareCandidates[Math.floor(Math.random() * rareCandidates.length)];
    }

    return null;
  }

  /**
   * Single-pass evaluation of ALL 52 possible (side, a..z) extensions from `fragment`.
   * Runs in <1ms even on Cloudflare Workers!
   */
  analyzeNextMoves(rawFragment: string, minLength = 4): MoveOptionAnalysis[] {
    const frag = rawFragment.toLowerCase().replace(/[^a-z]/g, "");
    const leftTotal = new Int32Array(26);
    const rightTotal = new Int32Array(26);
    const leftCommon = new Int32Array(26);
    const rightCommon = new Int32Array(26);

    if (frag.length === 0) {
      // Starting letter: any a..z is safe; give realistic weights
      const results: MoveOptionAnalysis[] = [];
      for (let i = 0; i < 26; i++) {
        const ch = ALPHABET[i];
        results.push({
          side: "right",
          letter: ch,
          nextFragment: ch,
          completesWord: false,
          totalContinuations: 1000,
          commonContinuations: 200,
        });
      }
      return results;
    }

    const scan = (joined: string, targetLeft: Int32Array, targetRight: Int32Array) => {
      let pos = 0;
      const fragLen = frag.length;
      while ((pos = joined.indexOf(frag, pos)) !== -1) {
        const lineEnd = joined.indexOf("\n", pos);
        const lineStart = joined.lastIndexOf("\n", pos) + 1;
        const wordLen = lineEnd - lineStart;
        if (wordLen >= minLength) {
          // Track which left/right neighbors appear in this word (dedup per word via bitmask)
          let leftMask = 0;
          let rightMask = 0;
          let occ = pos;
          while (occ !== -1 && occ < lineEnd) {
            if (occ > lineStart) {
              const lc = joined.charCodeAt(occ - 1) - 97;
              if (lc >= 0 && lc < 26) leftMask |= 1 << lc;
            }
            if (occ + fragLen < lineEnd) {
              const rc = joined.charCodeAt(occ + fragLen) - 97;
              if (rc >= 0 && rc < 26) rightMask |= 1 << rc;
            }
            occ = joined.indexOf(frag, occ + 1);
          }
          for (let b = 0; b < 26; b++) {
            if (leftMask & (1 << b)) targetLeft[b]++;
            if (rightMask & (1 << b)) targetRight[b]++;
          }
        }
        pos = lineEnd + 1;
      }
    };

    scan(this.joinedFull, leftTotal, rightTotal);
    scan(this.joinedCommon, leftCommon, rightCommon);

    const results: MoveOptionAnalysis[] = [];
    for (let i = 0; i < 26; i++) {
      const ch = ALPHABET[i];
      const nextLeft = ch + frag;
      const nextRight = frag + ch;

      results.push({
        side: "left",
        letter: ch,
        nextFragment: nextLeft,
        completesWord: this.hasWord(nextLeft, minLength),
        totalContinuations: leftTotal[i],
        commonContinuations: leftCommon[i],
      });

      results.push({
        side: "right",
        letter: ch,
        nextFragment: nextRight,
        completesWord: this.hasWord(nextRight, minLength),
        totalContinuations: rightTotal[i],
        commonContinuations: rightCommon[i],
      });
    }

    return results;
  }
}

let cachedDictionary: DictionaryEngine | null = null;

export function getDictionary(): DictionaryEngine {
  if (!cachedDictionary) {
    const fullWords = frontDecode(FULL_DICT_ENCODED);
    const commonWords = frontDecode(COMMON_DICT_ENCODED);
    cachedDictionary = new DictionaryEngine(fullWords, commonWords);
  }
  return cachedDictionary;
}
