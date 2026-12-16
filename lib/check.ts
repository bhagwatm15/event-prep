import type { Source } from "./types";

const TAG_GROUP = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;
const SINGLE_TAG = /\[S\d+\]/;
const CHECKED_SECTIONS = [/who'?s speaking/i, /companies to know/i];

// Sentences the prompt tells the model to write without a source.
const NO_SOURCE_NEEDED = /couldn.?t find|no reliable information|no speakers were listed/i;

/** A bare name or label ("Acme Corp", "**Hugging Face**", "Acme:") is not a claim. */
function isNameLabel(body: string): boolean {
  const t = body.replace(/[*_`]/g, "").trim();
  if (/:$/.test(t)) return true;
  if (/[.!?]$/.test(t)) return false;
  const words = t.split(/\s+/);
  return (
    words.length <= 8 &&
    words.every((w) => /^[A-Z0-9&(]/.test(w) || /^(of|and|the|for|de|la|von|van)$/i.test(w))
  );
}

const TITLE_WORDS =
  /^(co-?founder|founder|ceo|cto|cfo|coo|cio|cmo|vp|svp|evp|head|director|chief|president|manager|lead|engineer|architect|advocate|partner|principal|senior|staff|professor)\b/i;

/** An introduction line: "Ann Lee, Head of Engineering at Acme." (name, then role/company). */
function isIdentityLine(body: string): boolean {
  const t = body.replace(/[*_`]/g, "").trim();
  if (t.split(/\s+/).length > 16) return false;
  const m = t.match(/^((?:[A-Z][\w.'’-]*\s+){1,3}[A-Z][\w.'’-]*)\s*(?:,|—|–|:|\s-\s)\s*(.+)$/);
  if (!m) return false;
  const rest = m[2];
  return /^[A-Z]/.test(rest) || TITLE_WORDS.test(rest);
}

export const UNSOURCED_MARK = " ⚠️ *(no source)*";

export type CheckResult = {
  markdown: string;
  flagged: string[];
  removedTags: string[];
};

/** Split a line into sentences, keeping [S#] tags that follow the punctuation. */
function sentences(line: string): string[] {
  return line.match(/[^.!?]+(?:[.!?]+[\"'\u201d\u2019)*_]*(?:\s*\[S\d+\])*|$)/g) ?? [line];
}

function linkTarget(url: string) {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
}

export function checkBrief(input: string, sources: Source[]): CheckResult {
  const valid = new Map(sources.map((s) => [s.id, s]));
  const removed: string[] = [];

  // The model sometimes echoes the instruction after the "no speakers" sentence.
  const brief = input.replace(
    /(No speakers were listed on the event page)\.?[,;]?\s*(?:and\s+)?focus(?:ing)?\s+on\s+the\s+host,?[^.\n]*\.?/gi,
    "$1.",
  );

  // 1. Remove tags that don't match a real source (keep the valid ones in a group).
  let text = brief.replace(TAG_GROUP, (_m, group: string) => {
    const ids = group.split(/\s*[,;]\s*/);
    const good = ids.filter((id) => valid.has(id));
    ids.filter((id) => !valid.has(id)).forEach((id) => removed.push(`[${id}]`));
    return good.map((id) => `[${id}]`).join("");
  });

  // 2. Flag untagged sentences in the two checked sections.
  const flagged: string[] = [];
  let inChecked = false;
  const lines = text.split("\n").map((line) => {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      inChecked = CHECKED_SECTIONS.some((re) => re.test(heading[1]));
      return line;
    }
    if (!inChecked || !line.trim()) return line;

    let out = "";
    for (const raw of sentences(line)) {
      const s = raw.trimEnd();
      const body = s.replace(/^[\s>*\-•\d.)]+/, "").replace(TAG_GROUP, "");
      // skip bare bullets / labels with no real words
      if (!/[A-Za-z]{3,}.*\s.*[A-Za-z]{2,}/.test(body) || SINGLE_TAG.test(s) || NO_SOURCE_NEEDED.test(body) || isNameLabel(body) || isIdentityLine(body)) {
        out += raw;
        continue;
      }
      flagged.push(body.trim());
      out += s + UNSOURCED_MARK + (raw.endsWith(" ") ? " " : "");
    }
    return out;
  });
  text = lines.join("\n");

  // 3. Turn tags into links.
  text = text.replace(/\[(S\d+)\]/g, (m, id: string) => {
    const s = valid.get(id);
    if (!s) return m;
    // Pasted text has no URL: link to its entry in the page's source list.
    return `[${id}](${s.url ? linkTarget(s.url) : `#source-${id}`})`;
  });

  return { markdown: text, flagged, removedTags: removed };
}
