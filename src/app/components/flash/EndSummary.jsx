import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Avatar from "../Avatar";
import FollowButton from "../FollowButton";
import { archiveFlash, convertFlash, extendFlash, flashWrap, toggleReminder } from "../../lib/flashes";
import { joinCommunity } from "../../lib/api";
import { compact } from "../../lib/format";
import { useAppSession } from "../../AppSession";

/**
 * The "It's over" card of an ended Flash (the app's FlashEndSummary and
 * FlashWrapPanel): how it went, the host's next Flash with Notify me, follow
 * the host, join their community, the prediction result — and, for the host
 * while the decision window is open, extend it, keep it as a community or
 * archive it.
 */
export default function EndSummary({ flash, isOwner, onChanged }) {
  const { notify, requireAccount, isGuest } = useAppSession();
  const [w, setW] = useState(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isGuest) flashWrap(flash.id).then(setW).catch(() => setW(null));
  }, [flash.id, isGuest]);

  async function run(fn, done) {
    setBusy(true);
    try {
      await fn();
      notify(done);
      await onChanged?.();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  const s = w?.host_stats;
  const deciding = isOwner && !flash.is_archived && flash.flash_lifecycle_state !== "converted";
  return (
    <div className="mx-3 my-3 space-y-3 rounded-2xl border border-line bg-night-800 p-4">
      <p className="text-xl font-extrabold text-star">It's over ✨</p>
      {s && (
        <div className="grid grid-cols-3 gap-2 text-center">
          {[["People", s.people], ["Posted", s.posters], ["Reactions", s.reactions], ["Moments", s.moments], ["Joined", s.joins], ["Came back", s.returners]].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-night-850 p-2"><p className="text-lg font-extrabold text-star">{compact(v || 0)}</p><p className="text-[11px] text-dust">{l}</p></div>
          ))}
          {s.busiest_moment && <p className="col-span-3 text-xs text-mist">Busiest moment: {s.busiest_moment}{s.busiest_people ? ` (${s.busiest_people} people)` : ""}</p>}
        </div>
      )}
      {w?.prediction && (
        <p className="rounded-xl bg-night-850 p-3 text-sm text-mist">
          🔮 {w.prediction.question} — <b className="text-star">{w.prediction.answer}</b>. {w.prediction.winners} of {w.prediction.picks} called it{w.prediction.me ? ", including you! 🎉" : "."}
        </p>
      )}
      {w?.host && !w.host.is_me && (
        <div className="flex items-center gap-3">
          <Avatar size="sm" src={w.host.avatar} name={w.host.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-star">{w.host.name}</p>
            <p className="text-xs text-dust">Hosted this Flash</p>
          </div>
          <FollowButton userId={w.host.id} size="sm" />
        </div>
      )}
      {w?.next_flash && (
        <div className="flex items-center gap-3 rounded-xl border border-flare/40 p-3">
          <div className="min-w-0 flex-1">
            <Link to={`/flashes/${w.next_flash.id}`} className="block truncate font-bold text-star hover:underline">Next: {w.next_flash.name}</Link>
            <p className="text-xs text-dust">{new Date(w.next_flash.starts_at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</p>
          </div>
          <button onClick={() => requireAccount("get reminders") && toggleReminder(w.next_flash.id).then((r) => setW({ ...w, next_flash: { ...w.next_flash, ...r } })).catch((e) => notify(e.message, "error"))}
                  className={w.next_flash.reminded ? "btn-ghost !px-3 !py-1.5 text-xs" : "btn-flare !px-3 !py-1.5 text-xs"}>
            {w.next_flash.reminded ? "You'll be notified" : "Notify me"}
          </button>
        </div>
      )}
      {w?.community && (
        <div className="flex items-center gap-3 rounded-xl border border-line p-3">
          <Link to={`/communities/${w.community.id}`} className="min-w-0 flex-1">
            <p className="truncate font-bold text-star">{w.community.name}</p>
            <p className="text-xs text-dust">{compact(w.community.member_count)} members</p>
          </Link>
          {!w.community.is_member && (
            <button disabled={busy} onClick={() => requireAccount("join communities") && run(() => joinCommunity(w.community.id), `Welcome to ${w.community.name}`)}
                    className="btn-flare !px-3 !py-1.5 text-xs">Join</button>
          )}
        </div>
      )}
      {deciding && (
        <div className="space-y-2 border-t border-line pt-3">
          <p className="text-sm font-semibold text-star">What happens to it now?</p>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} onClick={() => run(() => extendFlash(flash.id), "Flash extended")} className="btn-ghost !py-2 text-sm">Extend it</button>
            <button disabled={busy} onClick={() => window.confirm("Make this Flash a permanent community?") && run(() => convertFlash(flash.id), "It's a community now")} className="btn-flare !py-2 text-sm">Keep as a community</button>
            <button disabled={busy} onClick={() => window.confirm("Archive this Flash? Its posts stay readable.") && run(() => archiveFlash(flash.id), "Flash archived")} className="rounded-full border border-line px-4 py-2 text-sm text-mist hover:text-star">Archive</button>
          </div>
        </div>
      )}
    </div>
  );
}
