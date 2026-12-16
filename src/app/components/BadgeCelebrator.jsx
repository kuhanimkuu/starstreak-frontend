import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiX } from "react-icons/fi";
import { supabase } from "../../lib/supabase";
import { BadgeImage } from "./Badges";
import { markBadgesSeen, unseenBadges } from "../lib/people";
import { useAppSession } from "../AppSession";

const DAY_KEY = "ss_active_day";

/**
 * "You earned a badge" (the app's BadgeCelebrator): new badges slide down one
 * at a time, then are marked seen. Each award pings the person's own live
 * topic (me:<my_live_key>); we also look when the tab opens or comes back.
 * Also records the day as active, once per day (days-active badges).
 */
export default function BadgeCelebrator() {
  const { myId, me } = useAppSession();
  const [queue, setQueue] = useState([]);

  const check = useCallback(async () => {
    const list = await unseenBadges().catch(() => []);
    if (!list.length) return;
    setQueue((q) => [...q, ...list.filter((b) => !q.some((x) => x.id === b.id))]);
    markBadgesSeen(list.map((b) => b.id)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!myId) return undefined;
    const touch = () => {
      const today = new Date().toISOString().slice(0, 10);
      if (localStorage.getItem(DAY_KEY) === `${myId}:${today}`) return;
      supabase.rpc("touch_active_day").then(({ error }) => !error && localStorage.setItem(DAY_KEY, `${myId}:${today}`));
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      touch();
      check();
    };
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    let channel = null;
    let timer = null;
    supabase.rpc("my_live_key").then(({ data: key }) => {
      if (typeof key !== "string") return;
      channel = supabase.channel(`me:${key}`).on("broadcast", { event: "changed" }, () => {
        clearTimeout(timer);
        timer = setTimeout(check, 1000);
      }).subscribe();
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [myId, check]);

  const b = queue[0];
  useEffect(() => {
    if (!b) return undefined;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), 7000);
    return () => clearTimeout(t);
  }, [b]);

  if (!b) return null;
  return (
    <div className="fixed inset-x-0 top-3 z-[95] flex justify-center px-3" role="status" aria-live="polite">
      <div className="flex w-full max-w-md animate-fade-up items-center gap-3 rounded-2xl border border-flare/50 bg-night-850 p-3 shadow-night">
        <BadgeImage b={b} size={56} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-flare">You earned a badge 🎉</p>
          <p className="truncate font-extrabold text-star">{b.name}</p>
          <p className="line-clamp-2 text-xs text-mist">{b.context || b.description}</p>
          {me?.username && <Link to={`/profile/${me.username}`} onClick={() => setQueue((q) => q.slice(1))} className="text-xs font-semibold text-accent">See your badges</Link>}
        </div>
        <button onClick={() => setQueue((q) => q.slice(1))} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
      </div>
    </div>
  );
}
