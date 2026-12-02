// Financial-claims scanner for AI-written blog posts.
//
// EzyLoan is a loan facilitator (DSA), not a lender. Management's rule (see
// docs/CLAIMS_REVIEW.md) is that no rate, fee, approval time, amount, rating,
// customer count or lender name may be published unless it is already on
// /loan-disclosure. The only approved figures are:
//   interest 10–28% p.a. · processing fee up to 3% + GST · tenure 12–60 months
//   · no upfront fee charged by EzyLoan.
//
// This scan is deliberately strict. A flagged post cannot be published until
// the sentence is edited (the status API re-runs the scan on publish), so a
// false positive costs an edit, while a false negative could cost a regulator
// complaint or an ad-account ban.

export interface ClaimFlag {
  rule: string; // short id, e.g. "approval-time"
  label: string; // human explanation shown in admin
  excerpt: string; // the sentence that matched (plain text, ≤ 220 chars)
}

interface Rule {
  rule: string;
  label: string;
  re: RegExp;
  /** Optional: the sentence must ALSO match this for the rule to fire. */
  ctx?: RegExp;
}

const RULES: Rule[] = [
  { rule: 'approval-time', label: 'Approval or disbursal time promise (e.g. "24 hours", "same day")', ctx: /approv|disburs|sanction|processed|credited|get\s+(?:the\s+|your\s+)?(?:loan|money|funds)/i, re:/\b(?:with)?in\s+(?:just\s+)?\d+\s*(?:minutes?|mins?|hours?|hrs?|days?)\b|\b\d+\s*[- ]?(?:hours?|hrs?|minutes?|mins?)\s+(?:approval|disbursal|disbursement|sanction|processing)\b|\bsame[- ]day\s+(?:approval|disbursal|disbursement|sanction)\b|\binstant\s+(?:approval|disbursal|disbursement|sanction|loan)\b/i },
  { rule: 'guarantee', label: 'Guaranteed / assured approval', re: /\b(?:guarantee[sd]?|assured|certain|100\s*%|hundred\s+percent)\s+(?:loan\s+)?(?:approval|approved|sanction|disbursal)\b|\bapproval\s+(?:is\s+)?guaranteed\b|\bno\s+rejection\b/i },
  { rule: 'superlative-rate', label: 'Superlative rate claim ("lowest rate", "best rate", "cheapest")', re: /\b(?:lowest|best|cheapest|unbeatable)\s+(?:possible\s+)?(?:interest\s+)?(?:rates?|emis?|deals?|offers?)\b/i },
  { rule: 'zero-fee', label: '"Zero/no processing fee" or "no hidden charges" claim', re: /\b(?:zero|no|nil)\s+(?:processing\s+fees?|hidden\s+(?:charges|fees|costs))\b|\bfree\s+of\s+(?:cost|charge)\b/i },
  { rule: 'customer-count', label: 'Customer / loan count (unverified)', re: /\b\d[\d,.]*\s*(?:\+|k|lakh|lac|crore|million|thousand)?\s*\+?\s*(?:happy\s+|satisfied\s+)?(?:customers|clients|borrowers|loans\s+disbursed)\b/i },
  { rule: 'rating', label: 'Star rating / review score (unverified)', re: /\b\d(?:\.\d)?\s*(?:\/\s*5|stars?|-star|out\s+of\s+5)\b|\brated\s+\d/i },
  { rule: 'no-documents', label: '"No documents / minimal documents / no credit check" claim', re: /\b(?:no|zero|without)\s+(?:documents?|documentation|paperwork|credit\s+check|cibil\s+check)\s+(?:required|needed)?\b|\bminimal\s+(?:documents?|documentation|paperwork)\b/i },
  { rule: 'lender-status', label: 'Describes EzyLoan as a lender or RBI-registered/approved', re: /\bezy\s?loan\s+(?:is\s+an?\s+)?(?:lender|nbfc|bank)\b|\bezy\s?loan\s+(?:lends|disburses|sanctions|approves)\b|\b(?:rbi|reserve\s+bank)[- ](?:registered|approved|licensed|certified)\b/i },
  { rule: 'loan-amount', label: 'Specific maximum loan amount (unverified)', re: /\b(?:up\s*to|upto|maximum\s+of|as\s+much\s+as)\s*(?:₹|rs\.?|inr)\s*[\d,.]+\s*(?:lakh|lac|crore|cr)?\b/i },
  { rule: 'ltv', label: 'Specific funding / LTV percentage (unverified)', re: /\b(?:up\s*to\s*)?\d{2,3}\s*%\s*(?:of\s+the\s+(?:car|vehicle|property)(?:'s)?\s+(?:value|price|valuation)|funding|financ(?:e|ing)|ltv|loan[- ]to[- ]value)\b/i },
];

/** Partner/lender names may not appear in AI content (they need a signed partner list). */
const LENDER_NAMES = /\b(?:HDFC|ICICI|SBI|State\s+Bank|Axis\s+Bank|Kotak|IndusInd|Yes\s+Bank|IDFC|Bajaj\s+Finance|Bajaj\s+Finserv|Tata\s+Capital|Mahindra\s+Finance|Cholamandalam|Shriram|Sundaram\s+Finance|Hero\s+FinCorp|AU\s+(?:Small\s+Finance\s+)?Bank|ESAF|Equitas|Ujjivan|Muthoot|Poonawalla|L&T\s+Finance|Piramal|Aditya\s+Birla)\b/i;

/** Allowed percentages: the 10–28% p.a. disclosure range and the 3% fee cap. */
function percentAllowed(n: number): boolean {
  return (n >= 10 && n <= 28) || n === 3;
}

/** Allowed month figures: the 12–60 month tenure range. */
function monthsAllowed(n: number): boolean {
  return n >= 12 && n <= 60;
}

export function htmlToText(html: string): string {
  return String(html || '')
    .replace(/<(?:br|\/p|\/li|\/h[1-6]|\/tr|\/div)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8377;|&#x20b9;/gi, '₹')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/[ \t]+/g, ' ');
}

function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z₹0-9"“(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clip(s: string): string {
  return s.length > 220 ? `${s.slice(0, 217)}…` : s;
}

/**
 * Scan article text (HTML or plain) for claims that need management approval.
 * Returns one flag per (rule, sentence). Empty array = clean.
 */
export function scanClaims(input: string): ClaimFlag[] {
  const flags: ClaimFlag[] = [];
  const seen = new Set<string>();
  const add = (rule: string, label: string, sentence: string) => {
    const key = `${rule}|${sentence}`;
    if (seen.has(key)) return;
    seen.add(key);
    flags.push({ rule, label, excerpt: clip(sentence) });
  };

  for (const s of sentences(htmlToText(input))) {
    for (const r of RULES) if (r.re.test(s) && (!r.ctx || r.ctx.test(s))) add(r.rule, r.label, s);

    const lender = s.match(LENDER_NAMES);
    if (lender) add('lender-name', `Names a lender ("${lender[0]}") — partner names need a signed list`, s);

    // Any percentage outside the disclosed ranges.
    for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent\b|per\s+cent\b)/gi)) {
      const n = parseFloat(m[1]);
      if (!percentAllowed(n)) {
        add('rate-figure', `Percentage ${m[1]}% is outside the disclosed ranges (10–28% p.a. interest, fee up to 3% + GST)`, s);
        break;
      }
    }

    // Tenure figures outside 12–60 months.
    for (const m of s.matchAll(/(\d+)\s*months?\b/gi)) {
      const n = parseInt(m[1], 10);
      if (!monthsAllowed(n) && /tenure|repay|term|loan\s+period/i.test(s)) {
        add('tenure-figure', `Tenure of ${n} months is outside the disclosed 12–60 month range`, s);
        break;
      }
    }
    for (const m of s.matchAll(/(\d+)\s*years?\b/gi)) {
      const n = parseInt(m[1], 10);
      if (n > 5 && /tenure|repay|loan\s+term|loan\s+period/i.test(s)) {
        add('tenure-figure', `Tenure of ${n} years is outside the disclosed 12–60 month range`, s);
        break;
      }
    }
  }
  return flags;
}
