import { useEffect, useState } from "react";
import { reschedule, scheduleInfo, toggleReminder } from "../../lib/flashes";
import { useAppSession } from "../../AppSession";

function untilLabel(ms) {
  if (ms <= 0) return "Starting…";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}

/**
 * A scheduled Flash before its start (the app's FlashUpcomingBar): the
 * countdown, "Notify me" (a push 30 minutes before and at the start) and,
 * for hosts, changing the time. Posts and predictions already work.
 */
export default function UpcomingBar({ flash, isHost, onStarted }) {
  const { notify, requireAccount } = useAppSession();
  const [info, setInfo] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState("");
  const start = new Date(flash.starts_at).getTime();

  useEffect(() => { scheduleInfo(flash.id).then(setInfo); }, [flash.id]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (start - now <= 0) onStarted?.();
  }, [start, now, onStarted]);

  async function remind() {
    if (!requireAccount("get reminders")) return;
    setBusy(true);
    try {
      setInfo(await toggleReminder(flash.id));
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function move() {
    if (!when) return;
    setBusy(true);
    try {
      await reschedule(flash.id, when);
      notify("New start time saved");
      setEditing(false);
      window.location.reload();
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }

  const label = new Date(start).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="mx-3 my-3 rounded-2xl border border-flare/60 bg-night-800 p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-flare">Starts in</p>
      <p className="text-3xl font-extrabold tabular-nums text-star">{untilLabel(start - now)}</p>
      <p className="mt-1 text-sm text-mist">{label} · Join now, post and make predictions. Moments unlock at the start.{info?.reminder_count ? ` ${info.reminder_count} waiting.` : ""}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button onClick={remind} disabled={busy} className={info?.reminded ? "btn-ghost !py-2 text-sm" : "btn-flare !py-2 text-sm"}>
          {info?.reminded ? "You'll be notified" : "Notify me"}
        </button>
        {isHost && !editing && <button onClick={() => setEditing(true)} className="text-sm font-semibold text-accent">Change the time</button>}
      </div>
      {editing && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input type="datetime-local" className="field !w-auto !py-2 text-sm" value={when} onChange={(e) => setWhen(e.target.value)}
                 min={new Date(Date.now() + 6 * 60000).toISOString().slice(0, 16)} />
          <button onClick={move} disabled={busy || !when} className="btn-flare !py-2 text-sm disabled:opacity-50">Save</button>
          <button onClick={() => setEditing(false)} className="text-sm text-dust">Cancel</button>
        </div>
      )}
    </div>
  );
}
