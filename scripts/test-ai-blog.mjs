// Unit tests for the AI blog writer's pure parts (no DB, no network, no API
// calls): claims scanner, link enforcement, quality checks, de-duplication,
// topic-list invariants and model-output parsing.
// Run: npm run test:ai-blog
const { scanClaims } = await import('../lib/seo-automation/claims.ts');
const { enforceLinks, assessQuality, wordCount, mentionsKeyword } = await import('../lib/seo-automation/postprocess.ts');
const { findDuplicate } = await import('../lib/seo-automation/dedupe.ts');
const { BLOG_TOPICS, READY_TOPICS, SITE_PAGES, CATEGORY_IMAGES } = await import('../lib/seo-automation/topics.ts');
const { parseArticle, GeneratorError } = await import('../lib/seo-automation/generator.ts');
import { existsSync } from 'node:fs';

let passed = 0;
let failed = 0;
const ok = (name, cond, extra = '') => {
  cond ? passed++ : failed++;
  console.log(`  ${cond ? '✓' : '✗'} ${name}${cond || !extra ? '' : `\n      ${extra}`}`);
};
const rules = (text) => scanClaims(text).map((f) => f.rule);

console.log('Claims scanner — must flag');
const mustFlag = [
  ['Get your loan approved in 24 hours.', 'approval-time'],
  ['Loan disbursal within 2 days of applying.', 'approval-time'],
  ['We offer instant approval on car loans.', 'approval-time'],
  ['Same-day disbursal for salaried customers.', 'approval-time'],
  ['Guaranteed approval for everyone.', 'guarantee'],
  ['There is no rejection with EzyLoan.', 'guarantee'],
  ['Enjoy the lowest interest rates in Odisha.', 'superlative-rate'],
  ['Best rates guaranteed.', 'superlative-rate'],
  ['Zero processing fee this month.', 'zero-fee'],
  ['No hidden charges at all.', 'zero-fee'],
  ['Trusted by 10,000+ happy customers.', 'customer-count'],
  ['Over 5 lakh borrowers served.', 'customer-count'],
  ['Rated 4.8 stars by users.', 'rating'],
  ['No documents required for a top-up.', 'no-documents'],
  ['Minimal documentation needed.', 'no-documents'],
  ['EzyLoan is an RBI-registered company.', 'lender-status'],
  ['EzyLoan is a lender you can trust.', 'lender-status'],
  ['Borrow up to ₹25 lakh against your car.', 'loan-amount'],
  ['Get up to 90% of the car value as a loan.', 'ltv'],
  ['Rates start from 8.99% p.a.', 'rate-figure'],
  ['Some lenders charge 2% foreclosure.', 'rate-figure'],
  ['HDFC Bank offers this product.', 'lender-name'],
  ['Compare offers from Bajaj Finance and others.', 'lender-name'],
  ['The repayment tenure can go up to 84 months.', 'tenure-figure'],
  ['Choose a loan tenure of 7 years.', 'tenure-figure'],
];
for (const [text, rule] of mustFlag) ok(`"${text}" → ${rule}`, rules(text).includes(rule), `got: ${JSON.stringify(rules(text))}`);

console.log('Claims scanner — must NOT flag');
const mustPass = [
  'Interest rates range from 10% to 28% p.a. depending on the lender.',
  'The lender may charge a processing fee of up to 3% + GST.',
  'Tenure usually ranges from 12 to 60 months.',
  'Illustrative example: a ₹5 lakh loan at 12% p.a. for 48 months.',
  'Transfer the RC within 30 days of buying the car.',
  'Approval depends on the lender, your income and your credit history.',
  'Ask the lender for the Key Fact Statement before you sign.',
  'Check the hypothecation status on the Parivahan VAHAN portal.',
  'A car older than 8 years may be harder to finance, depending on the lender.',
  'EzyLoan does not charge an upfront fee.',
];
for (const text of mustPass) ok(`clean: "${text}"`, rules(text).length === 0, `got: ${JSON.stringify(scanClaims(text))}`);
ok('scans inside HTML', rules('<p>Fast <strong>approval in 24 hours</strong>.</p>').includes('approval-time'));

