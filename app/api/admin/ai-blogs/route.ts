import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rateLimit';
import { audit } from '@/lib/audit';
import { aiBlogStatus, runAiBlogBatch, aiConfigured } from '@/lib/seo-automation/run';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/admin/ai-blogs — AI writer status + recent runs (Blog Manager access).
export async function GET(req: NextRequest) {
  const gate = await requireAuth(req, { permission: 'blogs' });
  if ('error' in gate) return gate.error;
  try {
    return NextResponse.json(await aiBlogStatus(), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    console.error('AI blog status error:', e);
    return NextResponse.json({ message: 'Failed to load AI writer status' }, { status: 500 });
  }
}

// POST /api/admin/ai-blogs — "Generate now" (admins only; each run costs API credit).
// Body: { count?: 1–10 }. The run continues in the background; poll GET for progress.
export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, 'ai-blog-run', { windowMs: 10 * 60_000, max: 3, message: 'Too many runs — wait a few minutes.' });
  if (limited) return limited;
  const gate = await requireAuth(req, { adminOnly: true });
  if ('error' in gate) return gate.error;
  if (!aiConfigured()) {
    return NextResponse.json({ message: 'ANTHROPIC_API_KEY is not set on the server.' }, { status: 400 });
  }

  let count = 1;
  try {
    const body = (await req.json().catch(() => ({}))) as { count?: unknown };
    const n = Number(body.count ?? 1);
    if (!Number.isInteger(n) || n < 1 || n > 10) {
      return NextResponse.json({ message: 'count must be a whole number from 1 to 10' }, { status: 400 });
    }
    count = n;
  } catch {
    /* default 1 */
  }

  const status = await aiBlogStatus();
  if (status.running) return NextResponse.json({ message: 'A run is already in progress.' }, { status: 409 });

  await audit(gate.auth, 'ai_blog_run', `count=${count}`, { count }, req);
  void runAiBlogBatch({ trigger: 'manual', count, startedBy: gate.auth.username }).catch((e) =>
    console.error('AI blog run failed:', e instanceof Error ? e.message : e)
  );
  return NextResponse.json({ message: `Started: writing ${count} article(s). They will appear under Review in a few minutes.` }, { status: 202 });
}
