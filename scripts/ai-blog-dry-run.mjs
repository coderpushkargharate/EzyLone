// Write ONE article with Claude and run every check on it, WITHOUT touching
// the database. Use it to see real output before switching the schedule on.
// Costs one Claude call (roughly $0.30 on Opus 5.5).
//
//   node --env-file=.env.local --import ./scripts/lib/register-ts.mjs scripts/ai-blog-dry-run.mjs [topicId]
//
// Writes the article HTML to ai-blog-dry-run-<id>.html in the OS temp folder.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { BLOG_TOPICS } = await import('../lib/seo-automation/topics.ts');
const { generateArticle } = await import('../lib/seo-automation/generator.ts');
const { enforceLinks, assessQuality, wordCount } = await import('../lib/seo-automation/postprocess.ts');
const { scanClaims } = await import('../lib/seo-automation/claims.ts');

const id = Number(process.argv[2] || 2);
const topic = BLOG_TOPICS.find((t) => t.id === id);
if (!topic) { console.error(`No topic #${id}`); process.exit(2); }
if (topic.status !== 'ready') { console.error(`Topic #${id} is blocked: ${topic.note}`); process.exit(2); }
if (!process.env.ANTHROPIC_API_KEY) { console.error('ANTHROPIC_API_KEY is not set.'); process.exit(2); }

console.log(`Writing topic #${topic.id}: ${topic.title} …`);
const started = Date.now();
const res = await generateArticle(topic, []);
const a = res.article;
const links = enforceLinks(a.html, [], a.slug);
const q = assessQuality({ title: a.title, html: links.html, keyword: topic.keyword, seoTitle: a.seoTitle, seoDescription: a.seoDescription, ownerPages: topic.ownerPages, keptLinks: links.kept });
const flags = scanClaims([a.title, a.excerpt, a.seoTitle, a.seoDescription, links.html].join('\n'));

const out = path.join(tmpdir(), `ai-blog-dry-run-${topic.id}.html`);
writeFileSync(out, `<h1>${a.title}</h1>\n${links.html}`);

console.log(`
Model:        ${res.model}  (${Math.round((Date.now() - started) / 1000)} s, ${res.inputTokens} in / ${res.outputTokens} out tokens)
Title:        ${a.title}
Slug:         ${a.slug}
SEO title:    ${a.seoTitle} (${a.seoTitle.length})
Description:  ${a.seoDescription} (${a.seoDescription.length})
Words:        ${wordCount(links.html)}
Links kept:   ${links.kept.join(', ') || '—'}
Links removed:${links.removed.length ? ' ' + links.removed.join(', ') : ' —'}
Quality:      ${q.score}/100
Problems:     ${q.problems.join(' | ') || 'none'}
Warnings:     ${q.warnings.join(' | ') || 'none'}
Claim flags:  ${flags.length ? '\n' + flags.map((f) => `  - ${f.label}: "${f.excerpt}"`).join('\n') : 'none'}
HTML written: ${out}`);
