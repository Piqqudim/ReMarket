import { cache } from "react";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import ProductDetailsClient from "@/components/product/ProductDetailsClient";
import JsonLd from "@/components/seo/JsonLd";
import { readAttributes, schemaCondition } from "@/lib/item-specifics";
import { getPublicProductDetails, type PublicProductDetails } from "@/lib/product-details";
import {
  absoluteUrl,
  formatNairaPlain,
  idFromSlugParam,
  metaDescription,
  productPath,
  sellerPath,
  SITE_NAME,
} from "@/lib/seo";

type ProductPageProps = {
  params: Promise<{ id: string }>;
};

// Product data changes (stock, price), but not every second. Re-render at
// most every 5 minutes; the client still refreshes live data after load.
export const revalidate = 300;

// One database round trip shared by generateMetadata and the page body.
const loadProduct = cache(async (param: string) => {
  const id = idFromSlugParam(param);
  if (!id) return null;
  try {
    return await getPublicProductDetails(id);
  } catch (error) {
    console.error("Product page load error:", error);
    return null;
  }
});

function productTitle(details: PublicProductDetails): string {
  const { product } = details;
  const price = formatNairaPlain(product.price);
  const area = product.seller.location?.area;
  return [product.name, price ? `— ${price}` : null, area ? `in ${area}` : null].filter(Boolean).join(" ");
}

function productDescription(details: PublicProductDetails): string {
  const { product } = details;
  const price = formatNairaPlain(product.price);
  const area = product.seller.location?.area;
  const lead = [
    `Buy ${product.name}`,
    price ? `for ${price}` : null,
    `from ${product.seller.name}`,
    area ? `in ${area}` : null,
  ].filter(Boolean).join(" ");
  const body = product.description ? ` ${product.description}` : "";
  return metaDescription(`${lead} on ${SITE_NAME}. Pay safely, seller is paid after delivery.${body}`);
}

function schemaAvailability(details: PublicProductDetails): string {
  const { product } = details;
  if (product.availability === "UNAVAILABLE") return "https://schema.org/OutOfStock";
  if (product.stockQuantity !== null && product.stockQuantity <= 0) return "https://schema.org/OutOfStock";
  if (product.availability === "AVAILABLE") {
    return product.stockQuantity !== null && product.stockQuantity <= 5
      ? "https://schema.org/LimitedAvailability"
      : "https://schema.org/InStock";
  }
  // "Ask seller": listed but not guaranteed in stock.
  return "https://schema.org/LimitedAvailability";
}

function buildStructuredData(details: PublicProductDetails) {
  const { product } = details;
  const url = absoluteUrl(productPath(product.id, product.name));
  const images = product.images.length
    ? product.images.map((image) => image.url)
    : product.imageUrl
      ? [product.imageUrl]
      : [];

  const specifics = readAttributes(product.attributes);
  const productLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    name: product.name,
    url,
    sku: product.id,
    ...(specifics.Brand ? { brand: { "@type": "Brand", name: specifics.Brand } } : {}),
    ...(Object.keys(specifics).length
      ? {
          additionalProperty: Object.entries(specifics).map(([name, value]) => ({ "@type": "PropertyValue", name, value })),
        }
      : {}),
    ...(images.length ? { image: images } : {}),
    ...(product.description ? { description: metaDescription(product.description, 5000) } : {}),
    ...(product.category ? { category: product.category.parent ? `${product.category.parent.name} > ${product.category.name}` : product.category.name } : {}),
    ...(product.reviewCount > 0 && typeof product.rating === "number"
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(product.rating.toFixed(1)),
            reviewCount: product.reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };

  // Google only shows price rich results when a concrete price exists.
  if (typeof product.price === "number" && product.price > 0) {
    productLd.offers = {
      "@type": "Offer",
      url,
      priceCurrency: "NGN",
      price: product.price,
      availability: schemaAvailability(details),
      itemCondition: schemaCondition(product.condition),
      seller: {
        "@type": "Organization",
        name: product.seller.name,
        url: absoluteUrl(sellerPath(product.seller.id, product.seller.name)),
      },
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingDestination: { "@type": "DefinedRegion", addressCountry: "NG" },
      },
    };
  }

  const crumbs: Array<{ name: string; url: string }> = [{ name: "Home", url: absoluteUrl("/") }];
  if (product.category?.parent) {
    crumbs.push({
      name: product.category.parent.name,
      url: absoluteUrl(`/shop?category=${encodeURIComponent(product.category.parent.name)}&categoryId=${encodeURIComponent(product.category.parent.id)}`),
    });
  }
  if (product.category) {
    crumbs.push({
      name: product.category.name,
      url: absoluteUrl(`/shop?category=${encodeURIComponent(product.category.name)}&categoryId=${encodeURIComponent(product.category.id)}`),
    });
  }
  crumbs.push({ name: product.name, url });

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: crumb.url,
    })),
  };

  return [productLd, breadcrumbLd];
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { id } = await params;
  const details = await loadProduct(id);
  if (!details) {
    return { title: "Product not found", robots: { index: false, follow: true } };
  }

  const { product } = details;
  const canonical = productPath(product.id, product.name);
  const title = productTitle(details);
  const description = productDescription(details);
  const image = product.imageUrl ?? product.images[0]?.url ?? null;
  const unavailable = product.availability === "UNAVAILABLE";

  return {
    title,
    description,
    alternates: { canonical },
    // Keep unavailable listings out of search results but let Google follow links.
    robots: unavailable ? { index: false, follow: true } : undefined,
    openGraph: {
      type: "website",
      url: canonical,
      siteName: SITE_NAME,
      title,
      description,
      ...(image ? { images: [{ url: image, alt: product.name }] } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { id } = await params;
  const details = await loadProduct(id);
  if (!details) notFound();

  // Send old id-only links and renamed products to the current readable URL.
  const canonicalParam = productPath(details.product.id, details.product.name).replace("/product/", "");
  if (encodeURIComponent(decodeSafe(id)) !== canonicalParam) {
    permanentRedirect(productPath(details.product.id, details.product.name));
  }

  // Plain JSON keeps Dates and Prisma values out of the client boundary.
  const initialPayload = JSON.parse(JSON.stringify(details)) as unknown;

  return (
    <>
      <JsonLd data={buildStructuredData(details)} />
      <ProductDetailsClient key={details.product.id} productId={details.product.id} initialPayload={initialPayload} />
    </>
  );
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
