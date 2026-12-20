"use client";

import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, LoaderCircle } from "lucide-react";

import SellerToolShell from "@/components/seller/SellerToolShell";
import { parseCsv, toCsv } from "@/lib/csv";

/**
 * Bulk listing from a spreadsheet. Rows are sent one by one to the normal
 * "add product" API, so every rule (validation, product slots, notifications)
 * applies exactly as if the seller typed each product in.
 */

const COLUMNS = [
  "name", "price", "original_price", "stock", "category", "condition", "description",
  "keywords", "weight_kg", "length_cm", "width_cm", "height_cm", "image_urls", "brand", "colour", "size",
] as const;

const TEMPLATE_ROW = [
  "Ladies leather handbag", "15000", "18000", "10", "Bags", "NEW", "Genuine leather, two compartments.",
  "bag, handbag, leather bag", "0.8", "30", "12", "25", "https://res.cloudinary.com/.../bag.jpg", "Zara", "Black", "",
];

type Category = { id: string; name: string };
type RowResult = { line: number; name: string; ok: boolean; message: string };

function num(value: string | undefined): number | null {
  if (!value || !value.trim()) return null;
  const parsed = Number(value.replace(/[₦,\s]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function download(name: string, text: string) {
  const blob = new Blob([`\uFEFF${text}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export default function SellerBulkUploadPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [results, setResults] = useState<RowResult[]>([]);
  const [running, setRunning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/categories?type=product&includeEmpty=true", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { categories?: Category[] } | null) => setCategories(payload?.categories ?? []))
      .catch(() => undefined);
  }, []);

  async function onFile(file: File | undefined) {
    setError("");
    setResults([]);
    if (!file) return;
    if (file.size > 2_000_000) {
      setError("File is too large. Keep it under 2 MB (about 2,000 products).");
      return;
    }
    const parsed = parseCsv(await file.text());
    const header = (parsed[0] ?? []).map((cell) => cell.trim().toLowerCase());
    if (!header.includes("name") || !header.includes("price")) {
      setError("The first row must contain column names, including name and price. Download the template.");
      return;
    }
    setRows(parsed);
  }

  async function upload() {
    const header = rows[0].map((cell) => cell.trim().toLowerCase());
    const col = (cells: string[], key: string) => cells[header.indexOf(key)]?.trim() ?? "";
    const byName = new Map(categories.map((category) => [category.name.toLowerCase(), category.id]));
    setRunning(true);
    setResults([]);
    for (let index = 1; index < rows.length; index += 1) {
      const cells = rows[index];
      const name = col(cells, "name");
      const line = index + 1;
      const categoryName = col(cells, "category");
      const categoryId = categoryName ? byName.get(categoryName.toLowerCase()) ?? null : null;
      const attributes: Record<string, string> = {};
      for (const key of ["brand", "colour", "size", "material", "model"]) {
        const value = col(cells, key);
        if (value) attributes[key.charAt(0).toUpperCase() + key.slice(1)] = value;
      }
      const price = num(col(cells, "price"));
      const hasPackage = ["weight_kg", "length_cm", "width_cm", "height_cm"].every((key) => num(col(cells, key)) !== null);
      const body = {
        name,
        description: col(cells, "description"),
        categoryId,
        price,
        originalPrice: num(col(cells, "original_price")),
        stockQuantity: num(col(cells, "stock")),
        availability: price && hasPackage ? "AVAILABLE" : "ASK_SELLER",
        keywords: col(cells, "keywords"),
        shippingWeightKg: num(col(cells, "weight_kg")),
        shippingLengthCm: num(col(cells, "length_cm")),
        shippingWidthCm: num(col(cells, "width_cm")),
        shippingHeightCm: num(col(cells, "height_cm")),
        images: col(cells, "image_urls").split(/[|\s]+/).filter((url) => /^https?:\/\//.test(url)).slice(0, 8),
        condition: col(cells, "condition").toUpperCase() || "NEW",
        attributes: Object.keys(attributes).length ? attributes : null,
      };
      let result: RowResult;
      if (!name) result = { line, name: "(blank)", ok: false, message: "Missing name" };
      else if (categoryName && !categoryId) result = { line, name, ok: false, message: `Unknown category "${categoryName}"` };
      else {
        try {
          const response = await fetch("/api/seller/products", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          const payload = (await response.json().catch(() => null)) as { error?: string } | null;
          result = response.ok ? { line, name, ok: true, message: "Added" } : { line, name, ok: false, message: payload?.error ?? `Failed (${response.status})` };
          if (response.status === 401 || response.status === 403) {
            setResults((current) => [...current, result]);
            break;
          }
        } catch {
          result = { line, name, ok: false, message: "Network error — try this row again" };
        }
      }
      setResults((current) => [...current, result]);
    }
    setRunning(false);
  }

  async function exportProducts() {
    setExporting(true);
    try {
      const response = await fetch("/api/seller/products", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { products?: Array<Record<string, unknown>> } | null;
      const products = payload?.products ?? [];
      const csv = toCsv([
        ["id", ...COLUMNS],
        ...products.map((product) => {
          const attributes = (product.attributes && typeof product.attributes === "object" ? product.attributes : {}) as Record<string, string>;
          const images = Array.isArray(product.images) ? (product.images as Array<{ url?: string }>).map((image) => image.url).filter(Boolean).join("|") : "";
          return [
            product.id as string, product.name as string, product.price as number, product.originalPrice as number, product.stockQuantity as number,
            (product.category as { name?: string } | null)?.name ?? "", (product.condition as string) ?? "NEW", (product.description as string) ?? "",
            Array.isArray(product.keywords) ? (product.keywords as string[]).join(", ") : "",
            product.shippingWeightKg as number, product.shippingLengthCm as number, product.shippingWidthCm as number, product.shippingHeightCm as number,
            images, attributes.Brand ?? "", attributes.Colour ?? "", attributes.Size ?? "",
          ];
        }),
      ]);
      download("remarket-products.csv", csv);
    } finally {
      setExporting(false);
    }
  }

  const added = results.filter((result) => result.ok).length;

  return (
    <SellerToolShell title="Bulk upload" subtitle="List many products at once from Excel, Google Sheets or Bumpa exports. Save the sheet as CSV, then upload it here. Each row uses one product slot.">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => download("remarket-template.csv", toCsv([[...COLUMNS], TEMPLATE_ROW]))} className="rm-button rm-button-secondary text-xs">
          <Download className="h-4 w-4" aria-hidden="true" /> Download template
        </button>
        <button type="button" onClick={() => void exportProducts()} disabled={exporting} className="rm-button rm-button-secondary text-xs">
          {exporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />} Export my products
        </button>
      </div>

      <label className="mt-4 block rounded-2xl border-2 border-dashed border-[var(--rm-border)] bg-white p-6 text-center text-sm">
        <span className="font-bold">Choose a CSV file</span>
        <input type="file" accept=".csv,text/csv" className="mt-2 block w-full text-xs" onChange={(event) => void onFile(event.target.files?.[0])} />
      </label>
      {error && <p className="mt-2 text-xs font-semibold text-[#B42318]">{error}</p>}

      {rows.length > 1 && (
        <div className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-sm font-bold">{rows.length - 1} product{rows.length === 2 ? "" : "s"} ready</p>
          <p className="mt-1 text-xs text-[var(--rm-muted)]">Categories must match ReMarket category names exactly. Products without price and all four package measurements are listed as &quot;Ask seller&quot;.</p>
          <button type="button" disabled={running} onClick={() => void upload()} className="rm-button rm-button-primary mt-3">
            {running && <LoaderCircle className="h-4 w-4 animate-spin" />} {running ? `Uploading ${results.length + 1} of ${rows.length - 1}…` : "Upload products"}
          </button>
        </div>
      )}

      {results.length > 0 && (
        <div className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-sm font-bold">{added} added · {results.length - added} need attention</p>
          <ul className="mt-2 max-h-80 space-y-1 overflow-auto text-xs">
            {results.map((result) => (
              <li key={result.line} className={result.ok ? "text-[var(--rm-green,#1F7A45)]" : "text-[#B42318]"}>
                Row {result.line}: {result.name} — {result.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </SellerToolShell>
  );
}
