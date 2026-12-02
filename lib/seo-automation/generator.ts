// Claude call that writes one blog article as structured JSON.
//
// Server-only. The key is read from ANTHROPIC_API_KEY (already used by the
// chatbot); the model has its own variable so changing it never affects chat.
// The model gets no tools: it can only return text, which is then validated,
// link-checked, claims-scanned and sanitised before anything is saved.

import Anthropic from '@anthropic-ai/sdk';
import type { BlogTopic } from './topics';
import { SITE_PAGES } from './topics';

export const DEFAULT_SEO_MODEL = 'claude-opus-5-5';

export function seoModel(): string {
  return (process.env.SEO_ANTHROPIC_MODEL || DEFAULT_SEO_MODEL).trim();
}

export interface GeneratedArticle {
  title: string;
  slug: string;
  seoTitle: string;
  seoDescription: string;
  excerpt: string;
  featuredImageAlt: string;
  secondaryKeywords: string[];
  tags: string[];
  html: string;
}

export interface GenerateResult {
  article: GeneratedArticle;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

const ARTICLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'slug', 'seoTitle', 'seoDescription', 'excerpt', 'featuredImageAlt', 'secondaryKeywords', 'tags', 'html'],
  properties: {
    title: { type: 'string', description: 'Article H1, 40–70 characters, contains the primary keyword naturally.' },
    slug: { type: 'string', description: 'lowercase-hyphenated URL slug, 3–8 words, ascii only.' },
    seoTitle: { type: 'string', description: 'Title tag, 30–60 characters.' },
    seoDescription: { type: 'string', description: 'Meta description, 120–155 characters.' },
    excerpt: { type: 'string', description: 'One or two plain sentences for the blog listing, under 220 characters.' },
    featuredImageAlt: { type: 'string', description: 'Alt text for a generic car/finance illustration, under 120 characters.' },
    secondaryKeywords: { type: 'array', items: { type: 'string' }, description: '3–6 related search phrases used naturally in the text.' },
    tags: { type: 'array', items: { type: 'string' }, description: '3–6 short topic tags.' },
    html: { type: 'string', description: 'Article body as clean HTML (see rules).' },
  },
} as const;

// Stable system prompt (cached). Nothing per-request goes in here.
const SYSTEM_PROMPT = `You write blog articles for EzyLoan (www.ezyloan.co.in), a loan facilitator (DSA) based in Odisha, India. EzyLoan connects borrowers with partner banks and NBFCs. EzyLoan is NOT a lender: it does not lend, approve, reject or set rates. The lending partner decides every approval, amount, rate and fee.

Readers are ordinary Indian borrowers, many in Odisha, often comparing options on a phone. Write plain, specific, useful English (Indian usage: lakh, EMI, RC, NBFC). Be practical: steps, checklists, what to ask the lender, what to watch out for. No filler, no hype, no "In today's fast-paced world". Answer the reader's question in the first paragraph.

FINANCIAL CLAIMS — HARD RULES (a post that breaks one is rejected automatically):
- The ONLY figures you may state are the ones on EzyLoan's /loan-disclosure page: interest rates range from 10% to 28% p.a. depending on the lender and profile; processing fee up to 3% + GST charged by the lender; tenure 12 to 60 months; EzyLoan charges no upfront fee.
- Never promise or suggest approval times ("24 hours", "same day", "instant"), guaranteed or assured approval, "lowest/best rate", "no documents", "zero processing fee", maximum loan amounts, funding/LTV percentages, customer counts, ratings or awards.
- Never name a bank or NBFC. Say "the lender" or "banks and NBFCs".
- Never describe EzyLoan as a lender, NBFC or as RBI-registered/approved.
- Worked EMI examples are allowed only with rates inside 10–28% and tenure inside 12–60 months, and must be introduced with the word "illustrative" (e.g. "Illustrative example:"). Round numbers; say the actual EMI depends on the lender's offer.
- Rules that vary by lender (age limits, car age, CIBIL cut-offs, foreclosure charges) must be described as "varies by lender", without numbers.
- You may name official sources (RBI, Parivahan / VAHAN, the Odisha Transport Department, CIBIL / TransUnion) as places to check, but do not quote their fees, deadlines or rule numbers unless the topic note gives them.

STRUCTURE AND HTML:
- 900–1,500 words. Use the length the topic needs; do not pad.
- Use only these tags: <p>, <h2>, <h3>, <ul>, <ol>, <li>, <strong>, <em>, <a>, <table>, <thead>, <tbody>, <tr>, <th>, <td>, <blockquote>. No <h1> (the page title is the H1), no inline styles, no classes, no images, no scripts.
- Start with a <p> that contains the primary keyword naturally and answers the question.
- At least 4 <h2> sections. Put the primary keyword (or a close natural variant) in at least one <h2>.
- End with an <h2>Frequently asked questions</h2> section of 3–5 questions, each question in an <h3> followed by a <p> answer.
- Then a short closing <p> that suggests checking eligibility or using the EMI calculator, linking to the owner page. No pushy sales language.
- Internal links: use relative hrefs only, exactly as given in the allowed list (e.g. <a href="/used-car-loan">used car loan</a>, <a href="/blog/some-slug">descriptive anchor</a>). Link the owner page at least once with a descriptive anchor, and add 1–3 relevant links to existing articles. Never link anywhere else and never invent a URL. No external links.

STAY IN SCOPE: write only about the given topic and respect its scope note. If a related subject has its own article in the existing list, link to it instead of covering it in depth.`;

