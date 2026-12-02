// AI blog writer: one run = pick the next planned topics, write each with
// Claude, check it, and save it to the Blog Manager as "pending" (Review).
//
// Nothing here publishes. Publishing stays an admin click in Blog Manager,
// and the status API refuses to publish an AI post whose text still contains
// an unapproved financial claim.

import crypto from 'crypto';
import { connectDB } from '@/lib/db';
import { Blog } from '@/lib/models/Blog';
import { SeoRun } from '@/lib/models/SeoRun';
import { JobLease } from '@/lib/models/MarketingSupport';
import { PUBLIC_BLOG_FILTER, sanitizeSlug, isValidSlug } from '@/lib/blog';
import { sanitizeBlogHtml, plainText } from '@/lib/blogHtml';
import { READY_TOPICS, CATEGORY_IMAGES, type BlogTopic } from './topics';
import { findDuplicate, type ExistingPost } from './dedupe';
import { enforceLinks, assessQuality } from './postprocess';
import { scanClaims } from './claims';
import { generateArticle, GeneratorError, seoModel } from './generator';

export const AI_AUTHOR = 'EzyLoan Editorial Team';
const AI_AUTHOR_BIO = 'Written with AI assistance from EzyLoan’s content plan and reviewed by the EzyLoan team before publishing. EzyLoan is a loan facilitator; final terms are set by the lending partner.';
const RUN_LEASE = 'seo:ai-blog-run';
const RUN_LEASE_MS = 45 * 60_000;
const MAX_PER_RUN = 10;
const SKIP_AFTER_FAILURES = 2; // a topic that failed twice in recent runs is skipped until edited

export function automationEnabled(): boolean {
  return String(process.env.SEO_AUTOMATION_ENABLED || '').toLowerCase() === 'true';
}

export function weeklyTarget(): number {
  const n = parseInt(process.env.SEO_WEEKLY_BLOG_TARGET || '3', 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), MAX_PER_RUN) : 3;
}

export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const OWNER = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

async function acquireLease(): Promise<boolean> {
  const now = new Date();
  try {
    const lease = await JobLease.findOneAndUpdate(
      { _id: RUN_LEASE, $or: [{ until: { $lt: now } }, { until: { $exists: false } }] },
      { $set: { owner: OWNER, until: new Date(now.getTime() + RUN_LEASE_MS), lastRunAt: now } },
      { upsert: true, new: true }
    ).lean();
    return Boolean(lease && lease.owner === OWNER);
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return false; // held by another process
    throw e;
  }
}

async function releaseLease(): Promise<void> {
  await JobLease.updateOne({ _id: RUN_LEASE, owner: OWNER }, { $set: { until: new Date(0) } }).catch(() => undefined);
}

function uniqueSlug(base: string, taken: Set<string>): string {
  let slug = sanitizeSlug(base);
  if (!isValidSlug(slug)) slug = 'ezyloan-guide';
  if (!taken.has(slug)) return slug;
  for (let i = 2; i < 100; i++) {
    const s = `${slug.slice(0, 90)}-${i}`;
    if (!taken.has(s)) return s;
  }
  return `${slug.slice(0, 80)}-${crypto.randomBytes(3).toString('hex')}`;
}

export interface RunSummary {
  runId: string;
  status: 'done' | 'partial' | 'failed' | 'busy' | 'not_configured';
  created: { topicId: number; slug: string; score: number; flags: number }[];
  skipped: { topicId: number; reason: string }[];
  failed: { topicId: number; reason: string }[];
  message?: string;
}

/**
 * Generate up to `count` new AI drafts. Safe to call from several processes:
 * a DB lease makes sure only one run is active at a time.
 */
