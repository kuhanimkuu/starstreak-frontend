import { useEffect, useState } from "react";
import { FiX, FiCheck, FiStar } from "react-icons/fi";
import BadgeArt from "../../components/BadgeArt";
import { Spinner } from "./Feed";
import { badgeCatalog, profileBadges, setFeatured, setShowcase } from "../lib/people";
import { safeUrl } from "../lib/media";
import { timeAgo } from "../lib/format";
import { useAppSession } from "../AppSession";

/** One badge's picture: its own art when it has one, else the template look. */
export function BadgeImage({ b, size = 56, locked = false }) {
  const art = safeUrl(b.art_url);
  if (art) return <img src={art} alt="" width={size} height={size} className={`rounded-full object-cover ${locked ? "opacity-40 grayscale" : ""}`} />;
  return <BadgeArt template={b.template} icon={b.icon} color={b.color} tier={b.tier} rule={b.rule} size={size} locked={locked} official={b.official !== false} />;
}

/** The small badge next to a name (featured_badges). */
export function NameBadge({ badge }) {
  if (!badge) return null;
  return <span title={badge.name} className="inline-flex shrink-0"><BadgeImage b={badge} size={18} /></span>;
}

function Cabinet({ list, catalog, isOwn, onClose, onChanged }) {
  const { notify } = useAppSession();
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState(() => list.filter((b) => b.showcase != null).sort((a, b) => a.showcase - b.showcase).map((b) => b.id));
  const [busy, setBusy] = useState(false);
  const earnedIds = new Set(list.map((b) => b.badge_id));
  const toEarn = (catalog || []).filter((c) => !c.earned && !earnedIds.has(c.id));

  async function saveShowcase() {
    setBusy(true);
    try {
      await setShowcase(chosen);
      notify("Showcase saved");
      setPicking(false);
      onChanged();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function feature(b) {
    try {
      await setFeatured(b.is_featured ? null : b.id);
      notify(b.is_featured ? "Badge removed from your name" : `${b.name} now shows next to your name`);
      onChanged();
    } catch (e) {
      notify(e.message, "error");
    }
  }

  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/60 sm:items-center" onMouseDown={onClose} role="dialog" aria-modal aria-label="Badges">
      <div onMouseDown={(e) => e.stopPropagation()} className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-line bg-night-850 p-5 sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-lg font-extrabold text-star">Badges ({list.length})</p>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
        </div>
        {isOwn && (
          <div className="mb-3 flex gap-2">
            {!picking ? (
              <button onClick={() => setPicking(true)} className="btn-ghost !py-1.5 text-sm">Pick your showcase</button>
            ) : (
              <>
                <span className="self-center text-sm text-mist">Pick up to 3 ({chosen.length}/3)</span>
                <button disabled={busy} onClick={saveShowcase} className="btn-flare ml-auto !py-1.5 text-sm">Save</button>
                <button onClick={() => setPicking(false)} className="text-sm text-dust">Cancel</button>
              </>
            )}
          </div>
        )}
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {list.map((b) => {
            const on = chosen.includes(b.id);
            return (
              <div key={b.id} className={`relative flex flex-col items-center rounded-2xl border p-2 text-center ${on && picking ? "border-flare bg-flare/10" : "border-line"}`}>
                <button disabled={!picking} onClick={() => setChosen((c) => (on ? c.filter((x) => x !== b.id) : c.length < 3 ? [...c, b.id] : c))} className="flex flex-col items-center">
                  <BadgeImage b={b} size={56} />
                  <span className="mt-1 line-clamp-2 text-xs font-semibold text-star">{b.name}</span>
                  <span className="text-[10px] text-dust">{b.context || timeAgo(b.earned_at)}</span>
                </button>
                {isOwn && !picking && (
                  <button onClick={() => feature(b)} title={b.is_featured ? "Remove from your name" : "Show next to your name"}
                          className={`absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full ${b.is_featured ? "bg-flare text-night-950" : "text-dust hover:bg-night-700"}`}>
                    {b.is_featured ? <FiCheck size={12} /> : <FiStar size={12} />}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {isOwn && toEarn.length > 0 && (
          <>
            <p className="mb-2 mt-5 text-sm font-bold uppercase tracking-wide text-dust">Still to earn</p>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {toEarn.map((c) => (
                <div key={c.id} className="flex flex-col items-center rounded-2xl border border-line p-2 text-center" title={c.description || ""}>
                  <BadgeImage b={c} size={48} locked />
                  <span className="mt-1 line-clamp-2 text-xs text-mist">{c.name}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A profile's badges (the app's ProfileBadges): the showcase (the 3 picked,
 * or the newest 3) and the cabinet. Your own profile can pick the showcase,
 * the badge next to your name, and see what's still to earn.
 */
export default function BadgeShowcase({ userId, isOwn }) {
  const [list, setList] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [open, setOpen] = useState(false);
  const load = () => profileBadges(userId).then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isOwn && open && !catalog) badgeCatalog().then(setCatalog); }, [isOwn, open, catalog]);

  if (!list) return <Spinner />;
  if (!list.length && !isOwn) return null;
  const picked = list.filter((b) => b.showcase != null).sort((a, b) => a.showcase - b.showcase);
  const shown = (picked.length ? picked : list).slice(0, 3);
  return (
    <section className="mx-4 mt-4 rounded-2xl border border-line bg-night-800 p-4">
      <div className="flex items-center justify-between">
        <p className="font-bold text-star">Badges</p>
        {list.length > 0 && <button onClick={() => setOpen(true)} className="text-sm font-semibold text-accent">See all ({list.length})</button>}
      </div>
      {list.length === 0 ? (
        <p className="mt-2 text-sm text-mist">No badges yet. Join a live Flash or post during a moment to earn your first.{" "}
          <button onClick={() => setOpen(true)} className="font-semibold text-accent">See what you can earn</button></p>
      ) : (
        <div className="mt-3 flex gap-4">
          {shown.map((b) => (
            <button key={b.id} onClick={() => setOpen(true)} className="flex w-20 flex-col items-center text-center">
              <BadgeImage b={b} size={56} />
              <span className="mt-1 line-clamp-2 text-xs font-semibold text-star">{b.name}</span>
            </button>
          ))}
        </div>
      )}
      {open && <Cabinet list={list} catalog={catalog} isOwn={isOwn} onClose={() => setOpen(false)} onChanged={load} />}
    </section>
  );
}
