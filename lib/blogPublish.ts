// Checks that must pass before a blog goes public. Used by the publish
// button (app/api/blogs/[id]/status) and by the scheduled-publish worker, so
// a scheduled post faces exactly the same gates as one published by hand.

import { revalidatePath } from 'next/cache';
import { runSeoChecklist } from '@/lib/blog';
import { scanClaims, type ClaimFlag } from '@/lib/seo-automation/claims';
import type { IBlog } from '@/lib/models/Blog';

export interface PublishCheck {
  seoErrors: string[];
  /** Only for AI-written posts: claims that need management approval. */
  claimFlags: ClaimFlag[];
}

export function checkPublishable(blog: Pick<IBlog,
  'title' | 'slug' | 'content' | 'excerpt' | 'image' | 'featuredImageAlt' | 'category' | 'author' |
  'seoTitle' | 'seoDescription' | 'focusKeyword' | 'canonicalUrl' | 'origin'>): PublishCheck {
  const seo = runSeoChecklist({
    title: blog.title,
    slug: blog.slug,
    content: blog.content,
    excerpt: blog.excerpt,
    image: blog.image,
    featuredImageAlt: blog.featuredImageAlt,
    category: blog.category,
    author: blog.author,
    seoTitle: blog.seoTitle,
    seoDescription: blog.seoDescription,
    focusKeyword: blog.focusKeyword,
    canonicalUrl: blog.canonicalUrl,
  });
  const claimFlags = blog.origin === 'ai'
    ? scanClaims([blog.title, blog.excerpt, blog.seoTitle, blog.seoDescription, blog.content].join('\n'))
    : [];
  return { seoErrors: seo.errors, claimFlags };
}

/** Refresh public surfaces after a post's visibility changed. Best-effort. */
export function revalidateBlogSurfaces(slug: string | undefined, visibilityChanged: boolean): void {
  try {
    revalidatePath('/blogs');
    revalidatePath('/sitemap.xml');
    if (slug) revalidatePath(`/blog/${slug}`);
    // Product pages list related articles (components/RelatedArticles).
    if (visibilityChanged) revalidatePath('/', 'layout');
  } catch {
    /* outside a request (worker) this can throw; pages still refresh via ISR within 10 min */
  }
}

/** Earliest/latest allowed schedule times. */
export const SCHEDULE_MIN_LEAD_MS = 5 * 60_000;
export const SCHEDULE_MAX_LEAD_MS = 90 * 86_400_000;
