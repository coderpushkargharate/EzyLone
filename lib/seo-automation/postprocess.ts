// Pure checks and clean-up for an AI-written article. No DB, no network, so
// it is unit-tested directly (scripts/test-ai-blog.mjs).

import { SITE_PAGES } from './topics';

const SITE_ORIGIN_RE = /^https?:\/\/(?:www\.)?ezyloan\.co\.in/i;

export interface LinkReport {
  html: string;
  kept: string[]; // internal hrefs that survived
  removed: string[]; // hrefs that were unwrapped (unknown page, external, invented)
}

/**
 * Keep only links to real pages on this site (service pages + existing
 * published blog slugs). Every other <a> is unwrapped to plain text, so an
 * invented URL, an external source the model can't have verified, or a link
 * to a non-existent post can never ship.
 */
export function enforceLinks(html: string, blogSlugs: Iterable<string>, selfSlug?: string): LinkReport {
  const pages = new Set(SITE_PAGES);
  const slugs = new Set(blogSlugs);
  const kept: string[] = [];
  const removed: string[] = [];

  const out = String(html || '').replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => {
    const hrefMatch = attrs.match(/href\s*=\s*["']([^"']*)["']/i);
    let href = (hrefMatch?.[1] || '').trim().replace(SITE_ORIGIN_RE, '');
    href = href.replace(/[?#].*$/, '');
    if (href.length > 1) href = href.replace(/\/+$/, '');
    const blog = href.match(/^\/blog\/([a-z0-9-]+)$/);
    const ok = pages.has(href) || (blog && slugs.has(blog[1]) && blog[1] !== selfSlug);
    if (!ok) {
      removed.push(hrefMatch?.[1] || '(no href)');
      return inner;
    }
    kept.push(href);
    return `<a href="${href}">${inner}</a>`;
  });
  return { html: out, kept, removed };
}

export function wordCount(html: string): number {
  const text = String(html || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
  return text.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;
}

export interface QualityReport {
  score: number; // 0–100
  problems: string[]; // block saving the draft
  warnings: string[]; // shown to the reviewer
}

export interface QualityInput {
  title: string;
  html: string;
  keyword: string;
  seoTitle: string;
  seoDescription: string;
  ownerPages: string[];
  keptLinks: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Does the text contain the keyword's significant words (order-insensitive)? */
export function mentionsKeyword(text: string, keyword: string): boolean {
  const t = ` ${norm(text)} `;
  const words = norm(keyword).split(' ').filter((w) => w.length > 2 && !['for', 'and', 'the', 'with', 'vs'].includes(w));
  if (words.length === 0) return true;
  const hits = words.filter((w) => t.includes(` ${w} `) || t.includes(` ${w}s `)).length;
  return hits / words.length >= 0.75;
}

export function assessQuality(q: QualityInput): QualityReport {
  const problems: string[] = [];
  const warnings: string[] = [];
  let score = 100;

  const words = wordCount(q.html);
  if (words < 600) problems.push(`Too short: ${words} words (minimum 600).`);
  else if (words < 800) { warnings.push(`Fairly short: ${words} words.`); score -= 10; }
  if (words > 2600) { warnings.push(`Long: ${words} words — check for padding.`); score -= 5; }

  if (/<h1\b/i.test(q.html)) problems.push('Body contains an <h1> (the page title is the only H1).');
  const h2 = (q.html.match(/<h2\b/gi) || []).length;
  if (h2 < 3) problems.push(`Only ${h2} H2 section(s); need at least 3.`);
  if (/\sstyle\s*=/i.test(q.html)) problems.push('Inline style attributes are not allowed.');
  if (/<(?:script|iframe|form|img)\b/i.test(q.html)) problems.push('Body contains script/iframe/form/img markup.');

  const firstPara = (q.html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '').replace(/<[^>]*>/g, ' ');
  if (!mentionsKeyword(q.title, q.keyword)) { warnings.push('Primary keyword is not in the title.'); score -= 10; }
  if (!mentionsKeyword(firstPara, q.keyword)) { warnings.push('Primary keyword is not in the first paragraph.'); score -= 10; }
  const h2Text = (q.html.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi) || []).join(' ').replace(/<[^>]*>/g, ' ');
  if (!mentionsKeyword(h2Text, q.keyword)) { warnings.push('Primary keyword is not in any H2.'); score -= 5; }

  if (q.seoTitle.length < 30 || q.seoTitle.length > 60) { warnings.push(`SEO title is ${q.seoTitle.length} chars (aim 30–60).`); score -= 5; }
  if (q.seoDescription.length < 110 || q.seoDescription.length > 160) { warnings.push(`Meta description is ${q.seoDescription.length} chars (aim 110–160).`); score -= 5; }

  const linksOwner = q.ownerPages.some((p) => q.keptLinks.includes(p));
  if (!linksOwner) problems.push(`No link to the owner page (${q.ownerPages.join(' or ')}).`);
  if (q.keptLinks.length < 2) { warnings.push('Fewer than 2 internal links.'); score -= 5; }

  if (!/<h2\b[^>]*>[^<]*(?:FAQ|Frequently asked)/i.test(q.html)) { warnings.push('No FAQ section.'); score -= 5; }

  if (problems.length) score = Math.min(score, 40);
  return { score: Math.max(0, score), problems, warnings };
}
