import Anthropic from "@anthropic-ai/sdk";
import { tavily } from "@tavily/core";
import { NextResponse } from "next/server";
import { checkBrief } from "@/lib/check";
import { PROMPT_1, PROMPT_2 } from "@/lib/prompts";
import type { BriefResponse, EventInfo, Source } from "@/lib/types";

export const runtime = "nodejs";
// Several searches + two model calls. 300s is the Vercel Hobby ceiling with
// fluid compute; raise it on Pro if you want more headroom.
export const maxDuration = 300;

const MODEL = "claude-sonnet-5-5";
const MIN_EVENT_CHARS = 400;
const MAX_EVENT_CHARS = 30_000;
const MAX_SOURCE_CHARS = 1_500;
const RESULTS_PER_SEARCH = 3;
const MAX_SPEAKER_SEARCHES = 10;
const MAX_COMPANY_SEARCHES = 10;
const NO_CONTENT_MESSAGE =
  "Couldn't find speakers or companies on this event page. Try pasting the event text or adding names below.";

function fail(status: number, error: string, code?: string) {
  return NextResponse.json({ error, code }, { status });
}

function textOf(msg: Anthropic.Message): string {
  return msg.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
}

function parseJson(raw: string): unknown {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object found");
  return JSON.parse(raw.slice(start, end + 1));
}

function normalizeEvent(o: any): EventInfo {
  const strs = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string" && !!x.trim())
      : [];
  const speakers = Array.isArray(o?.speakers)
    ? o.speakers
        .filter((s: any) => s && typeof s.name === "string" && s.name.trim())
        .map((s: any) => ({
          name: s.name.trim(),
          company: typeof s.company === "string" ? s.company.trim() : null,
          role: typeof s.role === "string" ? s.role.trim() : null,
        }))
    : [];
  return {
    title: String(o?.event_title ?? o?.title ?? ""),
    date: typeof o?.date === "string" ? o.date : null,
    topic: String(o?.topic ?? ""),
    speakers_listed: Boolean(o?.speakers_listed),
    speakers,
    host_companies: strs(o?.host_companies),
    sponsors: strs(o?.sponsors),
  };
}

