export const MAX_BATCH_URLS = 30;
export const MAX_BATCH_FILE_BYTES = 2 * 1024 * 1024;

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;

export function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    return u.toString().replace(/\/+$/, "").toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function countChar(str: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) n++;
  }
  return n;
}

function trimUrlTrailingPunctuation(raw: string): string {
  let s = raw.replace(/&amp;/g, "&");
  while (s.length > 0) {
    const last = s[s.length - 1];
    if (".,;:!?'\"`".includes(last)) {
      s = s.slice(0, -1);
      continue;
    }
    const unmatchedCloser =
      (last === ")" && countChar(s, ")") > countChar(s, "(")) ||
      (last === "]" && countChar(s, "]") > countChar(s, "[")) ||
      (last === "}" && countChar(s, "}") > countChar(s, "{"));
    if (unmatchedCloser) {
      s = s.slice(0, -1);
      continue;
    }
    break;
  }
  return s;
}

export interface ExtractedBatchUrls {
  uniqueUrls: string[];
  duplicateCount: number;
}

export function extractBatchUrls(rawInput: string): ExtractedBatchUrls {
  const seen = new Set<string>();
  const uniqueUrls: string[] = [];
  let duplicateCount = 0;

  const matches = rawInput.match(URL_PATTERN) ?? [];
  for (const raw of matches) {
    const cleaned = trimUrlTrailingPunctuation(raw);
    if (!isSafeHttpUrl(cleaned)) continue;
    const canon = canonicalizeUrl(cleaned);
    if (seen.has(canon)) {
      duplicateCount++;
    } else {
      seen.add(canon);
      uniqueUrls.push(cleaned);
    }
  }

  return { uniqueUrls, duplicateCount };
}

export interface BatchInputSummary {
  totalExtracted: number;
  duplicateCount: number;
  alreadySavedCount: number;
  eligibleCount: number;
  willInspectCount: number;
  truncatedCount: number;
}

export function summarizeBatchInput(
  rawInput: string,
  savedUrls: Set<string>,
  skipAlreadySaved: boolean
): BatchInputSummary {
  const { uniqueUrls, duplicateCount } = extractBatchUrls(rawInput);
  const totalExtracted = uniqueUrls.length;

  let alreadySavedCount = 0;
  let eligibleCount = 0;

  for (const url of uniqueUrls) {
    const canon = canonicalizeUrl(url);
    const isSaved = savedUrls.has(url) || savedUrls.has(canon);
    if (isSaved) alreadySavedCount++;
    if (skipAlreadySaved && isSaved) continue;
    eligibleCount++;
  }

  const willInspectCount = Math.min(eligibleCount, MAX_BATCH_URLS);
  const truncatedCount = Math.max(0, eligibleCount - MAX_BATCH_URLS);

  return {
    totalExtracted,
    duplicateCount,
    alreadySavedCount,
    eligibleCount,
    willInspectCount,
    truncatedCount,
  };
}
