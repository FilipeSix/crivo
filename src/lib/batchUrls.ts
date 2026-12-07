export const MAX_BATCH_URLS = 30;
export const MAX_BATCH_FILE_BYTES = 2 * 1024 * 1024;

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

const HREF_PATTERN = /href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const MARKDOWN_LINK_PATTERN =
  /\[[^\]]*\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/gi;
const BARE_URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;

function blankSpan(chars: string[], start: number, end: number) {
  for (let i = start; i < end; i++) {
    chars[i] = " ";
  }
}

function splitBareCsvUrls(
  token: string,
  baseOffset: number
): Array<[number, string]> {
  const parts: Array<[number, string]> = [];
  const lower = token.toLowerCase();
  let segStart = 0;

  for (let i = 0; i < lower.length; i++) {
    if (
      lower[i] === "," &&
      (lower.startsWith("http://", i + 1) ||
        lower.startsWith("https://", i + 1))
    ) {
      parts.push([baseOffset + segStart, token.slice(segStart, i)]);
      segStart = i + 1;
    }
  }
  parts.push([baseOffset + segStart, token.slice(segStart)]);

  return parts.map(([offset, seg]) => {
    const sliced = seg.includes("?") ? seg : seg.split(",")[0];
    return [offset, sliced];
  });
}

export function extractBatchUrls(rawInput: string): ExtractedBatchUrls {
  // Split by UTF-16 code units so RegExp matchAll indices stay exact even with emojis
  const chars = rawInput.split("");
  const found: Array<[number, string]> = [];

  // 1. HTML href="..." / href='...' — keep only http(s) targets and mask ALL href spans
  //    so javascript:/chrome:/place: bookmarklets never leak inner http(s) substrings.
  const pass1 = chars.join("");
  HREF_PATTERN.lastIndex = 0;
  for (const m of pass1.matchAll(HREF_PATTERN)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const val = (m[1] ?? m[2] ?? "").trim();
    const lowerVal = val.toLowerCase();
    if (lowerVal.startsWith("http://") || lowerVal.startsWith("https://")) {
      found.push([start, val]);
    }
    blankSpan(chars, start, end);
  }

  // 2. Markdown [label](url) — extract target URL (supporting balanced parens) and mask entire span
  const pass2 = chars.join("");
  MARKDOWN_LINK_PATTERN.lastIndex = 0;
  for (const m of pass2.matchAll(MARKDOWN_LINK_PATTERN)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (m[1]) {
      found.push([start, m[1]]);
    }
    blankSpan(chars, start, end);
  }

  // 3. Remaining bare URLs (handling CSV comma delimiters while preserving query-string commas)
  const pass3 = chars.join("");
  BARE_URL_PATTERN.lastIndex = 0;
  for (const m of pass3.matchAll(BARE_URL_PATTERN)) {
    const start = m.index ?? 0;
    found.push(...splitBareCsvUrls(m[0], start));
  }

  found.sort((a, b) => a[0] - b[0]);

  const seen = new Set<string>();
  const uniqueUrls: string[] = [];
  let duplicateCount = 0;

  for (const [, raw] of found) {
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
