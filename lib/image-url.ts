/**
 * Cloudinary delivery helpers. Adds automatic format (WebP/AVIF), automatic
 * quality and a width cap to Cloudinary URLs so phones on 3G download a
 * fraction of the original bytes. Non-Cloudinary URLs are returned untouched.
 */

const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/;

export function optimizedImageUrl(url: string | null | undefined, width = 480): string {
  if (!url) return "";
  const match = CLOUDINARY_UPLOAD.exec(url);
  if (!match) return url;
  const [, prefix, rest] = match;
  // Already transformed (e.g. "w_300,..."/ or "f_auto"): leave it alone.
  if (/^(?:[a-z]{1,3}_[^/]+,)*[a-z]{1,3}_[^/]+\//.test(rest) && !/^v\d+\//.test(rest)) return url;
  const safeWidth = Math.max(64, Math.min(2000, Math.round(width)));
  return `${prefix}f_auto,q_auto,c_limit,w_${safeWidth}/${rest}`;
}

/** srcSet for responsive <img> tags: 1x and 2x density widths. */
export function optimizedSrcSet(url: string | null | undefined, width = 480): string | undefined {
  if (!url || !CLOUDINARY_UPLOAD.test(url)) return undefined;
  return `${optimizedImageUrl(url, width)} 1x, ${optimizedImageUrl(url, width * 2)} 2x`;
}
