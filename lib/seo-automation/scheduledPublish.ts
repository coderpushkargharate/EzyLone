// Publishes blog posts an admin scheduled (see app/api/blogs/[id]/status).
// Runs from the background worker about once a minute. Every publish check
// runs again at go-live; a post that fails one is NOT published — its
// schedule is cancelled and the reason is shown in Blog Manager.

import { connectDB } from '@/lib/db';
import { Blog } from '@/lib/models/Blog';
import { checkPublishable, revalidateBlogSurfaces } from '@/lib/blogPublish';

export async function publishDueScheduledBlogs(limit = 10): Promise<{ published: string[]; cancelled: string[] }> {
  await connectDB();
  const published: string[] = [];
  const cancelled: string[] = [];
  const due = await Blog.find({ status: 'pending', 'schedule.publishAt': { $lte: new Date() } })
    .sort({ 'schedule.publishAt': 1 })
    .limit(limit);

  for (const blog of due) {
    const check = checkPublishable(blog);
    const problems = [
      ...check.seoErrors,
      ...check.claimFlags.map((f) => `${f.label}: "${f.excerpt}"`),
    ];
    // An AI post must still carry the admin's "I have read it" from scheduling.
    if (blog.origin === 'ai' && !blog.claimsReview?.reviewedBy) problems.push('No admin review recorded.');

    if (problems.length) {
      // Conditional update: only touch it if nobody changed it meanwhile.
      await Blog.updateOne(
        { _id: blog._id, status: 'pending', 'schedule.publishAt': blog.schedule?.publishAt },
        {
          $unset: { 'schedule.publishAt': 1 },
          $set: {
            'schedule.error': `Not published at the scheduled time: ${problems.join(' | ')}`.slice(0, 1000),
            ...(blog.origin === 'ai' ? { 'ai.claimFlags': check.claimFlags } : {}),
          },
        }
      );
      cancelled.push(blog.slug);
      continue;
    }

    const now = new Date();
    const r = await Blog.updateOne(
      { _id: blog._id, status: 'pending', 'schedule.publishAt': blog.schedule?.publishAt },
      {
        $set: { status: 'published', publishedAt: blog.publishedAt || now, modifiedAt: now },
        $unset: { schedule: 1, rejectionReason: 1 },
      }
    );
    if (r.modifiedCount) {
      published.push(blog.slug);
      revalidateBlogSurfaces(blog.slug, true);
    }
  }
  return { published, cancelled };
}
