"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import type { BriefResponse } from "@/lib/types";

export default function Home() {
  const [url, setUrl] = useState("");
  const [eventText, setEventText] = useState("");
  const [extra, setExtra] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needText, setNeedText] = useState(false);
  const [result, setResult] = useState<BriefResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNeedText(false);
    setResult(null);
    setMessage(null);
    try {
      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, eventText, extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === "NEED_TEXT") setNeedText(true);
        setError(data.error ?? "Request failed.");
      } else if (data.message) {
        setMessage(data.message);
      } else {
        setResult(data as BriefResponse);
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1>event-prep</h1>
      <p className="sub">Paste an event page and get a one-page prep brief. Every fact links to its source.</p>

      <form onSubmit={onSubmit}>
        <label>
          Event URL
          <input
            type="url"
            placeholder="https://…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <label>
          Event text <span className="hint">(optional — paste it if the URL can’t be read)</span>
          <textarea
            rows={6}
            className={needText ? "attn" : undefined}
            value={eventText}
            onChange={(e) => setEventText(e.target.value)}
          />
        </label>
        <label>
          Names or companies <span className="hint">(optional — one per line or comma-separated)</span>
          <textarea rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
        </label>
        <button type="submit" disabled={loading || (!url.trim() && !eventText.trim())}>
          {loading ? "Working…" : "Create brief"}
        </button>
      </form>

      {loading && (
        <div className="loading" role="status">
          <div className="spinner" />
          <span>Reading the event, researching speakers and companies… this can take a minute.</span>
        </div>
      )}

      {error && <p className={`notice ${needText ? "" : "error"}`} style={{ marginTop: 24 }}>{error}</p>}

      {message && <p className="notice" style={{ marginTop: 24 }}>{message}</p>}

      {result && (
        <article className="brief">
          <ReactMarkdown
            components={{
              a: ({ href, children }) =>
                href?.startsWith("#") ? (
                  <a href={href}>{children}</a>
                ) : (
                  <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
                ),
            }}
          >
            {result.brief}
          </ReactMarkdown>

          {(result.flagged.length > 0 || result.removedTags.length > 0) && (
            <p className="notice warn">
              {result.flagged.length > 0 && <>{result.flagged.length} sentence(s) have no source and are marked ⚠️. </>}
              {result.removedTags.length > 0 && <>Removed {result.removedTags.length} citation(s) that didn’t match a real source.</>}
            </p>
          )}

          <h2>Sources</h2>
          <ul className="sources">
            {result.sources.map((s) => (
              <li key={s.id} id={`source-${s.id}`}>
                [{s.id}]{" "}
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>
                ) : (
                  s.title
                )}
              </li>
            ))}
          </ul>
        </article>
      )}
    </main>
  );
}
