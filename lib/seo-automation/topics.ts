// Topic queue for the AI blog writer.
//
// Source: docs/BLOG-105-CONTENT-STRATEGY.md §7 ("The 63 distinct articles").
// Primary keywords there are unique across the plan and the 42 posts that
// existed on 28 Nov 2026, so each topic targets one search intent with one
// owner page (no cannibalisation).
//
// Only rows 1–47 are listed as `ready`. Rows 48–63 are conditional in the plan
// (they need a management decision, a verified local/policy source or a CA
// review), so they are kept here as `blocked` with the reason and the writer
// never picks them. Flip a row to `ready` only after that input exists.

export type TopicStatus = 'ready' | 'blocked';

export interface BlogTopic {
  id: number; // row number in §7 — stable, used to record which topic a draft came from
  title: string; // working title; Claude writes the final one
  keyword: string; // primary keyword (unique)
  intent: 'informational' | 'commercial' | 'transactional' | 'local';
  ownerPages: string[]; // service page(s) the article must link to
  category: 'Car Loan' | 'Commercial Vehicle' | 'Loan Basics' | 'Personal Loan' | 'Property Loans';
  batch: 1 | 2 | 3 | 4;
  status: TopicStatus;
  note?: string; // scope boundary or why it is blocked
}

const CAR = 'Car Loan' as const;
const CV = 'Commercial Vehicle' as const;
const BASICS = 'Loan Basics' as const;
const PL = 'Personal Loan' as const;
const PROP = 'Property Loans' as const;

