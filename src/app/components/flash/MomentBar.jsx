import { useCallback, useEffect, useState } from "react";
import { FiX } from "react-icons/fi";
import { cancelMoment, momentNow, MOMENT_PRESETS, startMoment } from "../../lib/flashes";
import { useAppSession } from "../../AppSession";

function useTick(on) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => set((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
}

/**
 * Streak Moments (the app's FlashMomentBar): while a moment is open everyone
 * sees a countdown with the badge it gives; posting or reacting before it
 * closes earns it. Hosts start one ("Goal!") or cancel it.
 */
export default function MomentBar({ flashId, isHost, live, started, refreshKey }) {
  const { notify } = useAppSession();
  const [m, setM] = useState(null);
  const [picking, setPicking] = useState(false);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => momentNow(flashId).then(setM).catch(() => {}), [flashId]);
  useEffect(() => { load(); }, [load, refreshKey]);
  const left = m ? Math.max(0, Math.round((new Date(m.ends_at).getTime() - Date.now()) / 1000)) : 0;
  useTick(!!m && left > 0);
  useEffect(() => {
    if (m && left === 0) load();
  }, [m, left, load]);

  async function start(kind, label = null) {
    setBusy(true);
    try {
      await startMoment(flashId, kind, label);
      setPicking(false);
      setCustom("");
      await load();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (m && left > 0) {
    return (
      <div className="mx-3 my-2 flex items-center gap-3 rounded-2xl border border-flare/60 bg-gradient-to-r from-flare/20 to-gold/10 p-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-flare text-lg font-extrabold text-night-950">{left}s</span>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold text-star">{m.label}!</p>
          <p className="text-sm text-mist">
            {m.earned ? `You earned ${m.badge?.name || "the moment badge"} 🎉`
              : m.badge ? `Post or react now to earn ${m.badge.name}${m.more ? ` +${m.more} more` : ""}` : "Post or react now — it's a moment!"}
          </p>
        </div>
        {isHost && (
          <button disabled={busy} onClick={() => window.confirm("Cancel this moment? Its badges are taken back.") && cancelMoment(m.id).then(load).catch((e) => notify(e.message, "error"))}
                  className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Cancel moment"><FiX /></button>
        )}
      </div>
    );
  }
  if (!isHost || !live || !started) return null;
  return (
    <div className="mx-3 my-2">
      {!picking ? (
        <button onClick={() => setPicking(true)} className="w-full rounded-2xl border border-dashed border-flare/50 py-2.5 text-sm font-bold text-flare hover:bg-flare/10">
          ⚡ Start a moment
        </button>
      ) : (
        <div className="rounded-2xl border border-line bg-night-850 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold text-star">Start a 90-second moment</p>
            <button onClick={() => setPicking(false)} className="grid h-7 w-7 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
          </div>
          <div className="flex flex-wrap gap-2">
            {MOMENT_PRESETS.map((p) => (
              <button key={p.kind} disabled={busy} onClick={() => start(p.kind, p.label)} className="rounded-full border border-line px-3 py-1.5 text-sm font-semibold text-star hover:border-flare">
                {p.emoji} {p.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input className="field !py-2 text-sm" maxLength={40} placeholder="Something else…" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button disabled={busy || !custom.trim()} onClick={() => start("custom", custom.trim())} className="btn-flare !px-4 !py-2 text-sm disabled:opacity-50">Go</button>
          </div>
        </div>
      )}
    </div>
  );
}
