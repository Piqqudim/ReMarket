/**
 * Nigerian shopping vocabulary. Each group lists words buyers use for the same
 * thing, so "okrika shirt" also finds "thrift shirt" and "tokunbo" finds
 * "foreign used". Matching is on normalized, lower-case single words or
 * phrases. Keep groups small and literal; wrong synonyms hurt relevance.
 */
const GROUPS: string[][] = [
  ["okrika", "thrift", "bend down select", "second hand", "preloved", "pre owned"],
  ["tokunbo", "foreign used", "uk used", "us used"],
  ["ankara", "wax print", "african print"],
  ["agbada", "babariga", "grand boubou"],
  ["aso oke", "asooke"],
  ["kaftan", "caftan", "senator"],
  ["iphone", "apple phone"],
  ["phone", "mobile", "smartphone", "handset"],
  ["laptop", "notebook computer"],
  ["sneakers", "canvas", "trainers", "kicks"],
  ["slippers", "palm", "palms", "slides"],
  ["bag", "handbag", "purse"],
  ["gown", "dress"],
  ["trouser", "trousers", "pant", "pants"],
  ["wig", "hair", "human hair", "frontal"],
  ["perfume", "fragrance", "cologne", "body spray"],
  ["cream", "lotion", "body cream"],
  ["generator", "gen", "genset"],
  ["inverter", "solar inverter"],
  ["fridge", "refrigerator"],
  ["tv", "television"],
  ["ac", "air conditioner"],
  ["rice", "ofada"],
  ["garri", "gari"],
  ["provisions", "foodstuff", "foodstuffs", "groceries"],
  ["charger", "adapter"],
  ["earpiece", "earphones", "earbuds", "airpods"],
  ["power bank", "powerbank"],
];

const INDEX = new Map<string, string[]>();
for (const group of GROUPS) {
  for (const term of group) INDEX.set(term, group);
}

/** Alternatives for one query word (including itself). */
export function synonymsFor(term: string): string[] {
  return INDEX.get(term) ?? [term];
}

/**
 * Multi-word synonyms ("foreign used") are matched against the whole query,
 * so "tokunbo car" also searches "foreign used car".
 */
export function expandPhrases(normalizedQuery: string): string[] {
  const extra: string[] = [];
  for (const group of GROUPS) {
    for (const term of group) {
      if (term.includes(" ") && ` ${normalizedQuery} `.includes(` ${term} `)) {
        extra.push(...group.filter((item) => item !== term));
      }
    }
  }
  return Array.from(new Set(extra));
}
