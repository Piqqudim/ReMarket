import { cache } from "react";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import SellerStorefrontClient from "@/components/seller/SellerStorefrontClient";
import JsonLd from "@/components/seo/JsonLd";
import { prisma } from "@/lib/prisma";
import { absoluteUrl, idFromSlugParam, metaDescription, productPath, sellerPath, SITE_NAME } from "@/lib/seo";

type SellerPageProps = { params: Promise<{ id: string }> };

export const revalidate = 300;

const loadSeller = cache(async (param: string) => {
  const id = idFromSlugParam(param);
  if (!id || id.length > 100) return null;
  try {
    const business = await prisma.business.findFirst({
      where: { id, status: "ACTIVE", deletedAt: null },
      select: {
        id: true,
        name: true,
        description: true,
        imageUrl: true,
        verification: true,
        showContactInfo: true,
        onboardedAt: true,
        location: { select: { area: true, lga: true, state: true, street: true, lat: true, long: true } },
      },
    });
    if (!business) return null;

    const [ratingAgg, products] = await Promise.all([
      prisma.businessReview.aggregate({ where: { businessId: id }, _avg: { rating: true }, _count: { _all: true } }),
      prisma.product.findMany({
        where: { businessId: id, status: "ACTIVE", deletedAt: null },
        select: { id: true, name: true },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: 30,
      }),
    ]);
    return { business, ratingAgg, products };
  } catch (error) {
    console.error("Seller page load error:", error);
    return null;
  }
});

function placeLabel(location: { area: string; lga: string | null; state: string | null } | null): string | null {
  if (!location) return null;
  return [location.area, location.state].filter(Boolean).join(", ") || null;
}

export async function generateMetadata({ params }: SellerPageProps): Promise<Metadata> {
  const { id } = await params;
  const data = await loadSeller(id);
  if (!data) return { title: "Store not found", robots: { index: false, follow: true } };

  const { business, products } = data;
  const place = placeLabel(business.location);
  const title = place ? `${business.name} — shop in ${place}` : `${business.name} — shop on ${SITE_NAME}`;
  const description = metaDescription(
    business.description
      ? `${business.description} Browse ${products.length >= 30 ? "30+" : products.length} products from ${business.name} on ${SITE_NAME}.`
      : `Browse products from ${business.name}${place ? ` in ${place}` : ""} on ${SITE_NAME}. Pay safely, seller is paid after delivery.`,
  );
  const canonical = sellerPath(business.id, business.name);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      url: canonical,
      siteName: SITE_NAME,
      title,
      description,
      ...(business.imageUrl ? { images: [{ url: business.imageUrl, alt: business.name }] } : {}),
    },
  };
}

export default async function SellerPage({ params }: SellerPageProps) {
  const { id } = await params;
  const data = await loadSeller(id);
  if (!data) notFound();

  const { business, ratingAgg, products } = data;
  const canonical = sellerPath(business.id, business.name);
  let requested = id;
  try {
    requested = decodeURIComponent(id);
  } catch {
    // keep raw
  }
  if (`/seller/${encodeURIComponent(requested)}` !== canonical) permanentRedirect(canonical);

  const url = absoluteUrl(canonical);
  const reviewCount = ratingAgg._count._all;
  const storeLd = {
    "@context": "https://schema.org",
    "@type": "Store",
    "@id": `${url}#store`,
    name: business.name,
    url,
    ...(business.description ? { description: metaDescription(business.description, 1000) } : {}),
    ...(business.imageUrl ? { image: business.imageUrl } : {}),
    ...(business.location
      ? {
          address: {
            "@type": "PostalAddress",
            addressCountry: "NG",
            addressLocality: business.location.area,
            ...(business.location.state ? { addressRegion: business.location.state } : {}),
            ...(business.showContactInfo && business.location.street ? { streetAddress: business.location.street } : {}),
          },
        }
      : {}),
    ...(business.showContactInfo && typeof business.location?.lat === "number" && typeof business.location?.long === "number"
      ? { geo: { "@type": "GeoCoordinates", latitude: business.location.lat, longitude: business.location.long } }
      : {}),
    ...(reviewCount > 0 && typeof ratingAgg._avg.rating === "number"
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(ratingAgg._avg.rating.toFixed(1)),
            reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };

  const listLd = products.length
    ? {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `Products from ${business.name}`,
        itemListElement: products.map((product, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absoluteUrl(productPath(product.id, product.name)),
          name: product.name,
        })),
      }
    : null;

  return (
    <>
      <JsonLd data={listLd ? [storeLd, listLd] : storeLd} />
      <SellerStorefrontClient id={business.id} />
    </>
  );
}
