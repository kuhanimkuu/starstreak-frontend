import { safeUrl } from "../lib/media";

/** A community's or Flash's square icon, or its first letter. */
export function CommunityIcon({ src, name, className = "h-12 w-12" }) {
  const url = safeUrl(src);
  return url ? (
    <img src={url} alt="" loading="lazy" className={`${className} shrink-0 rounded-2xl bg-night-700 object-cover`} />
  ) : (
    <div className={`${className} grid shrink-0 place-items-center rounded-2xl bg-flare-gradient text-lg font-extrabold text-night-950`}>
      {(name || "?").trim()[0]?.toUpperCase()}
    </div>
  );
}
