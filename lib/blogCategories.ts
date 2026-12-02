// One list of blog categories, used by the admin form, the save APIs and every
// public page. Older posts were saved with slug-style values from the previous
// admin dropdown ("car-loan-topup", "Personal", …); normalizeBlogCategory maps
// those to the same labels so the site shows one consistent set.

export const BLOG_CATEGORIES = [
  'Car Loan',
  'Commercial Vehicle',
  'Personal Loan',
  'Property Loans',
  'Business Loans',
  'Loan Basics',
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export const DEFAULT_BLOG_CATEGORY: BlogCategory = 'Loan Basics';

const ALIASES: Record<string, BlogCategory> = {
  'car-loan': 'Car Loan',
  'car-loan-new': 'Car Loan',
  'new-car-loan': 'Car Loan',
  'used-car-loan': 'Car Loan',
  'car-loan-topup': 'Car Loan',
  'car-loan-top-up': 'Car Loan',
  'car-loan-bt': 'Car Loan',
  'car-loan-balance-transfer': 'Car Loan',
  'car-loan-refinance': 'Car Loan',
  'commercial-vehicle': 'Commercial Vehicle',
  'commercial-vehicle-loan': 'Commercial Vehicle',
  personal: 'Personal Loan',
  'personal-loan': 'Personal Loan',
  property: 'Property Loans',
  'property-loan': 'Property Loans',
  'property-loans': 'Property Loans',
  business: 'Business Loans',
  'business-loan': 'Business Loans',
  'business-loans': 'Business Loans',
  'loan-basics': 'Loan Basics',
};

const key = (v: string) => v.trim().toLowerCase().replace(/[\s_]+/g, '-');

/** Mongo condition matching every stored value that means this category (any letter case). */
export function categoryQuery(category: unknown): { $in: RegExp[] } {
  const c = normalizeBlogCategory(category);
  const values = [c, ...Object.keys(ALIASES).filter((k) => ALIASES[k] === c)];
  const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { $in: values.map((v) => new RegExp(`^${esc(v)}$`, 'i')) };
}

/** Map any stored value to one of BLOG_CATEGORIES (unknown/empty → Loan Basics). */
export function normalizeBlogCategory(value: unknown): BlogCategory {
  const raw = typeof value === 'string' ? value : '';
  if (!raw.trim()) return DEFAULT_BLOG_CATEGORY;
  const exact = BLOG_CATEGORIES.find((c) => key(c) === key(raw));
  return exact || ALIASES[key(raw)] || DEFAULT_BLOG_CATEGORY;
}