console.log('Link enforcement');
{
  const html = '<p>See <a href="/used-car-loan">used car loans</a>, <a href="https://www.ezyloan.co.in/emi-calculator/">EMI</a>, ' +
    '<a href="/blog/real-post">a real post</a>, <a href="/blog/made-up">invented</a>, <a href="https://hdfc.com">external</a>, ' +
    '<a href="javascript:alert(1)">x</a>, <a href="/blog/self">self</a>.</p>';
  const r = enforceLinks(html, ['real-post', 'self'], 'self');
  ok('keeps service page', r.kept.includes('/used-car-loan'));
  ok('normalises absolute own-domain link', r.kept.includes('/emi-calculator') && r.html.includes('href="/emi-calculator"'));
  ok('keeps existing blog link', r.kept.includes('/blog/real-post'));
  ok('unwraps invented blog link', !r.html.includes('/blog/made-up') && r.html.includes('invented'));
  ok('unwraps external link', !r.html.includes('hdfc.com') && r.html.includes('external'));
  ok('unwraps javascript: link', !/javascript:/i.test(r.html));
  ok('unwraps self link', !r.html.includes('/blog/self'));
  ok('reports removed links', r.removed.length === 4, JSON.stringify(r.removed));
}

console.log('Quality checks');
{
  const para = (n) => `<p>${'Used car loan eligibility depends on income, credit history and the car. '.repeat(n)}</p>`;
  const good = `${para(10)}<h2>Used car loan eligibility basics</h2>${para(20)}<h2>What lenders check</h2>${para(20)}` +
    `<h2>How to improve your chances</h2>${para(20)}<p>Read more on <a href="/used-car-loan">used car loans</a> and <a href="/emi-calculator">EMI</a>.</p>` +
    `<h2>Frequently asked questions</h2><h3>Q?</h3><p>A.</p>`;
  const q = assessQuality({ title: 'Used Car Loan Eligibility: What Lenders Check', html: good, keyword: 'used car loan eligibility',
    seoTitle: 'Used Car Loan Eligibility: What Lenders Look At', seoDescription: 'x'.repeat(140), ownerPages: ['/used-car-loan'], keptLinks: ['/used-car-loan', '/emi-calculator'] });
  ok('good article has no blocking problems', q.problems.length === 0, JSON.stringify(q.problems));
  ok('good article scores ≥ 90', q.score >= 90, `score ${q.score} ${JSON.stringify(q.warnings)}`);
  ok('word count', wordCount(good) > 700);

  const bad = assessQuality({ title: 'X', html: '<h1>Title</h1><p style="color:red">short</p>', keyword: 'used car loan eligibility',
    seoTitle: 'X', seoDescription: 'Y', ownerPages: ['/used-car-loan'], keptLinks: [] });
  ok('flags short body', bad.problems.some((p) => p.startsWith('Too short')));
  ok('flags <h1>', bad.problems.some((p) => p.includes('<h1>')));
  ok('flags inline style', bad.problems.some((p) => p.includes('Inline style')));
  ok('flags missing owner link', bad.problems.some((p) => p.includes('owner page')));
  ok('bad article capped at ≤ 40', bad.score <= 40);
  ok('keyword match is order-insensitive', mentionsKeyword('Eligibility for a used car loan', 'used car loan eligibility'));
}

console.log('De-duplication');
{
  const topic = { id: 2, keyword: 'used car loan eligibility', title: 'Used car loan eligibility' };
  ok('same topic id', findDuplicate(topic, 'x', [{ slug: 'a', aiTopicId: 2 }])?.reason === 'already generated from this topic');
  ok('same focus keyword', findDuplicate(topic, 'x', [{ slug: 'a', focusKeyword: 'Used Car Loan Eligibility' }])?.reason === 'same focus keyword');
  ok('near-identical title', !!findDuplicate(topic, 'x', [{ slug: 'a', title: 'Used Car Loans: Eligibility' }]));
  ok('same slug', findDuplicate(topic, 'used-car-loan-eligibility', [{ slug: 'used-car-loan-eligibility' }])?.reason === 'same slug');
  ok('different intent is not a duplicate', findDuplicate(topic, 'x', [{ slug: 'a', title: 'Documents for a used car loan', focusKeyword: 'documents for used car loan' }]) === null);
}

