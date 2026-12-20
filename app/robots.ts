import type { MetadataRoute } from "next";

import { getSiteUrl } from "@/lib/seo";
import { countProductSitemaps } from "@/lib/sitemap-data";

export const revalidate = 3600;

export default async function robots(): Promise<MetadataRoute.Robots> {
  const site = getSiteUrl();
  const productSitemaps = await countProductSitemaps();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Private, transactional and duplicate-content pages stay out of search.
        disallow: [
          "/api/",
          "/admin",
          "/account",
          "/buyer/",
          "/cart",
          "/checkout",
          "/orders",
          "/invoices",
          "/profile",
          "/settings",
          "/saved",
          "/referrals",
          "/my-requests",
          "/bookings",
          "/service-bookings",
          "/forgot-password",
          "/reset-password",
          "/verify-email",
          "/seller$",
          "/seller/login",
          "/seller/signup",
          "/seller/claims",
          "/seller/orders",
          "/seller/insights",
          "/seller/payout-settings",
          "/seller/product-slots",
          "/seller/profile",
          "/seller/reviews",
          "/seller/sales-documents",
          "/seller/offers",
          "/seller/promotions",
          "/seller/disputes",
          "/seller/verification",
          "/seller/bulk-upload",
          "/search?",
        ],
      },
    ],
    sitemap: [
      `${site}/sitemap.xml`,
      ...Array.from({ length: productSitemaps }, (_, index) => `${site}/product/sitemap/${index}.xml`),
    ],
    host: site,
  };
}
