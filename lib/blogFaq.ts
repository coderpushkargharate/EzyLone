// Pull question/answer pairs out of a blog's visible FAQ section, for
// FAQPage structured data. The section is an <h2> whose text starts with
// "Frequently asked questions" or "FAQ", followed by <h3> question + answer
// paragraphs/lists, up to the next <h2>. Nothing is invented: if the article
// has no such section, the result is empty.

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&rsquo;': '’', '&lsquo;': '‘', '&ldquo;': '“', '&rdquo;': '”', '&ndash;': '–', '&mdash;': '—', '&#x27;': "'" };

function text(html: string): string {
  return html
    .replace(/<\/(p|li)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&[#a-z0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractFaqs(html: string, max = 10): { question: string; answer: string }[] {
  const src = String(html || '');
  const h2 = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
  let m: RegExpExecArray | null;
  let start = -1;
  while ((m = h2.exec(src))) {
    if (/^\s*(frequently asked questions|faqs?\b)/i.test(text(m[1]))) {
      start = h2.lastIndex;
      break;
    }
  }
  if (start < 0) return [];
  const rest = src.slice(start);
  const next = rest.search(/<h2\b/i);
  const section = next >= 0 ? rest.slice(0, next) : rest;

  const out: { question: string; answer: string }[] = [];
  const parts = section.split(/<h3\b[^>]*>/i).slice(1);
  for (const part of parts) {
    const end = part.search(/<\/h3>/i);
    if (end < 0) continue;
    const question = text(part.slice(0, end)).slice(0, 300);
    const answer = text(part.slice(end + 5)).slice(0, 1500);
    if (question && answer) out.push({ question, answer });
    if (out.length >= max) break;
  }
  return out;
}
