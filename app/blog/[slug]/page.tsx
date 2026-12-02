import type { Metadata } from 'next';
import { cache } from 'react';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { connectDB } from '@/lib/db';
import { Blog } from '@/lib/models/Blog';
import { PUBLIC_BLOG_FILTER } from '@/lib/blog';
import { sanitizeBlogHtml } from '@/lib/blogHtml';
import { extractFaqs } from '@/lib/blogFaq';
import { normalizeBlogCategory, categoryQuery } from '@/lib/blogCategories';
import { SITE_URL, jsonLd, siteCanonical, topicLinksFor } from '@/lib/seo';
import { resizedImage, resizedSrcSet } from '@/lib/imageUrl';

// Server-rendered so search engines & social crawlers get full content + meta.
// Revalidated every 10 min; refreshed immediately on publish/edit/unpublish via
// revalidatePath(`/blog/<slug>`).
export const revalidate = 600;

const ORG_NAME = 'EzyLoan (Dibyansh Associates)';

interface BlogDoc {
  _id: string;
  title: string;
  slug: string;
  excerpt?: string;
  content: string;
  category?: string;
  image?: string;
  featuredImageAlt?: string;
  author?: string;
  authorBio?: string;
  tags?: string[];
  focusKeyword?: string;
  secondaryKeywords?: string[];
  seoTitle?: string;
  seoDescription?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  publishedAt?: string;
  modifiedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

// Cached per-request so generateMetadata + the page share one DB query.
const getBlog = cache(async (slug: string): Promise<BlogDoc | null> => {
  try {
    await connectDB();
    const blog = (await Blog.findOne({ slug, ...PUBLIC_BLOG_FILTER }).lean()) as BlogDoc | null;
    if (blog) blog.category = normalizeBlogCategory(blog.category);
    return blog;
  } catch {
    return null;
  }
});

// If a published post used this slug in the past, return its CURRENT slug so we
// can 301 the old URL to the new one (no broken indexed URLs).
const getRedirectTarget = cache(async (slug: string): Promise<string | null> => {
  try {
    await connectDB();
    const b = (await Blog.findOne({ previousSlugs: slug, ...PUBLIC_BLOG_FILTER }, 'slug').lean()) as
      | { slug: string }
      | null;
    return b?.slug || null;
  } catch {
    return null;
  }
});

const getRelated = cache(async (blog: BlogDoc): Promise<BlogDoc[]> => {
  try {
    await connectDB();
    const or: any[] = [];
    if (blog.category) or.push({ category: categoryQuery(blog.category) });
    if (blog.tags && blog.tags.length) or.push({ tags: { $in: blog.tags } });
    const match: any = { slug: { $ne: blog.slug }, ...PUBLIC_BLOG_FILTER };
    if (or.length) match.$and = [{ $or: or }];
    const rows = (await Blog.find(match, 'title slug excerpt image featuredImageAlt category publishedAt createdAt')
      .sort({ publishedAt: -1, createdAt: -1 })
      .limit(3)
      .lean()) as unknown as BlogDoc[];
    return rows.map((r) => ({ ...r, category: normalizeBlogCategory(r.category) }));
  } catch {
    return [];
  }
});

// ---- Per-blog SEO metadata ----
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const blog = await getBlog(params.slug);
  if (!blog) return { title: 'Blog Not Found', robots: { index: false, follow: true } };

  const canonical = siteCanonical(blog.canonicalUrl, `${SITE_URL}/blog/${blog.slug}`);
  const title = (blog.seoTitle || blog.title).trim();
  const description = (blog.seoDescription || blog.excerpt || blog.title).slice(0, 160);
  const ogTitle = blog.ogTitle || title;
  const ogDescription = blog.ogDescription || description;
  const ogImage = blog.ogImage || blog.image;
  const keywords = [blog.focusKeyword, ...(blog.secondaryKeywords || []), ...(blog.tags || []), blog.category]
    .filter(Boolean) as string[];

