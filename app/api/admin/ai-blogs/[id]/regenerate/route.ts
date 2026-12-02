import { NextRequest, NextResponse } from 'next/server';
import { isValidObjectId } from 'mongoose';
import { requireAuth } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rateLimit';
import { audit } from '@/lib/audit';
import { regenerateAiDraft } from '@/lib/seo-automation/run';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 600;

// POST /api/admin/ai-blogs/:id/regenerate — rewrite one AI draft from its
// planned topic (admins only; one paid Claude call, about a minute). The post
// keeps its slug, returns to "pending", and must be read again before publishing.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const limited = checkRateLimit(req, 'ai-blog-regenerate', { windowMs: 10 * 60_000, max: 5, message: 'Too many regenerations — wait a few minutes.' });
  if (limited) return limited;
  const gate = await requireAuth(req, { adminOnly: true });
  if ('error' in gate) return gate.error;
  const { id } = await props.params;
  if (!isValidObjectId(id)) return NextResponse.json({ message: 'Blog not found' }, { status: 404 });

  await audit(gate.auth, 'ai_blog_regenerate', id, {}, req);
  try {
    const r = await regenerateAiDraft(id, gate.auth.username);
    if (!r.ok) return NextResponse.json({ message: r.message }, { status: r.status });
    return NextResponse.json({
      message: `Rewritten. Quality ${r.score}/100${r.flags ? `, ${r.flags} claim(s) to fix` : ''}. It is back in Review.`,
      slug: r.slug,
    });
  } catch (e) {
    console.error('AI blog regenerate failed:', e instanceof Error ? e.message : e);
    return NextResponse.json({ message: 'Regenerate failed' }, { status: 500 });
  }
}
