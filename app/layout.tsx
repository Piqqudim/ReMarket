
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import Script from "next/script";

import "./globals.css";
import { Providers } from "./provider";
import { Public_Sans } from "next/font/google";
import JsonLd from "@/components/seo/JsonLd";
import { absoluteUrl, getSiteUrl, SITE_DESCRIPTION, SITE_NAME } from "@/lib/seo";

const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

const publicSans = Public_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-public-sans",
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  applicationName: SITE_NAME,

  title: {
    default: "ReMarket — Buy from trusted local sellers in Nigeria",
    template: "%s | ReMarket",
  },

  description: SITE_DESCRIPTION,

  keywords: [
    "online shopping Nigeria",
    "buy and sell Nigeria",
    "Lagos online market",
    "local marketplace Nigeria",
    "ReMarket",
  ],

  openGraph: {
    type: "website",
    locale: "en_NG",
    siteName: SITE_NAME,
    title: "ReMarket — Buy from trusted local sellers in Nigeria",
    description: SITE_DESCRIPTION,
    images: [{ url: "/icon.jpg", alt: "ReMarket" }],
  },

  twitter: { card: "summary_large_image" },

  // Set GOOGLE_SITE_VERIFICATION in the environment to verify Search Console.
  ...(process.env.GOOGLE_SITE_VERIFICATION
    ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } }
    : {}),

  icons: {
    icon: [
      {
        url: "/icon.jpg",
        type: "image/jpeg",
      },
    ],
    apple: [{ url: "/icon.jpg" }],
  },
};

const siteStructuredData = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${getSiteUrl()}#organization`,
    name: SITE_NAME,
    url: getSiteUrl(),
    logo: absoluteUrl("/icon.jpg"),
    areaServed: { "@type": "Country", name: "Nigeria" },
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: getSiteUrl(),
    inLanguage: "en-NG",
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${getSiteUrl()}/search?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  },
];

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FFF7ED",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en-NG">
      <body className={publicSans.variable}>
        <JsonLd data={siteStructuredData} />
        <Providers>{children}</Providers>
        {GA_ID && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`} strategy="afterInteractive" />
            <Script id="ga4-init" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(GA_ID)},{anonymize_ip:true});`}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}