const uniq = (xs: string[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = x.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export async function POST(req: Request) {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const tavilyKey = process.env.TAVILY_API_KEY;
  if (!anthropicKey || !tavilyKey) {
    return fail(500, "Server is missing ANTHROPIC_API_KEY or TAVILY_API_KEY.");
  }

  let body: { url?: string; eventText?: string; extra?: string };
  try {
    body = await req.json();
  } catch {
    return fail(400, "Invalid request body.");
  }
  const url = body.url?.trim() ?? "";
  const pasted = body.eventText?.trim() ?? "";
  const extras = uniq(
    (body.extra ?? "")
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10),
  );
  if (!url && !pasted) return fail(400, "Provide an event URL or paste the event text.");

  const tvly = tavily({ apiKey: tavilyKey });
  const claude = new Anthropic({ apiKey: anthropicKey });

  // 1. Event text: pasted text wins; otherwise Tavily extract.
  let eventText = pasted;
  // The URL (if valid) is kept as the link for source S1 even when text is pasted.
  let eventUrl: string | null = null;
  if (url) {
    try {
      new URL(url);
      eventUrl = url;
    } catch {
      if (!eventText) return fail(400, "That doesn't look like a valid URL.");
    }
  }
  if (!eventText) {
    try {
      const ex = await tvly.extract([url]);
      eventText = ex.results?.[0]?.rawContent?.trim() ?? "";
    } catch (e) {
      console.error("tavily extract failed", e);
    }
    if (eventText.length < MIN_EVENT_CHARS) {
      return fail(
        422,
        "I couldn't read enough text from that page. Please paste the event text instead.",
        "NEED_TEXT",
      );
    }
  }
  eventText = eventText.slice(0, MAX_EVENT_CHARS);

  try {
    // 2. PROMPT_1 -> event JSON
    const m1 = await claude.messages.create({
      model: MODEL,
      max_tokens: 2048,
      system: PROMPT_1,
      messages: [{ role: "user", content: eventText }],
    }, { signal: req.signal });
    let event: EventInfo;
    try {
      event = normalizeEvent(parseJson(textOf(m1)));
    } catch (e) {
      console.error("event JSON parse failed", e, textOf(m1));
      return fail(502, "Couldn't parse the event details. Try again, or paste the event text.");
    }

    // No speakers listed: fall back to the host, sponsors and topic.
    const noSpeakers = !event.speakers_listed || event.speakers.length === 0;
    const topic = event.topic.trim();
    if (
      noSpeakers &&
      event.host_companies.length === 0 &&
      event.sponsors.length === 0 &&
      !topic
    ) {
      return NextResponse.json({ message: NO_CONTENT_MESSAGE });
    }

    // 3. Parallel Tavily searches, 3 results each.
    let queries: string[];
    if (noSpeakers) {
      const companies = uniq([...event.host_companies, ...event.sponsors]).slice(
        0,
        MAX_COMPANY_SEARCHES,
      );
      queries = uniq([
        ...companies.map((c) => `${c} news`),
        ...(topic ? [`${topic} latest news`] : []),
        ...extras,
      ]);
    } else {
      const speakerQueries = event.speakers
        .slice(0, MAX_SPEAKER_SEARCHES)
        .map((s) => `${s.name} ${s.company ?? ""}`.trim());
      const companies = uniq([
        ...event.host_companies,
        ...event.sponsors,
        ...event.speakers.map((s) => s.company ?? ""),
      ]).slice(0, MAX_COMPANY_SEARCHES);
      queries = uniq([
        ...speakerQueries,
        ...companies.map((c) => `${c} news`),
        ...extras,
      ]);
    }

    if (req.signal.aborted) return fail(499, "Cancelled.");
    const settled = await Promise.allSettled(
      queries.map((q) => tvly.search(q, { maxResults: RESULTS_PER_SEARCH })),
    );

    const sources: Source[] = [];
    const seenUrls = new Set<string>();
    // The event page (or the pasted event text) is always source S1.
    // Pasted text with no URL has no link: its tags point at the source list.
    if (eventUrl) seenUrls.add(eventUrl);
    sources.push({
      id: "S1",
      title: eventUrl ? event.title || "Event page" : "Pasted event text",
      url: eventUrl ?? "",
      text: eventText.slice(0, MAX_SOURCE_CHARS),
    });
    settled.forEach((r, i) => {
      if (r.status === "rejected") {
        console.error("tavily search failed:", queries[i], r.reason);
        return;
      }
      for (const hit of r.value.results.slice(0, RESULTS_PER_SEARCH)) {
        if (!hit.url || seenUrls.has(hit.url)) continue;
        seenUrls.add(hit.url);
        sources.push({
          id: `S${sources.length + 1}`,
          title: hit.title || hit.url,
          url: hit.url,
          text: (hit.content ?? "").slice(0, MAX_SOURCE_CHARS),
        });
      }
    });

    if (req.signal.aborted) return fail(499, "Cancelled.");

    // 4. PROMPT_2 -> brief
    const sourceBlock = sources
      .map((s) => `[${s.id}] ${s.title}\nURL: ${s.url}\n${s.text}`)
      .join("\n\n");
    const userMsg = [
      "EVENT JSON:",
      JSON.stringify(event, null, 2),
      extras.length ? `\nUSER-SUPPLIED NAMES/COMPANIES:\n${extras.join("\n")}` : "",
      "\nSOURCES:",
      sourceBlock || "(no sources found)",
    ].join("\n");

    const m2 = await claude.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: PROMPT_2,
      messages: [{ role: "user", content: userMsg }],
    }, { signal: req.signal });

    // 5. Check tags, flag unsourced sentences, link tags.
    const checked = checkBrief(textOf(m2), sources);

    const out: BriefResponse = {
      brief: checked.markdown,
      flagged: checked.flagged,
      removedTags: checked.removedTags,
      sources: sources.map(({ id, title, url }) => ({ id, title, url })),
      event,
    };
    return NextResponse.json(out);
  } catch (e) {
    console.error("brief failed", e);
    return fail(502, "Something went wrong generating the brief. Please try again.");
  }
}