export async function runAiBlogBatch(opts: { trigger: 'schedule' | 'manual'; count?: number; startedBy?: string }): Promise<RunSummary> {
  const runId = `ai-${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(3).toString('hex')}`;
  const empty = { created: [], skipped: [], failed: [] };
  if (!aiConfigured()) return { runId, status: 'not_configured', ...empty, message: 'ANTHROPIC_API_KEY is not set on the server.' };

  await connectDB();
  if (!(await acquireLease())) return { runId, status: 'busy', ...empty, message: 'Another run is already in progress.' };

  const count = Math.min(Math.max(opts.count ?? weeklyTarget(), 1), MAX_PER_RUN);
  const run = await SeoRun.create({ _id: runId, trigger: opts.trigger, startedBy: opts.startedBy, requested: count, aiModel: seoModel() });
  const created: RunSummary['created'] = [];
  const skipped: RunSummary['skipped'] = [];
  const failed: RunSummary['failed'] = [];
  const failures: string[] = [];
  let inputTokens = 0;
  let outputTokens = 0;

  try {
    const all = await Blog.find({}, 'slug previousSlugs title focusKeyword ai.topicId status').lean();
    const existing: ExistingPost[] = all.map((b) => ({ slug: b.slug, title: b.title, focusKeyword: b.focusKeyword, aiTopicId: b.ai?.topicId }));
    const takenSlugs = new Set<string>(all.flatMap((b) => [b.slug, ...(b.previousSlugs || [])]).filter(Boolean));
    const published = await Blog.find(PUBLIC_BLOG_FILTER, 'slug title').sort({ publishedAt: -1 }).limit(150).lean();
    const linkable = published.map((b) => ({ slug: b.slug, title: b.title }));

    // Topics that keep failing are parked so a bad topic can't burn money every week.
    const recent = await SeoRun.find({ startedAt: { $gte: new Date(Date.now() - 60 * 86_400_000) } }, 'failed').lean();
    const failCount = new Map<number, number>();
    for (const r of recent) for (const f of r.failed || []) failCount.set(f.topicId, (failCount.get(f.topicId) || 0) + 1);

    const queue = [...READY_TOPICS].sort((a, b) => a.batch - b.batch || a.id - b.id);
    for (const topic of queue) {
      if (created.length >= count) break;
      if (failed.length >= count + 2) { failures.push('Stopped early: too many failed topics in one run.'); break; }

      if ((failCount.get(topic.id) || 0) >= SKIP_AFTER_FAILURES) continue; // parked, reported in admin
      const dup = findDuplicate(topic, sanitizeSlug(topic.title), existing);
      if (dup) {
        // Already-generated topics are the normal case; don't flood the run log with them.
        if (dup.reason !== 'already generated from this topic') skipped.push({ topicId: topic.id, reason: `Covered by /blog/${dup.slug} (${dup.reason})` });
        continue;
      }

      try {
        const res = await generateArticle(topic, linkable);
        inputTokens += res.inputTokens;
        outputTokens += res.outputTokens;
        const saved = await saveDraft(topic, res, runId, takenSlugs, linkable.map((p) => p.slug));
        if ('problem' in saved) {
          failed.push({ topicId: topic.id, reason: saved.problem });
          continue;
        }
        created.push(saved);
        takenSlugs.add(saved.slug);
        existing.push({ slug: saved.slug, title: topic.title, focusKeyword: topic.keyword, aiTopicId: topic.id });
      } catch (e) {
        if (e instanceof GeneratorError && e.kind === 'not_configured') {
          failures.push(e.message);
          break; // no point trying other topics
        }
        if (e instanceof GeneratorError && e.kind === 'api') {
          failures.push(e.message);
          break; // outage / rate limit: stop, the next run retries
        }
        failed.push({ topicId: topic.id, reason: e instanceof Error ? e.message.slice(0, 300) : String(e) });
      }
    }

    if (created.length === 0 && queue.every((t) => existing.some((p) => p.aiTopicId === t.id) || (failCount.get(t.id) || 0) >= SKIP_AFTER_FAILURES)) {
      failures.push('No ready topics left. Add or unblock topics in lib/seo-automation/topics.ts.');
    }
  } catch (e) {
    failures.push(`Run error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
  } finally {
    await releaseLease();
  }

  const status: RunSummary['status'] =
    created.length >= count ? 'done' : created.length > 0 ? 'partial' : 'failed';
  await SeoRun.updateOne(
    { _id: run._id },
    {
      $set: {
        status, created: created.map((c) => ({ ...c })), skipped, failed, failures,
        inputTokens, outputTokens, finishedAt: new Date(),
      },
    }
  );

  return { runId, status, created, skipped, failed, message: failures.join(' ') || undefined };
}

async function saveDraft(
  topic: BlogTopic,
  res: Awaited<ReturnType<typeof generateArticle>>,
  runId: string,
  takenSlugs: Set<string>,
  blogSlugs: string[]
): Promise<{ topicId: number; slug: string; blogId: string; score: number; flags: number } | { problem: string }> {
  const a = res.article;
  const slug = uniqueSlug(a.slug || a.title, takenSlugs);

  const links = enforceLinks(a.html, blogSlugs, slug);
  const html = sanitizeBlogHtml(links.html);
  const title = plainText(a.title, 120);
  const seoTitle = plainText(a.seoTitle, 70);
  const seoDescription = plainText(a.seoDescription, 170);
  const excerpt = plainText(a.excerpt, 300);

  const quality = assessQuality({ title, html, keyword: topic.keyword, seoTitle, seoDescription, ownerPages: topic.ownerPages, keptLinks: links.kept });
  if (quality.problems.length) return { problem: `Quality check failed: ${quality.problems.join(' ')}` };

  const claimFlags = scanClaims([title, excerpt, seoTitle, seoDescription, html].join('\n'));

  const blog = await Blog.create({
    title,
    slug,
    content: html,
    excerpt,
    category: topic.category,
    image: CATEGORY_IMAGES[topic.category],
    featuredImageAlt: plainText(a.featuredImageAlt, 160) || title,
    status: 'pending',
    author: AI_AUTHOR,
    authorBio: AI_AUTHOR_BIO,
    tags: a.tags.map((t) => plainText(t, 40)).filter(Boolean),
    seoTitle,
    seoDescription,
    focusKeyword: topic.keyword,
    secondaryKeywords: a.secondaryKeywords.map((k) => plainText(k, 80)).filter(Boolean),
    origin: 'ai',
    ai: {
      topicId: topic.id,
      runId,
      model: res.model,
      generatedAt: new Date(),
      qualityScore: quality.score,
      warnings: quality.warnings,
      claimFlags,
      removedLinks: links.removed.slice(0, 20),
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
    },
  });
  return { topicId: topic.id, slug, blogId: String(blog._id), score: quality.score, flags: claimFlags.length };
}

/** Status for the admin panel. */
export async function aiBlogStatus() {
  await connectDB();
  const [runs, aiPosts, lease] = await Promise.all([
    SeoRun.find({}).sort({ startedAt: -1 }).limit(10).lean(),
    Blog.find({ origin: 'ai' }, 'ai.topicId status').lean(),
    JobLease.findById(RUN_LEASE).lean(),
  ]);
  const used = new Set(aiPosts.map((p) => p.ai?.topicId).filter((n): n is number => typeof n === 'number'));
  const byStatus: Record<string, number> = {};
  for (const p of aiPosts) byStatus[p.status || 'published'] = (byStatus[p.status || 'published'] || 0) + 1;
  const weekly = await JobLease.findById('seo:weekly-ai-blogs').lean();
  return {
    configured: aiConfigured(),
    scheduleEnabled: automationEnabled(),
    weeklyTarget: weeklyTarget(),
    model: seoModel(),
    running: Boolean(lease && lease.until && new Date(lease.until).getTime() > Date.now()),
    lastScheduledRun: weekly?.lastRunAt || null,
    nextScheduledRun: automationEnabled() && weekly?.until ? weekly.until : null,
    topics: { ready: READY_TOPICS.length, used: used.size, remaining: READY_TOPICS.filter((t) => !used.has(t.id)).length },
    posts: byStatus,
    runs: runs.map((r) => ({
      runId: r._id, trigger: r.trigger, startedBy: r.startedBy, status: r.status, requested: r.requested,
      created: r.created, skipped: r.skipped, failed: r.failed, failures: r.failures,
      inputTokens: r.inputTokens, outputTokens: r.outputTokens, startedAt: r.startedAt, finishedAt: r.finishedAt,
    })),
  };
}