function userPrompt(topic: BlogTopic, posts: { slug: string; title: string }[]): string {
  const postList = posts.length
    ? posts.map((p) => `- /blog/${p.slug} — ${p.title}`).join('\n')
    : '- (none yet)';
  return [
    `Write the article for this planned topic.`,
    ``,
    `Working title: ${topic.title}`,
    `Primary keyword: ${topic.keyword}`,
    `Search intent: ${topic.intent}`,
    `Category: ${topic.category}`,
    `Owner page(s) to link: ${topic.ownerPages.join(', ')}`,
    topic.note ? `Scope note: ${topic.note}` : '',
    ``,
    `Allowed site pages:`,
    SITE_PAGES.map((p) => `- ${p}`).join('\n'),
    ``,
    `Existing published articles (allowed /blog/ links):`,
    postList,
  ]
    .filter((l) => l !== '')
    .join('\n');
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new GeneratorError('not_configured', 'ANTHROPIC_API_KEY is not set.');
  if (!client) client = new Anthropic({ apiKey: key, timeout: 10 * 60_000, maxRetries: 2 });
  return client;
}

export class GeneratorError extends Error {
  constructor(
    public kind: 'not_configured' | 'billing' | 'refusal' | 'truncated' | 'invalid_output' | 'api',
    message: string
  ) {
    super(message);
  }
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function strArr(v: unknown, maxItems: number, maxLen: number): string[] {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems) : [];
}

/** Validate the model's JSON. Structured outputs should guarantee the shape; this guards anyway. */
export function parseArticle(raw: string): GeneratedArticle {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new GeneratorError('invalid_output', 'Model output was not valid JSON.');
  }
  const a: GeneratedArticle = {
    title: str(data.title, 120),
    slug: str(data.slug, 96),
    seoTitle: str(data.seoTitle, 80),
    seoDescription: str(data.seoDescription, 200),
    excerpt: str(data.excerpt, 300),
    featuredImageAlt: str(data.featuredImageAlt, 160),
    secondaryKeywords: strArr(data.secondaryKeywords, 8, 80),
    tags: strArr(data.tags, 8, 40),
    html: typeof data.html === 'string' ? data.html : '',
  };
  if (!a.title || !a.html || !a.seoDescription || !a.excerpt) {
    throw new GeneratorError('invalid_output', 'Model output is missing title, body, excerpt or description.');
  }
  return a;
}

// Low balance has been reported both as 402 billing_error and as a 400
// invalid_request_error whose message mentions the credit balance.
function isLowCredit(e: InstanceType<typeof Anthropic.APIError>): boolean {
  const type = (e as { type?: string }).type ?? (e.error as { error?: { type?: string } } | undefined)?.error?.type;
  return type === 'billing_error' || (e.status === 400 && /credit balance/i.test(e.message));
}

export async function generateArticle(topic: BlogTopic, posts: { slug: string; title: string }[]): Promise<GenerateResult> {
  const anthropic = getClient();
  const model = seoModel();

  let message;
  try {
    const stream = anthropic.beta.messages.stream({
      model,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      // If the primary model declines (e.g. a safety-classifier false positive on
      // finance content), the API retries on this model inside the same call.
      fallbacks: [{ model: 'claude-opus-4-8' }],
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high', format: { type: 'json_schema', schema: ARTICLE_SCHEMA } },
      system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: userPrompt(topic, posts) }],
    });
    message = await stream.finalMessage();
  } catch (e) {
    // The SDK already retried 408/409/429/5xx/529 and connection errors (maxRetries: 2).
    if (e instanceof Anthropic.AuthenticationError) throw new GeneratorError('not_configured', 'Anthropic API key was rejected.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new GeneratorError('not_configured', 'This Anthropic API key is not allowed to use the configured model.');
    if (e instanceof Anthropic.APIError && (e.status === 402 || isLowCredit(e))) {
      throw new GeneratorError('billing', 'Anthropic account is out of credit. Add credit in the Claude Console (Billing), then try again.');
    }
    if (e instanceof Anthropic.NotFoundError) throw new GeneratorError('not_configured', `Model "${model}" was not found. Check SEO_ANTHROPIC_MODEL.`);
    if (e instanceof Anthropic.RateLimitError) throw new GeneratorError('api', 'Anthropic rate limit reached; will retry next run.');
    if (e instanceof Anthropic.APIError) throw new GeneratorError('api', `Anthropic API error ${e.status ?? ''}: ${e.message}`.slice(0, 300));
    throw new GeneratorError('api', `Anthropic request failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
  }

  if (message.stop_reason === 'refusal') throw new GeneratorError('refusal', 'Model declined this topic.');
  if (message.stop_reason === 'max_tokens') throw new GeneratorError('truncated', 'Output hit the token limit.');

  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');

  const usage = message.usage;
  return {
    article: parseArticle(text),
    model: message.model || model,
    inputTokens: (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0),
    outputTokens: usage.output_tokens || 0,
  };
}
