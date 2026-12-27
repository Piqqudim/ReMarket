import { jsonLdString } from "@/lib/seo";

/** Renders schema.org structured data. Server component; no client JS. */
export default function JsonLd({ data }: { data: unknown }) {
  if (!data) return null;
  return (
    <script
      type="application/ld+json"
      // jsonLdString escapes "<" so user text cannot break out of the tag.
      dangerouslySetInnerHTML={{ __html: jsonLdString(data) }}
    />
  );
}
