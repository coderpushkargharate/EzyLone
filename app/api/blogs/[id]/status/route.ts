import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { Blog, BlogStatus, BLOG_STATUSES } from '@/lib/models/Blog';
import { isValidObjectId } from 'mongoose';
import { audit } from '@/lib/audit';
import { requireAuth, forbidden } from '@/lib/auth';
import { canTransition, isPublicStatus } from '@/lib/blog';
import { checkPublishable, revalidateBlogSurfaces, SCHEDULE_MIN_LEAD_MS, SCHEDULE_MAX_LEAD_MS } from '@/lib/blogPublish';
import { plainText } from '@/lib/blogHtml';

// Employees can only submit a post for review or pull it back to draft.
// Publishing, rejecting, archiving and un-publishing are admin decisions.
const EMPLOYEE_TARGETS: BlogStatus[] = ['pending', 'draft'];

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/blogs/:id/status — change publishing status (Blog Manager access;
// approval actions are admin-only).
// Body: { status: BlogStatus, rejectionReason?: string, claimsReviewed?: boolean,
//         scheduleAt?: ISO time (admin; with status 'published' = approve now, go live later) }
// The workflow (draft → pending → published / rejected / archived) is enforced
// server-side; the client status is never trusted. Publishing runs the SEO
// checklist and refuses if there are critical errors.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const gate = await requireAuth(req, { permission: 'blogs' });
  if ('error' in gate) return gate.error;
  const isAdminUser = gate.auth.role === 'admin';
  if (!isValidObjectId(params.id)) return NextResponse.json({ message: 'Blog not found' }, { status: 404 });

  try {
    const { status, rejectionReason, claimsReviewed, scheduleAt } = (await req.json()) as {
      status: BlogStatus;
      rejectionReason?: string;
      claimsReviewed?: boolean;
      scheduleAt?: string | null;
    };

    if (!status || !BLOG_STATUSES.includes(status)) {
      return NextResponse.json({ message: 'Invalid target status' }, { status: 400 });
    }

    await connectDB();
    const blog = await Blog.findById(params.id);
    if (!blog) return NextResponse.json({ message: 'Blog not found' }, { status: 404 });

    // Legacy docs (no status) behave like 'published' for transition purposes.
    const from: BlogStatus = (blog.status as BlogStatus) || 'published';
    if (!isAdminUser && (!EMPLOYEE_TARGETS.includes(status) || isPublicStatus(blog.status))) {
      return forbidden();
    }
    if (!canTransition(from, status)) {
      return NextResponse.json(
        { message: `Cannot change status from "${from}" to "${status}".` },
        { status: 400 }
      );
    }

    // Optional scheduled go-live (admin only, publish only). The post is
    // approved now — every check below runs now — and stays 'pending' until
    // the worker publishes it, re-running the same checks at that moment.
    let publishAt: Date | null = null;
    if (scheduleAt !== undefined && scheduleAt !== null && scheduleAt !== '') {
      if (status !== 'published' || !isAdminUser) {
        return NextResponse.json({ message: 'Only an admin can schedule a post, and only for publishing.' }, { status: 400 });
      }
      const t = new Date(String(scheduleAt));
      const lead = t.getTime() - Date.now();
      if (Number.isNaN(t.getTime()) || lead < SCHEDULE_MIN_LEAD_MS || lead > SCHEDULE_MAX_LEAD_MS) {
        return NextResponse.json({ message: 'Pick a time at least 5 minutes from now and within 90 days.' }, { status: 400 });
      }
      if (from !== 'draft' && from !== 'pending') {
        return NextResponse.json({ message: 'Only a draft or a post in review can be scheduled.' }, { status: 400 });
      }
      publishAt = t;
    }

    // Publishing gate: block on critical SEO/quality errors.
    if (status === 'published') {
      const check = checkPublishable(blog);
      if (check.seoErrors.length > 0) {
        return NextResponse.json(
          { message: 'Cannot publish: fix the SEO/quality errors first.', errors: check.seoErrors },
          { status: 422 }
        );
      }

      // AI-written posts: the current text is re-scanned for financial claims
      // that need management approval, and the publishing admin must confirm
      // they have read it. (Human-written posts keep the existing behaviour.)
      if (blog.origin === 'ai') {
        if (blog.ai) blog.ai.claimFlags = check.claimFlags;
        if (check.claimFlags.length > 0) {
          await blog.save();
          return NextResponse.json(
            {
              message: 'Cannot publish: this AI-written post contains claims that need management approval. Edit these sentences first.',
              errors: check.claimFlags.map((f) => `${f.label}: "${f.excerpt}"`),
            },
            { status: 422 }
          );
        }
        if (claimsReviewed !== true) {
          return NextResponse.json(
            { message: 'Confirm that you have read this AI-written post before publishing.', needsReviewConfirmation: true },
            { status: 422 }
          );
        }
        blog.claimsReview = { reviewedBy: gate.auth.username, reviewedAt: new Date() };
      }
    }

    if (publishAt) {
      blog.status = 'pending';
      blog.rejectionReason = undefined;
      blog.schedule = { publishAt, by: gate.auth.username, setAt: new Date() };
      await blog.save();
      await audit(gate.auth, 'blog_schedule', blog.slug, { from, publishAt: publishAt.toISOString(), ...(blog.origin === 'ai' ? { origin: 'ai' } : {}) }, req);
      return NextResponse.json({ message: `Scheduled for ${publishAt.toISOString()}`, blog });
    }
    // Any other status change cancels a pending schedule.
    if (blog.schedule?.publishAt) blog.schedule = undefined;

    if (status === 'rejected') {
      blog.rejectionReason = plainText(rejectionReason, 500) || 'No reason provided';
    } else {
      blog.rejectionReason = undefined;
    }

    if (status === 'published') {
      if (!blog.publishedAt) blog.publishedAt = new Date(); // set ONCE on first publish
      blog.modifiedAt = new Date();
    }

    blog.status = status;
    await blog.save();

    // Refresh public surfaces immediately (listing, detail, sitemap, related lists).
    revalidateBlogSurfaces(blog.slug, status === 'published' || from === 'published');

    await audit(gate.auth, 'blog_status', blog.slug, { from, to: status, ...(blog.origin === 'ai' ? { origin: 'ai' } : {}) }, req);
    return NextResponse.json({ message: `Blog ${status}`, blog });
  } catch (error) {
    console.error('Blog status error:', error);
    return NextResponse.json({ message: 'Failed to update status' }, { status: 500 });
  }
}