  return {
    // The root template adds " | EzyLoan"; a title that already names the brand is used as-is
    // so it doesn't read "… | EzyLoan | EzyLoan".
    title: /ezy\s?loan/i.test(title) ? { absolute: title } : title,
    description,
    keywords: keywords.length ? keywords : undefined,
    authors: blog.author ? [{ name: blog.author }] : undefined,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      url: canonical,
      title: ogTitle,
      description: ogDescription,
      siteName: 'EzyLoan',
      images: ogImage ? [{ url: ogImage, alt: blog.featuredImageAlt || blog.title }] : undefined,
      publishedTime: blog.publishedAt || blog.createdAt,
      modifiedTime: blog.modifiedAt || blog.updatedAt || blog.createdAt,
      authors: blog.author ? [blog.author] : undefined,
      section: blog.category,
      tags: blog.tags,
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description: ogDescription,
      images: ogImage ? [ogImage] : undefined,
    },
  };
}

export default async function BlogDetails(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const blog = await getBlog(params.slug);

  if (!blog) {
    // Old slug of a still-published post? 301 to the new URL. Otherwise 404.
    const target = await getRedirectTarget(params.slug);
    if (target) permanentRedirect(`/blog/${target}`);
    notFound();
  }

  const url = siteCanonical(blog.canonicalUrl, `${SITE_URL}/blog/${blog.slug}`);
  const productLinks = topicLinksFor(blog);
  const published = blog.publishedAt || blog.createdAt;
  const modified = blog.modifiedAt || blog.updatedAt || published;
  const related = await getRelated(blog);

  const keywords = [blog.focusKeyword, ...(blog.secondaryKeywords || []), ...(blog.tags || [])]
    .filter(Boolean) as string[];

  // BlogPosting structured data — mirrors the visible page.
  const articleSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: blog.title.slice(0, 110),
    description: blog.seoDescription || blog.excerpt,
    image: blog.image ? [blog.image] : [`${SITE_URL}/og-image.jpg`],
    datePublished: published,
    dateModified: modified,
    // A byline like "EzyLoan Editorial Team" is the organisation, not a person;
    // marking it Person would misstate authorship in structured data.
    author: blog.author && !/\b(team|desk|editorial|ezyloan|staff)\b/i.test(blog.author)
      ? { '@type': 'Person', name: blog.author }
      : { '@type': 'Organization', name: blog.author || ORG_NAME, url: SITE_URL },
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'EzyLoan',
      logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo.png` },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    url,
    ...(blog.category ? { articleSection: blog.category } : {}),
    ...(keywords.length ? { keywords: keywords.join(', ') } : {}),
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blogs` },
      { '@type': 'ListItem', position: 3, name: blog.title, item: url },
    ],
  };

  // FAQPage structured data — only when the article has a visible
  // "Frequently asked questions" section; mirrors it word for word.
  const faqs = extractFaqs(sanitizeBlogHtml(blog.content));
  const faqSchema = faqs.length >= 2 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  } : null;

  // ~200 words a minute, like the Mappingg blog.
  const wordCount = String(blog.content || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
  const readMinutes = Math.max(1, Math.round(wordCount / 200));

  const fmt = (d?: string) =>
    d ? new Date(d).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }) : '';

  return (
    <article className="max-w-3xl mx-auto px-4 sm:px-6 page-top section-pb">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(articleSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbSchema) }} />
      {faqSchema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(faqSchema) }} />}

      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500 mb-6">
        <ol className="flex flex-wrap items-center gap-1">
          <li><Link href="/" className="text-blue-600 hover:underline">Home</Link></li>
          <li aria-hidden className="mx-1">›</li>
          <li><Link href="/blogs" className="text-blue-600 hover:underline">Blog</Link></li>
          {blog.category && (
            <>
              <li aria-hidden className="mx-1">›</li>
              <li className="text-gray-500">{blog.category}</li>
            </>
          )}
          <li aria-hidden className="mx-1">›</li>
          <li aria-current="page" className="text-gray-700 truncate max-w-[60vw]">{blog.title}</li>
        </ol>
      </nav>

      {/* Header — single H1 */}
      <header className="mb-6">
        <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 leading-tight mb-4">{blog.title}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600">
          {blog.author && <span>By <strong className="font-medium text-gray-800">{blog.author}</strong></span>}
          {published && <time dateTime={new Date(published).toISOString()}>📅 {fmt(published)}</time>}
          {modified && modified !== published && (
            <time dateTime={new Date(modified).toISOString()}>Updated {fmt(modified)}</time>
          )}
          <span>{readMinutes} min read</span>
          {blog.category && <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs">{blog.category}</span>}
        </div>
      </header>

      {/* Featured image (LCP) */}
      {blog.image && (
        <figure className="my-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resizedImage(blog.image, 1200)}
            srcSet={resizedSrcSet(blog.image, [480, 768, 1200])}
            sizes="(min-width: 800px) 768px, 100vw"
            alt={blog.featuredImageAlt || blog.title}
            width={768}
            height={432}
            fetchPriority="high"
            className="w-full rounded-xl object-cover max-h-[420px] shadow"
          />
          {blog.featuredImageAlt && <figcaption className="sr-only">{blog.featuredImageAlt}</figcaption>}
        </figure>
      )}

      {/* Content (server-rendered HTML — fully crawlable) */}
      <div
        dangerouslySetInnerHTML={{ __html: sanitizeBlogHtml(blog.content) }}
        className="blog-content"
        style={{ lineHeight: 1.8, color: '#333', fontSize: '1.08rem' }}
      />

      {/* Author bio (E-E-A-T, trust for financial content) */}
      {blog.author && blog.authorBio && (
        <aside className="mt-10 p-5 rounded-xl bg-gray-50 border border-gray-100">
          <p className="text-sm font-semibold text-gray-800">About the author</p>
          <p className="text-sm text-gray-600 mt-1"><strong>{blog.author}</strong> — {blog.authorBio}</p>
        </aside>
      )}

      {/* Contextual links into the matching product cluster (topical internal linking) */}
      <section className="mt-10" aria-labelledby="explore-heading">
        <h2 id="explore-heading" className="text-xl font-bold text-gray-900 mb-4">Explore related loan options</h2>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {productLinks.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="block h-full p-4 rounded-xl border border-gray-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors">
                <span className="block font-semibold text-blue-700">{l.label}</span>
                <span className="block text-sm text-gray-600 mt-0.5">{l.description}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-gray-500">
          EzyLoan is a loan facilitator (DSA), not a lender. Interest rates, fees, eligibility and approval are decided by
          our partner banks and NBFCs. See our <Link href="/loan-disclosure" className="underline">loan disclosure</Link>.
        </p>
      </section>

      {/* CTA + internal links */}
      <div className="mt-10 p-6 rounded-xl bg-gradient-to-r from-blue-600 to-blue-400 text-white text-center">
        <p className="text-lg font-semibold mb-3">Ready to apply for a loan?</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/apply-now" className="px-5 py-2 bg-white text-blue-700 rounded-lg font-semibold hover:bg-blue-50">Apply Now</Link>
          <Link href="/emi-calculator" className="px-5 py-2 bg-blue-700/40 rounded-lg font-semibold hover:bg-blue-700/60">EMI Calculator</Link>
          <Link href="/contact" className="px-5 py-2 bg-blue-700/40 rounded-lg font-semibold hover:bg-blue-700/60">Contact Us</Link>
        </div>
      </div>

      {/* Share */}
      <div className="mt-8 pt-5 border-t border-gray-100 flex items-center gap-3 flex-wrap">
        <span className="text-sm text-gray-500">Share:</span>
        <a href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(blog.title)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer" className="px-4 py-2 rounded-md text-white text-sm font-medium" style={{ backgroundColor: '#1da1f2' }}>Twitter/X</a>
        <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer" className="px-4 py-2 rounded-md text-white text-sm font-medium" style={{ backgroundColor: '#0a66c2' }}>LinkedIn</a>
        <a href={`https://wa.me/?text=${encodeURIComponent(blog.title + ' ' + url)}`} target="_blank" rel="noopener noreferrer" className="px-4 py-2 rounded-md text-white text-sm font-medium" style={{ backgroundColor: '#25d366' }}>WhatsApp</a>
      </div>

      {/* Related blogs (published only) */}
      {related.length > 0 && (
        <section className="mt-12" aria-labelledby="related-heading">
          <h2 id="related-heading" className="text-xl font-bold text-gray-900 mb-4">Related articles</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {related.map((r) => (
              <Link key={r._id} href={`/blog/${r.slug}`} className="block bg-white rounded-xl border border-gray-100 overflow-hidden hover:shadow-md transition-shadow">
                {r.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={resizedImage(r.image, 600, 320)} alt={r.featuredImageAlt || r.title} width={300} height={160} loading="lazy" className="w-full h-32 object-cover" />
                )}
                <div className="p-3">
                  <h3 className="text-sm font-semibold text-gray-900 line-clamp-2">{r.title}</h3>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="mt-10 text-center">
        <Link href="/blogs" className="inline-block px-6 py-3 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">← View all articles</Link>
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        /* Article body. Tailwind's base reset strips list markers, heading sizes and
           margins, so every element the editor or AI writer can produce is styled here. */
        .blog-content { overflow-wrap: anywhere; }
        .blog-content > :first-child { margin-top: 0; }
        .blog-content h1, .blog-content h2, .blog-content h3, .blog-content h4 { color: #111827; line-height: 1.35; font-weight: 700; scroll-margin-top: 96px; }
        /* Demote any stray H1 in body content so the page keeps exactly one H1 (the title). */
        .blog-content h1, .blog-content h2 { font-size: 1.45rem; margin: 2em 0 0.7em; padding-top: 0.2em; }
        .blog-content h3 { font-size: 1.18rem; margin: 1.6em 0 0.5em; }
        .blog-content h4 { font-size: 1.05rem; margin: 1.4em 0 0.4em; }
        .blog-content p { margin: 1em 0; }
        .blog-content strong, .blog-content b { color: #111827; font-weight: 600; }
        .blog-content em, .blog-content i { font-style: italic; }
        .blog-content ul, .blog-content ol { margin: 1em 0; padding-left: 1.5rem; }
        .blog-content ul { list-style: disc; }
        .blog-content ol { list-style: decimal; }
        .blog-content ul ul { list-style: circle; margin: 0.4em 0; }
        .blog-content ol ol, .blog-content ul ol { list-style: lower-alpha; margin: 0.4em 0; }
        .blog-content li { margin: 0.45em 0; padding-left: 0.25rem; }
        .blog-content li::marker { color: #2064c8; }
        .blog-content li > p { margin: 0.25em 0; }
        .blog-content a { color: #2064c8; text-decoration: underline; text-underline-offset: 2px; }
        .blog-content a:hover { color: #174a96; }
        .blog-content img { max-width: 100%; height: auto; border-radius: 8px; margin: 1em 0; }
        .blog-content table { width: 100%; border-collapse: collapse; margin: 1.5em 0; display: block; overflow-x: auto; font-size: 0.95rem; }
        .blog-content th, .blog-content td { border: 1px solid #e5e7eb; padding: 8px 12px; text-align: left; vertical-align: top; }
        .blog-content th { background: #f1f5f9; color: #111827; font-weight: 600; }
        .blog-content tbody tr:nth-child(even) td { background: #f9fafb; }
        .blog-content blockquote { margin: 1.5em 0; padding: 12px 18px; border-left: 4px solid #2064c8; background: #f8fafc; color: #475569; font-style: italic; border-radius: 0 8px 8px 0; }
        .blog-content hr { margin: 2em 0; border: 0; border-top: 1px solid #e5e7eb; }
        .blog-content code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 0.9em; }
        .blog-content pre { background: #1e293b; color: #e2e8f0; padding: 16px; border-radius: 8px; overflow-x: auto; margin: 1.5em 0; }
        .blog-content pre code { background: transparent; padding: 0; }
        @media (max-width: 640px) {
          .blog-content h1, .blog-content h2 { font-size: 1.3rem; }
          .blog-content h3 { font-size: 1.1rem; }
          .blog-content ul, .blog-content ol { padding-left: 1.25rem; }
        }
      ` }} />
    </article>
  );
}
