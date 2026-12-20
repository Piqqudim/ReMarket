import { Award, BadgeCheck } from "lucide-react";

const COPY: Record<string, { label: string; className: string } | undefined> = {
  TOP_RATED: { label: "Top Rated seller", className: "bg-[#FFF4D6] text-[#8A5A00]" },
  TRUSTED: { label: "Trusted seller", className: "bg-[#E7F0FF] text-[#3566B8]" },
};

/** Public badge for sellers who earned a high level (see lib/seller-performance). */
export default function SellerLevelBadge({ level, verified }: { level?: string | null; verified?: boolean }) {
  const copy = level ? COPY[level] : undefined;
  if (!copy && !verified) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {copy && (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${copy.className}`}>
          <Award className="h-3 w-3" aria-hidden="true" /> {copy.label}
        </span>
      )}
      {verified && !copy && (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#E7F0FF] px-2 py-0.5 text-[10px] font-bold text-[#3566B8]">
          <BadgeCheck className="h-3 w-3" aria-hidden="true" /> Verified business
        </span>
      )}
    </span>
  );
}
