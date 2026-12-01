/**
 * Query tokenizing. Free text never reaches SQL; it becomes a quoted FTS match and,
 * for short tokens, escaped LIKE patterns bound as parameters.
 */
import { RESREF_PATTERN, normalizeResref } from './normalize';

export type AnalyzedQuery = {
  normalized: string;
  tokens: string[];
  /** `"drag"* AND "red"*` — empty when only short tokens remain. */
  ftsMatch: string;
  /** Tokens under 3 characters cannot use the trigram/prefix path. */
  shortTokens: string[];
  /** A single resref-looking token, uppercased, for the exact pin. */
  exactResref: string | null;
  /**
   * A token that is unambiguously a resref (it carries a digit, hyphen or underscore),
   * which can take an indexed prefix match instead of an FTS phrase. Four out of five
   * queries never reach this path; `B1-10` is the case that needed it.
   */
  resrefLike: string | null;
};

const FILE_EXTENSION = /\.(cre|itm|spl|bam|tis|2da)$/i;

export function normalizeQuery(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/["']/g, ' ')
    .replace(FILE_EXTENSION, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function analyzeQuery(text: string): AnalyzedQuery {
  const normalized = normalizeQuery(text);
  if (!normalized) {
    return {
      normalized,
      tokens: [],
      ftsMatch: '',
      shortTokens: [],
      exactResref: null,
      resrefLike: null,
    };
  }
  const tokens = normalized.split(' ').filter(Boolean);
  const long = tokens.filter((token) => token.length >= 3);
  const shortTokens = tokens.filter((token) => token.length < 3);
  const ftsMatch = long.map((token) => `"${token}"*`).join(' AND ');
  const single = tokens.length === 1 ? normalizeResref(tokens[0]) : '';
  const exactResref = single && RESREF_PATTERN.test(single) ? single : null;
  const resrefLike = exactResref && /[0-9_-]/.test(exactResref) ? exactResref : null;
  return { normalized, tokens, ftsMatch, shortTokens, exactResref, resrefLike };
}

/** The trigram retry binds the longest token; the tokenizer matches inside a term. */
export function longestToken(tokens: string[]): string | null {
  let best: string | null = null;
  for (const token of tokens) {
    if (!best || token.length > best.length) best = token;
  }
  return best;
}

function escapeLike(token: string): string {
  return token.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function likePattern(token: string): string {
  return `%${escapeLike(token)}%`;
}

/** `B1-10` → `B1-10%` for the indexed resref prefix match. */
export function prefixPattern(token: string): string {
  return `${escapeLike(token)}%`;
}