console.log('Topic list');
{
  const ids = BLOG_TOPICS.map((t) => t.id);
  ok('63 topics', BLOG_TOPICS.length === 63);
  ok('ids unique 1..63', new Set(ids).size === 63 && Math.min(...ids) === 1 && Math.max(...ids) === 63);
  const kws = BLOG_TOPICS.map((t) => t.keyword.toLowerCase());
  ok('primary keywords unique', new Set(kws).size === kws.length);
  const badOwner = BLOG_TOPICS.filter((t) => !t.ownerPages.every((p) => SITE_PAGES.includes(p)));
  ok('every owner page is an allowed site page', badOwner.length === 0, badOwner.map((t) => t.id).join(','));
  ok('ready topics exist', READY_TOPICS.length >= 40, `ready ${READY_TOPICS.length}`);
  ok('blocked topics have a reason', BLOG_TOPICS.filter((t) => t.status === 'blocked').every((t) => t.note));
  ok('conditional rows 48–63 are blocked', BLOG_TOPICS.filter((t) => t.id >= 48).every((t) => t.status === 'blocked'));
  const missingImg = Object.values(CATEGORY_IMAGES).filter((p) => !existsSync(`public${p}`));
  ok('category images exist in /public', missingImg.length === 0, missingImg.join(', '));
  const missingPages = SITE_PAGES.filter((p) => p !== '/' && !existsSync(`app${p}`));
  ok('every allowed site page exists in app/', missingPages.length === 0, missingPages.join(', '));
}

console.log('Model output parsing');
{
  const a = parseArticle(JSON.stringify({ title: ' T ', slug: 's', seoTitle: 'x', seoDescription: 'd', excerpt: 'e', featuredImageAlt: 'alt',
    secondaryKeywords: ['a', 5, 'b'], tags: ['t'], html: '<p>x</p>' }));
  ok('trims and filters', a.title === 'T' && a.secondaryKeywords.join() === 'a,b');
  let threw = null;
  try { parseArticle('not json'); } catch (e) { threw = e; }
  ok('invalid JSON → GeneratorError', threw instanceof GeneratorError && threw.kind === 'invalid_output');
  threw = null;
  try { parseArticle(JSON.stringify({ title: 'x' })); } catch (e) { threw = e; }
  ok('missing body → GeneratorError', threw instanceof GeneratorError);
}

console.log('FAQ schema extraction');
{
  const { extractFaqs } = await import('../lib/blogFaq.ts');
  const html = '<p>Intro</p><h2>Documents</h2><h3>Not a FAQ</h3><p>x</p>'
    + '<h2>Frequently asked questions</h2><h3>Can I &amp; my spouse apply?</h3><p>Yes, <strong>varies</strong> by lender.</p>'
    + '<h3>Is EzyLoan a lender?</h3><p>No.</p><ul><li>It is a facilitator.</li></ul>'
    + '<h2>Next steps</h2><h3>Ignored</h3><p>y</p>';
  const f = extractFaqs(html);
  ok('only the FAQ section, in order', f.length === 2 && f[0].question === 'Can I & my spouse apply?' && f[1].question === 'Is EzyLoan a lender?');
  ok('answers are plain text incl. lists', f[0].answer === 'Yes, varies by lender.' && f[1].answer === 'No. It is a facilitator.');
  ok('no FAQ heading → nothing', extractFaqs('<h2>About</h2><h3>Q?</h3><p>A</p>').length === 0);
}

console.log('Blog categories');
{
  const { normalizeBlogCategory, BLOG_CATEGORIES, categoryQuery } = await import('../lib/blogCategories.ts');
  ok('legacy slugs map to labels', normalizeBlogCategory('car-loan-topup') === 'Car Loan' && normalizeBlogCategory('Personal') === 'Personal Loan' && normalizeBlogCategory('commercial-vehicle') === 'Commercial Vehicle');
  ok('labels are stable', BLOG_CATEGORIES.every((c) => normalizeBlogCategory(c) === c));
  ok('AI topic categories are valid labels', Object.keys(CATEGORY_IMAGES).every((c) => BLOG_CATEGORIES.includes(c)));
  ok('query matches legacy values', categoryQuery('Car Loan').$in.some((r) => r.test('car-loan-topup')) && categoryQuery('Personal Loan').$in.some((r) => r.test('Personal')));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
