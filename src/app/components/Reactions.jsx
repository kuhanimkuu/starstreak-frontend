import { useEffect, useState } from "react";
import { FiPlus, FiX } from "react-icons/fi";
import EmojiPicker from "./EmojiPicker";
import { breakdown, quickReactions, QUICK_REACTIONS } from "../lib/reactions";

/** The six quick reactions and "+" for any emoji (the app's long-press tray). */
export function ReactionTray({ spaceKind, spaceId, current, onPick, onClear, onClose }) {
  const [quick, setQuick] = useState(QUICK_REACTIONS);
  const [full, setFull] = useState(false);
  useEffect(() => {
    let live = true;
    quickReactions(spaceKind, spaceId).then((l) => live && setQuick(l));
    return () => { live = false; };
  }, [spaceKind, spaceId]);
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  if (full) return <EmojiPicker title="React with any emoji" onPick={(e) => { setFull(false); onPick(e); }} onClose={() => setFull(false)} />;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 sm:items-center" onMouseDown={onClose}
         onClick={(e) => e.stopPropagation()} role="dialog" aria-modal aria-label="React">
      <div onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-t-3xl border border-line bg-night-850 p-4 shadow-night sm:rounded-3xl">
        <div className="flex items-center justify-evenly gap-1">
          {quick.map((e) => (
            <button key={e} onClick={() => onPick(e)} aria-label={`React ${e}`} aria-pressed={current === e}
                    className={`grid h-12 w-12 place-items-center rounded-full text-[28px] transition-transform hover:scale-110 ${current === e ? "border-2 border-flare bg-flare/15" : ""}`}>
              {e}
            </button>
          ))}
          <button onClick={() => setFull(true)} title="Any emoji" aria-label="Any emoji"
                  className="grid h-10 w-10 place-items-center rounded-full bg-night-700 text-star hover:bg-night-600">
            <FiPlus />
          </button>
        </div>
        {current && (
          <button onClick={onClear} className="mt-3 w-full text-center text-sm font-semibold text-red-400 hover:text-red-300">
            Remove my reaction
          </button>
        )}
      </div>
    </div>
  );
}

/** The top three reactions as small overlapping emoji; click for the breakdown. */
export function ReactionFaces({ summary, likeCount }) {
  const [open, setOpen] = useState(false);
  if (!Object.keys(summary.counts).length) return null;
  const rows = breakdown(summary, likeCount);
  const total = rows.reduce((a, [, n]) => a + n, 0);
  return (
    <>
      <button onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-label={`${total} reactions`}
              className="flex items-center rounded-xl px-1 py-1 hover:bg-night-700">
        {rows.slice(0, 3).map(([e], i) => (
          <span key={e} className={`grid h-5 w-5 place-items-center rounded-full bg-night-800 text-[13px] ${i ? "-ml-1.5" : ""}`}>{e}</span>
        ))}
      </button>
      {open && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 sm:items-center" onMouseDown={() => setOpen(false)}
             onClick={(e) => e.stopPropagation()} role="dialog" aria-modal aria-label="Reactions">
          <div onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-t-3xl border border-line bg-night-850 p-5 shadow-night sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-extrabold text-star">{total} {total === 1 ? "reaction" : "reactions"}</p>
              <button onClick={() => setOpen(false)} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
            </div>
            <div className="flex flex-wrap gap-2">
              {rows.map(([e, n]) => (
                <span key={e} className="rounded-full border border-line bg-night-800 px-3 py-1.5 text-sm font-bold text-star">{e}&nbsp; {n}</span>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
