/** Client-safe item-specifics helpers (no Prisma imports). */

/** Suggested specifics by category keyword, shown to sellers as prompts. */
const SUGGESTIONS: Array<{ match: RegExp; keys: string[] }> = [
  { match: /phone|tablet/i, keys: ["Brand", "Model", "Storage", "RAM", "Colour", "Network"] },
  { match: /laptop|computer|electronic|gadget|tv|appliance/i, keys: ["Brand", "Model", "Warranty", "Colour", "Power"] },
  { match: /shoe|sneaker|footwear/i, keys: ["Brand", "Size (UK)", "Colour", "Material", "Gender"] },
  { match: /fashion|cloth|wear|dress|bag|watch|jewel/i, keys: ["Brand", "Size", "Colour", "Material", "Gender"] },
  { match: /beauty|cosmetic|hair|skin|perfume/i, keys: ["Brand", "Volume", "Skin/Hair type", "NAFDAC No."] },
  { match: /food|grocer|drink|beverage/i, keys: ["Brand", "Weight/Volume", "Pack size", "NAFDAC No.", "Expiry"] },
  { match: /furniture|home|kitchen/i, keys: ["Material", "Colour", "Dimensions", "Assembly required"] },
  { match: /car|auto|vehicle|spare/i, keys: ["Make", "Model", "Year", "Part number", "Condition notes"] },
];

export function suggestedSpecifics(categoryName: string | null | undefined): string[] {
  const hit = SUGGESTIONS.find((item) => item.match.test(categoryName ?? ""));
  return hit?.keys ?? ["Brand", "Colour", "Size", "Material"];
}
