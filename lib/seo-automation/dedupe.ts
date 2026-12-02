// Cannibalisation guard: a topic is skipped when an existing post (any status
// except rejected) already targets the same search intent. Pure, so it is
// unit-tested directly.

const STOP = new Set(['a', 'an', 'the', 'for', 'and', 'or', 'of', 'to', 'in', 'on', 'with', 'vs', 'your', 'how', 'what', 'is', 'are', 'do', 'does', 'explained', 'guide', 'loan', 'loans']);

export function tokens(s: string): Set<string> {
  return new Set(
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .map((w) => w.replace(/s$/, ''))
      .filter((w) => w.length > 1 && !STOP.has(w))
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

export interface ExistingPost {
  slug: string;
  title?: string;
  focusKeyword?: string;
  aiTopicId?: number;
}

export interface DuplicateHit {
  slug: string;
  reason: string;
}

/** Returns the first existing post that already covers this topic, or null. */
export function findDuplicate(
  topic: { id: number; keyword: string; title: string },
  slug: string,
  posts: ExistingPost[]
): DuplicateHit | null {
  const kw = tokens(topic.keyword);
  const title = tokens(topic.title);
  for (const p of posts) {
    if (p.aiTopicId === topic.id) return { slug: p.slug, reason: 'already generated from this topic' };
    if (p.slug === slug) return { slug: p.slug, reason: 'same slug' };
    if (p.focusKeyword && p.focusKeyword.trim().toLowerCase() === topic.keyword.trim().toLowerCase()) {
      return { slug: p.slug, reason: 'same focus keyword' };
    }
    if (p.focusKeyword && jaccard(kw, tokens(p.focusKeyword)) >= 0.8) {
      return { slug: p.slug, reason: `near-identical focus keyword ("${p.focusKeyword}")` };
    }
    if (p.title && jaccard(title, tokens(p.title)) >= 0.75) {
      return { slug: p.slug, reason: `near-identical title ("${p.title}")` };
    }
  }
  return null;
}
