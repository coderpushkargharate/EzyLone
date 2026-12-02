'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Sparkles, Loader2, RefreshCw, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';

interface RunRow {
  runId: string;
  trigger: 'schedule' | 'manual';
  startedBy?: string;
  status: 'running' | 'done' | 'partial' | 'failed';
  requested: number;
  created: { topicId: number; slug: string; score: number; flags: number }[];
  skipped: { topicId: number; reason: string }[];
  failed: { topicId: number; reason: string }[];
  failures: string[];
  inputTokens: number;
  outputTokens: number;
  startedAt: string;
  finishedAt?: string;
}

interface Status {
  configured: boolean;
  scheduleEnabled: boolean;
  weeklyTarget: number;
  model: string;
  running: boolean;
  lastScheduledRun: string | null;
  nextScheduledRun: string | null;
  topics: { ready: number; used: number; remaining: number };
  posts: Record<string, number>;
  runs: RunRow[];
}

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/** AI blog writer panel shown at the top of Blog Manager. */
export default function AiBlogWriter({ isAdminUser, onCreated }: { isAdminUser: boolean; onCreated: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [count, setCount] = useState(1);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState(false);
  // Parent callback kept in a ref so a new function identity each render
  // doesn't re-trigger the load effect.
  const onCreatedRef = useRef(onCreated);
  onCreatedRef.current = onCreated;

  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get<Status>('/api/admin/ai-blogs');
      // A run just finished → refresh the blog list so new drafts appear.
      if (wasRunning.current && !res.data.running) onCreatedRef.current();
      wasRunning.current = res.data.running;
      setStatus(res.data);
      setError('');
    } catch (e: any) {
      setError(e.response?.data?.message || 'Could not load AI writer status');
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  // Poll while a run is in progress.
  useEffect(() => {
    if (!status?.running) return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [status?.running, load]);

  const start = async () => {
    if (!window.confirm(`Write ${count} new article(s) with Claude now?\n\nEach article uses paid API credit. Drafts go to "Review" — nothing is published automatically.`)) return;
    setStarting(true);
    setNotice('');
    setError('');
    try {
      const res = await axios.post('/api/admin/ai-blogs', { count });
      setNotice(res.data.message);
      // Show progress straight away; the 15 s poll picks up the real state.
      wasRunning.current = true;
      setStatus((s) => (s ? { ...s, running: true } : s));
    } catch (e: any) {
      setError(e.response?.data?.message || 'Could not start the run');
    } finally {
      setStarting(false);
    }
  };

  const last = status?.runs[0];

  return (
    <div className="bg-gradient-to-br from-violet-50 to-blue-50 rounded-lg border border-violet-100 p-4 md:p-5 mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-violet-600" /> AI Blog Writer
          </h4>
          <p className="text-sm text-gray-600 mt-1">
            Claude writes articles from the approved 63-topic SEO plan, one search intent per post. Every article lands in <strong>Review</strong>; an admin reads it and publishes.
          </p>
        </div>
        <button onClick={load} className="text-gray-500 hover:text-gray-800 p-1.5 rounded-full hover:bg-white" title="Refresh"><RefreshCw className="h-4 w-4" /></button>
      </div>

      {error && <div className="mt-3 text-sm bg-red-50 text-red-800 border border-red-200 rounded p-2">{error}</div>}
      {notice && <div className="mt-3 text-sm bg-green-50 text-green-800 border border-green-200 rounded p-2">{notice}</div>}

      {status && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            <Stat label="Topics left" value={`${status.topics.remaining} / ${status.topics.ready}`} />
            <Stat label="Waiting for review" value={String(status.posts.pending || 0)} />
            <Stat label="AI posts published" value={String(status.posts.published || 0)} />
            <Stat label="Weekly schedule" value={status.scheduleEnabled ? `On · ${status.weeklyTarget}/week` : 'Off'} />
          </div>

          {!status.configured && (
            <p className="mt-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 flex gap-2">
              <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" /> ANTHROPIC_API_KEY is not set on the server, so the writer cannot run.
            </p>
          )}
          {status.configured && !status.scheduleEnabled && (
            <p className="mt-3 text-xs text-gray-600">
              Weekly schedule is off. Set <code>SEO_AUTOMATION_ENABLED=true</code> (and optionally <code>SEO_WEEKLY_BLOG_TARGET</code>) on the server to write new drafts every week automatically.
            </p>
          )}
          {status.scheduleEnabled && (
            <p className="mt-3 text-xs text-gray-600">Last scheduled run: {fmt(status.lastScheduledRun)} · Next: {fmt(status.nextScheduledRun)} · Model: {status.model}</p>
          )}

          {isAdminUser && status.configured && (
            <div className="flex flex-wrap items-center gap-2 mt-4">
              <label className="text-sm text-gray-700" htmlFor="ai-count">Articles:</label>
              <select id="ai-count" value={count} onChange={(e) => setCount(Number(e.target.value))} className="border border-gray-300 rounded-md px-2 py-1.5 text-sm bg-white" disabled={status.running || starting}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <button onClick={start} disabled={status.running || starting || status.topics.remaining === 0}
                className="px-4 py-2 bg-violet-600 text-white rounded-md hover:bg-violet-700 disabled:opacity-50 flex items-center gap-2 text-sm">
                {status.running || starting ? <><Loader2 className="h-4 w-4 animate-spin" /> Writing… (a few minutes)</> : <><Sparkles className="h-4 w-4" /> Generate now</>}
              </button>
            </div>
          )}

          {last && (
            <div className="mt-4">
              <button onClick={() => setOpen((v) => !v)} className="text-sm text-violet-700 hover:underline">
                {open ? 'Hide' : 'Show'} recent runs
              </button>
              {open && (
                <div className="mt-2 space-y-2">
                  {status.runs.map((r) => <RunCard key={r.runId} run={r} />)}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white rounded-md border border-gray-100 px-3 py-2">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-base font-semibold text-gray-900">{value}</p>
    </div>
  );
}

function RunCard({ run }: { run: RunRow }) {
  const icon = run.status === 'running' ? <Clock className="h-4 w-4 text-blue-600" />
    : run.status === 'done' ? <CheckCircle2 className="h-4 w-4 text-green-600" />
    : <AlertTriangle className="h-4 w-4 text-amber-600" />;
  return (
    <div className="bg-white rounded-md border border-gray-100 p-3 text-sm">
      <p className="flex items-center gap-2 font-medium text-gray-800">
        {icon} {fmt(run.startedAt)} · {run.trigger === 'manual' ? `manual${run.startedBy ? ` by ${run.startedBy}` : ''}` : 'weekly'} · {run.created.length}/{run.requested} written
      </p>
      {run.created.map((c) => (
        <p key={c.slug} className="text-gray-600 mt-1">✓ {c.slug} — quality {c.score}/100{c.flags ? `, ${c.flags} claim(s) to fix` : ''}</p>
      ))}
      {run.failed.map((f, i) => <p key={`f${i}`} className="text-red-700 mt-1">✗ Topic #{f.topicId}: {f.reason}</p>)}
      {run.skipped.map((s, i) => <p key={`s${i}`} className="text-gray-500 mt-1">↷ Topic #{s.topicId} skipped: {s.reason}</p>)}
      {run.failures.map((m, i) => <p key={`m${i}`} className="text-amber-800 mt-1">{m}</p>)}
      {(run.inputTokens > 0 || run.outputTokens > 0) && (
        <p className="text-xs text-gray-400 mt-1">Tokens: {run.inputTokens.toLocaleString()} in / {run.outputTokens.toLocaleString()} out</p>
      )}
    </div>
  );
}