export const BLOG_TOPICS: BlogTopic[] = [
  // ── Batch 1 ──────────────────────────────────────────────────────────────
  { id: 1, title: 'How to apply for a used car loan', keyword: 'how to apply for used car loan', intent: 'transactional', ownerPages: ['/used-car-loan'], category: CAR, batch: 1, status: 'ready', note: 'Steps only. Link to the eligibility and documents articles instead of repeating their lists.' },
  { id: 2, title: 'Used car loan eligibility', keyword: 'used car loan eligibility', intent: 'informational', ownerPages: ['/used-car-loan'], category: CAR, batch: 1, status: 'ready', note: 'Who qualifies and what lenders look at. Not the application steps.' },
  { id: 3, title: 'Documents for a used car loan', keyword: 'documents for used car loan', intent: 'informational', ownerPages: ['/used-car-loan'], category: CAR, batch: 1, status: 'ready', note: 'Borrower and car documents. RTO transfer steps belong to the Odisha documentation article.' },
  { id: 4, title: 'Used car loan interest rates and EMI', keyword: 'used car loan interest rate and EMI', intent: 'informational', ownerPages: ['/used-car-loan', '/emi-calculator'], category: CAR, batch: 1, status: 'ready', note: 'Explain what drives the rate. Use only the 10–28% p.a. range from /loan-disclosure; label every EMI example illustrative.' },
  { id: 5, title: 'Used car loan vs personal loan', keyword: 'used car loan vs personal loan', intent: 'commercial', ownerPages: ['/used-car-loan', '/personal-loan'], category: CAR, batch: 1, status: 'ready', note: 'The decision is how to fund BUYING a car.' },
  { id: 6, title: 'How to apply for a car loan top-up', keyword: 'how to apply car loan top up', intent: 'transactional', ownerPages: ['/car-loan-topup'], category: CAR, batch: 1, status: 'ready' },
  { id: 7, title: 'Car loan top-up EMI', keyword: 'car loan top up EMI', intent: 'informational', ownerPages: ['/car-loan-topup', '/emi-calculator'], category: CAR, batch: 1, status: 'ready', note: 'Label EMI examples illustrative.' },
  { id: 8, title: 'Car loan balance transfer process', keyword: 'car loan balance transfer process', intent: 'transactional', ownerPages: ['/car-loan-balance-transfer'], category: CAR, batch: 1, status: 'ready' },
  { id: 9, title: 'Balance transfer vs refinancing a car loan', keyword: 'balance transfer vs refinance car loan', intent: 'informational', ownerPages: ['/car-loan-balance-transfer', '/car-loan-refinance'], category: CAR, batch: 1, status: 'ready' },
  { id: 10, title: 'Car loan foreclosure statement explained', keyword: 'car loan foreclosure letter', intent: 'informational', ownerPages: ['/car-loan-balance-transfer'], category: CAR, batch: 1, status: 'ready' },
  { id: 11, title: 'Car valuation and loan-to-value', keyword: 'car valuation for loan', intent: 'informational', ownerPages: ['/car-loan-refinance'], category: CAR, batch: 1, status: 'ready', note: 'No specific LTV percentage — it is lender-decided.' },
  { id: 12, title: 'Loan against car vs personal loan', keyword: 'loan against car vs personal loan', intent: 'commercial', ownerPages: ['/car-loan-refinance', '/personal-loan'], category: CAR, batch: 1, status: 'ready', note: 'The decision is borrowing against a car you already OWN.' },
  { id: 13, title: 'Loan against car: eligibility, documents and process', keyword: 'loan against car eligibility and documents', intent: 'transactional', ownerPages: ['/car-loan-refinance'], category: CAR, batch: 1, status: 'ready' },
  { id: 14, title: 'Key Fact Statement: how to compare loan offers', keyword: 'how to compare loan offers KFS', intent: 'commercial', ownerPages: ['/loan-disclosure', '/emi-calculator'], category: BASICS, batch: 1, status: 'ready', note: 'Hub article: how to read any offer (KFS, APR, fees). Cite the RBI Key Fact Statement directions by name only.' },
  { id: 15, title: 'Flat vs reducing interest rate on a car loan', keyword: 'flat vs reducing interest rate car loan', intent: 'informational', ownerPages: ['/car-loan', '/emi-calculator'], category: BASICS, batch: 1, status: 'ready', note: 'Label worked examples illustrative.' },

  // ── Batch 2 ──────────────────────────────────────────────────────────────
  { id: 16, title: 'Second-hand car finance options', keyword: 'second hand car finance options', intent: 'commercial', ownerPages: ['/used-car-loan'], category: CAR, batch: 2, status: 'ready' },
  { id: 17, title: 'Comparing used car loan offers', keyword: 'compare used car loan offers', intent: 'commercial', ownerPages: ['/used-car-loan'], category: CAR, batch: 2, status: 'ready', note: 'Only factors specific to used cars (car age, valuation). Link to the KFS hub for general offer comparison.' },
  { id: 18, title: 'Used car loan mistakes and tips', keyword: 'used car loan mistakes', intent: 'informational', ownerPages: ['/used-car-loan'], category: CAR, batch: 2, status: 'ready' },
  { id: 19, title: 'Why a car loan top-up gets rejected', keyword: 'car loan top up rejected reasons', intent: 'informational', ownerPages: ['/car-loan-topup'], category: CAR, batch: 2, status: 'ready', note: 'Top-up-specific factors only.' },
  { id: 20, title: 'Comparing car loan balance transfer offers', keyword: 'compare car loan balance transfer offers', intent: 'commercial', ownerPages: ['/car-loan-balance-transfer'], category: CAR, batch: 2, status: 'ready', note: 'Only BT-specific factors (tenure reset, foreclosure cost). Link to the KFS hub.' },
  { id: 21, title: 'Car loan balance transfer mistakes', keyword: 'car loan balance transfer mistakes', intent: 'informational', ownerPages: ['/car-loan-balance-transfer'], category: CAR, batch: 2, status: 'ready' },
  { id: 22, title: 'Loan against car: risks and mistakes', keyword: 'loan against car risks', intent: 'informational', ownerPages: ['/car-loan-refinance'], category: CAR, batch: 2, status: 'ready' },
  { id: 23, title: 'Ownership and RC when borrowing against a car', keyword: 'loan against car ownership RC', intent: 'informational', ownerPages: ['/car-loan-refinance'], category: CAR, batch: 2, status: 'ready' },
  { id: 24, title: 'Commercial vehicle loan eligibility and documents', keyword: 'commercial vehicle loan eligibility', intent: 'informational', ownerPages: ['/commercial-vehicle-loan'], category: CV, batch: 2, status: 'ready' },
  { id: 25, title: 'Commercial vehicle loan EMI planning', keyword: 'commercial vehicle loan EMI', intent: 'informational', ownerPages: ['/commercial-vehicle-loan', '/emi-calculator'], category: CV, batch: 2, status: 'ready', note: 'Label EMI examples illustrative.' },
  { id: 26, title: 'Loan tenure explained', keyword: 'loan tenure explained', intent: 'informational', ownerPages: ['/emi-calculator'], category: BASICS, batch: 2, status: 'ready', note: 'Use only the 12–60 month range from /loan-disclosure.' },
  { id: 27, title: 'Managing loan repayments', keyword: 'loan repayment planning', intent: 'informational', ownerPages: ['/emi-calculator'], category: BASICS, batch: 2, status: 'ready', note: 'During the loan: NACH, prepayment, budgeting. Not missed EMIs.' },
  { id: 28, title: 'Loan fees and charges explained', keyword: 'loan processing fee explained', intent: 'informational', ownerPages: ['/loan-disclosure'], category: BASICS, batch: 2, status: 'ready', note: 'Only "up to 3% + GST" processing fee and "no upfront fee from EzyLoan" from /loan-disclosure.' },
  { id: 29, title: 'Vehicle loan documentation in Odisha', keyword: 'vehicle loan documents Odisha RTO', intent: 'local', ownerPages: ['/car-loan', '/commercial-vehicle-loan'], category: CAR, batch: 2, status: 'ready', note: 'RTO forms 29/30/34/35 by name. No fees, timelines or office addresses (need a verified source).' },
  { id: 30, title: 'Car loan with no credit history', keyword: 'car loan with no credit history', intent: 'informational', ownerPages: ['/car-loan', '/used-car-loan'], category: CAR, batch: 2, status: 'ready' },

  // ── Batch 3 ──────────────────────────────────────────────────────────────
  { id: 31, title: 'Goods carrier and small commercial vehicle loans', keyword: 'goods vehicle loan', intent: 'informational', ownerPages: ['/commercial-vehicle-loan'], category: CV, batch: 3, status: 'blocked', note: 'Needs management to confirm which vehicle types partners finance.' },
  { id: 32, title: 'Financing fleet expansion', keyword: 'fleet expansion loan', intent: 'commercial', ownerPages: ['/commercial-vehicle-loan'], category: CV, batch: 3, status: 'ready' },
  { id: 33, title: 'Comparing commercial vehicle loan offers', keyword: 'compare commercial vehicle loan', intent: 'commercial', ownerPages: ['/commercial-vehicle-loan'], category: CV, batch: 3, status: 'ready', note: 'Only CV-specific factors (vehicle life, permits). Link to the KFS hub.' },
  { id: 34, title: 'Personal loan for self-employed borrowers', keyword: 'personal loan for self employed', intent: 'informational', ownerPages: ['/personal-loan'], category: PL, batch: 3, status: 'ready' },
  { id: 35, title: 'Personal loan prepayment and foreclosure', keyword: 'personal loan foreclosure', intent: 'informational', ownerPages: ['/personal-loan'], category: PL, batch: 3, status: 'ready', note: 'No specific foreclosure charge — it is lender-decided.' },
  { id: 36, title: 'Loan against property: residential vs commercial', keyword: 'loan against commercial property', intent: 'informational', ownerPages: ['/property-loan'], category: PROP, batch: 3, status: 'ready' },
  { id: 37, title: 'Property valuation for a loan against property', keyword: 'property valuation for loan', intent: 'informational', ownerPages: ['/property-loan'], category: PROP, batch: 3, status: 'ready' },
  { id: 38, title: 'Why lenders ask for each document (including KYC)', keyword: 'loan documents explained', intent: 'informational', ownerPages: ['/loan-disclosure'], category: BASICS, batch: 3, status: 'ready' },
  { id: 39, title: 'Before you borrow: an affordability checklist', keyword: 'responsible borrowing checklist', intent: 'informational', ownerPages: ['/emi-calculator'], category: BASICS, batch: 3, status: 'ready', note: 'Before borrowing only.' },
  { id: 40, title: 'Car loan for senior citizens', keyword: 'car loan for senior citizens', intent: 'informational', ownerPages: ['/car-loan', '/used-car-loan'], category: CAR, batch: 3, status: 'ready', note: 'No specific age limits — they are lender-decided.' },
  { id: 41, title: "Check a used car's hypothecation before buying", keyword: 'check hypothecation status vahan', intent: 'informational', ownerPages: ['/used-car-loan'], category: CAR, batch: 3, status: 'ready', note: 'Before buying only. Name Parivahan/Vahan as the official source.' },
  { id: 42, title: 'Missed a car loan EMI? What happens next', keyword: 'missed car loan EMI', intent: 'informational', ownerPages: ['/car-loan'], category: CAR, batch: 3, status: 'ready', note: 'After a missed payment: charges, credit score, fair recovery practice. No specific penalty amounts.' },
  { id: 43, title: 'Selling a car with an outstanding loan', keyword: 'sell car with outstanding loan', intent: 'informational', ownerPages: ['/car-loan'], category: CAR, batch: 3, status: 'ready' },
  { id: 44, title: 'Car insurance and your car loan', keyword: 'car insurance hypothecation', intent: 'informational', ownerPages: ['/car-loan'], category: CAR, batch: 3, status: 'ready' },
  { id: 45, title: 'Car loan rejected: what to do next', keyword: 'car loan rejected what to do', intent: 'informational', ownerPages: ['/car-loan', '/used-car-loan'], category: CAR, batch: 3, status: 'ready', note: 'After a rejection only.' },

  // ── Batch 4 ──────────────────────────────────────────────────────────────
  { id: 46, title: 'Pre-approved loan offers explained', keyword: 'pre approved loan offer meaning', intent: 'informational', ownerPages: ['/loan-disclosure'], category: BASICS, batch: 4, status: 'ready', note: 'Explain that pre-approved is not final approval.' },
  { id: 47, title: 'Car loan vs car lease or subscription', keyword: 'car loan vs car lease', intent: 'commercial', ownerPages: ['/car-loan'], category: CAR, batch: 4, status: 'ready' },
  { id: 48, title: 'Is 100% car financing a good idea?', keyword: '100 percent car finance', intent: 'informational', ownerPages: ['/car-loan'], category: CAR, batch: 4, status: 'blocked', note: 'Claim R6 (100% funding) is unverified.' },
  { id: 49, title: 'Road tax and on-road price in Odisha', keyword: 'car road tax Odisha', intent: 'local', ownerPages: ['/car-loan'], category: CAR, batch: 4, status: 'blocked', note: 'Needs a verified Odisha Transport Department source.' },
  { id: 50, title: 'Electric car loans in Odisha', keyword: 'electric car loan Odisha', intent: 'local', ownerPages: ['/car-loan'], category: CAR, batch: 4, status: 'blocked', note: 'Needs the current Odisha EV policy verified.' },
  { id: 51, title: 'Vehicle loans for business use: tax', keyword: 'car loan tax benefit business', intent: 'informational', ownerPages: ['/commercial-vehicle-loan'], category: CV, batch: 4, status: 'blocked', note: 'Needs CA review.' },
  { id: 52, title: 'Personal loan balance transfer', keyword: 'personal loan balance transfer', intent: 'commercial', ownerPages: ['/personal-loan'], category: PL, batch: 4, status: 'blocked', note: 'Product not confirmed.' },
  { id: 53, title: 'Personal loan top-up', keyword: 'personal loan top up', intent: 'commercial', ownerPages: ['/personal-loan'], category: PL, batch: 4, status: 'blocked', note: 'Product not confirmed.' },
  { id: 54, title: 'Commercial vehicle loan balance transfer', keyword: 'commercial vehicle loan balance transfer', intent: 'commercial', ownerPages: ['/commercial-vehicle-loan'], category: CV, batch: 4, status: 'blocked', note: 'Product not confirmed.' },
  { id: 55, title: 'Business loan eligibility and documents', keyword: 'business loan eligibility', intent: 'informational', ownerPages: ['/property-loan'], category: BASICS, batch: 4, status: 'blocked', note: 'Business loan not confirmed as a product.' },
  { id: 56, title: 'Unsecured business loan vs loan against property', keyword: 'business loan vs loan against property', intent: 'commercial', ownerPages: ['/property-loan'], category: PROP, batch: 4, status: 'blocked', note: 'Business loan not confirmed as a product.' },
  { id: 57, title: 'Loan against property balance transfer and top-up', keyword: 'loan against property balance transfer', intent: 'commercial', ownerPages: ['/property-loan'], category: PROP, batch: 4, status: 'blocked', note: 'Product not confirmed.' },
  { id: 58, title: 'Home loan vs loan against property', keyword: 'home loan vs loan against property', intent: 'commercial', ownerPages: ['/property-loan'], category: PROP, batch: 4, status: 'blocked', note: 'Home loan is not offered; needs a decision on framing.' },
  { id: 59, title: 'Used car finance guide: Bhubaneswar', keyword: 'used car finance guide Bhubaneswar', intent: 'local', ownerPages: ['/used-car-loan'], category: CAR, batch: 4, status: 'blocked', note: 'Needs verified local facts (no city-swap pages).' },
  { id: 60, title: 'Used car finance guide: Cuttack', keyword: 'used car finance guide Cuttack', intent: 'local', ownerPages: ['/used-car-loan'], category: CAR, batch: 4, status: 'blocked', note: 'Needs verified local facts (no city-swap pages).' },
  { id: 61, title: 'Car finance guide: Puri', keyword: 'car finance guide Puri', intent: 'local', ownerPages: ['/car-loan'], category: CAR, batch: 4, status: 'blocked', note: 'Needs verified local facts (no city-swap pages).' },
  { id: 62, title: 'Car finance guide: Rourkela', keyword: 'car finance guide Rourkela', intent: 'local', ownerPages: ['/car-loan'], category: CAR, batch: 4, status: 'blocked', note: 'Needs verified local facts (no city-swap pages).' },
  { id: 63, title: 'Commercial vehicle permits in Odisha', keyword: 'commercial vehicle permits Odisha', intent: 'local', ownerPages: ['/commercial-vehicle-loan'], category: CV, batch: 4, status: 'blocked', note: 'Needs verified Odisha permit rules.' },
];

/** Pages an AI article may link to. Anything else is unlinked by the post-processor. */
export const SITE_PAGES = [
  '/', '/about', '/apply-now', '/blogs', '/car-loan', '/car-loan-balance-transfer', '/car-loan-refinance',
  '/car-loan-topup', '/commercial-vehicle-loan', '/contact', '/emi-calculator', '/faq',
  '/lending-partners', '/loan-disclosure', '/personal-loan', '/property-loan', '/used-car-loan',
];

/** Featured image per category — existing licence-clear EzyLoan artwork in /public. */
export const CATEGORY_IMAGES: Record<BlogTopic['category'], string> = {
  'Car Loan': '/homebanners/usedcar.webp',
  'Commercial Vehicle': '/homebanners/618797752_122285828318199270_8453964291894126689_n.webp',
  'Loan Basics': '/homebanners/usedcarrefrance.webp',
  'Personal Loan': '/homebanners/image.webp',
  'Property Loans': '/homebanners/634044681_122289263786199270_3408391623228588228_n.webp',
};

export const READY_TOPICS = BLOG_TOPICS.filter((t) => t.status === 'ready');
