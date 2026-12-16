"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import type { BriefResponse } from "@/lib/types";

const STEPS = [
  "Reading the event page…",
  "Finding out who’s speaking…",
  "Catching up on the companies…",
  "Writing your brief…",
];

export default function Home() {
  const [url, setUrl] = useState("");
  const [eventText, setEventText] = useState("");
  const [extra, setExtra] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [needText, setNeedText] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<BriefResponse | null>(null);
  const [formOpen, setFormOpen] = useState(true);
  const briefRef = useRef<HTMLElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Gentle, friendly progress text while we work (not tied to real progress).
  useEffect(() => {
    if (!loading) return;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 7000);
    return () => clearInterval(t);
  }, [loading]);

  // Bring the finished brief into view.
  useEffect(() => {
    if (result) briefRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [result]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setFormOpen(false); // tuck the inputs away so the progress is right at the top
    setError(null);
    setNeedText(false);
    setMessage(null);
    setResult(null);
    try {
      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, eventText, extra }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === "NEED_TEXT") setNeedText(true);
        setError(data.error ?? "Something went wrong. Please try again.");
        setFormOpen(true);
      } else if (data.message) {
        setMessage(data.message);
        setFormOpen(true);
      } else {
        setResult(data as BriefResponse);
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return; // cancelled on purpose
      setError("We couldn’t reach the server. Check your connection and try again.");
      setFormOpen(true);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }

  function onCancel() {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setFormOpen(true); // back to the form with everything still filled in
  }

  const eventName = result?.event.title?.trim() || "your event";
  const inputLabel = url.trim() || (eventText.trim() ? "your pasted event text" : "your event");

  return (
    <main>
      <header className="hero">
        <h1>
          Event Prep <span className="spark" aria-hidden>✦</span>
        </h1>
        <p>
          Paste an event page and get a friendly one-page brief on who’s there, what their
          companies are up to, and what to ask. Every fact links to its source.
        </p>
        <p className="cheer">You’ve got this. Let’s get you ready to meet great people.</p>
      </header>

      {loading ? (
        <section className="card loading" role="status" aria-live="polite">
          <div className="spinner" aria-hidden />
          <div className="grow">
            <strong>{STEPS[step]}</strong>
            <span className="small">Preparing your brief for {inputLabel}</span>
          </div>
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
        </section>
      ) : formOpen ? (
        <section className="card">
          <form onSubmit={onSubmit}>
            <label>
              Event page link
              <input
                type="url"
                placeholder="https://… (paste the event’s web address)"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <label>
              Event text <span className="hint">Optional. Paste it here if the link can’t be read.</span>
              <textarea
                rows={5}
                className={needText ? "attn" : undefined}
                placeholder="Copy the event description, agenda or speaker list here…"
                value={eventText}
                onChange={(e) => setEventText(e.target.value)}
              />
            </label>
            <label>
              People or companies to look up <span className="hint">Optional. One per line, or separated by commas.</span>
              <textarea
                rows={3}
                placeholder="Anyone you’re hoping to meet?"
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
              />
            </label>
            <div className="actions">
              <button type="submit" disabled={loading || (!url.trim() && !eventText.trim())}>
                {loading ? "Preparing…" : "Prepare my brief"}
              </button>
              <span className="note">Usually takes about a minute.</span>
            </div>
          </form>
        </section>
      ) : (
        <section className="card summary">
          <div className="what">
            <div className="label">Brief ready for</div>
            <div className="title">{eventName}</div>
          </div>
          <button type="button" className="ghost" aria-expanded={false} onClick={() => setFormOpen(true)}>
            Edit details or try another event
          </button>
        </section>
      )}

      {error && (
        <p className={`notice ${needText ? "" : "error"}`} role="alert">
          {error}
        </p>
      )}

      {message && <p className="notice">{message}</p>}

      {result && !loading && (
        <article className="card brief" ref={briefRef}>
          <p className="ready">Your brief is ready. Go make some great connections!</p>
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
            <p className="notice">
              {result.flagged.length > 0 && (
                <>A few lines ({result.flagged.length}) have no source and are marked ⚠️. Worth a quick double-check. </>
              )}
              {result.removedTags.length > 0 && (
                <>We removed {result.removedTags.length} citation(s) that didn’t match a real source.</>
              )}
            </p>
          )}

          <div className="sources">
            <h2>Sources</h2>
            <ul>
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
          </div>
        </article>
      )}

      <p className="foot">Made to help you walk in prepared.</p>
    </main>
  );
}
