import { useEffect, useState } from "react";

/**
 * Time left on a Flash. Red only appears in the last 5 minutes (as the app);
 * before that it wears the Flash type's colour.
 */
export function useCountdown(expiresAt, startsAt = null) {
  const [now, setNow] = useState(() => Date.now());
  const ms = expiresAt ? new Date(expiresAt).getTime() - now : null;
  const fast = ms != null && ms < 3600000;
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), fast ? 1000 : 30000);
    return () => clearInterval(t);
  }, [fast]);
  if (startsAt && new Date(startsAt).getTime() > now) {
    return { label: "Upcoming", tone: "bg-sky-500/15 text-sky-300", over: false, upcoming: true, ms };
  }
  if (ms == null) return { label: "Live", tone: "bg-emerald-500/15 text-emerald-400", over: false, ms };
  if (ms <= 0) return { label: "Ended", tone: "bg-night-700 text-dust", over: true, ms };
  const h = ms / 3600000;
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const label = h >= 24 ? `${Math.floor(h / 24)}d ${Math.floor(h % 24)}h left` : h >= 1 ? `${Math.floor(h)}h ${m}m left` : `${m}:${String(s).padStart(2, "0")} left`;
  const tone = ms < 5 * 60000 ? "bg-red-500/20 text-red-400 animate-pulse" : "bg-flare/15 text-flare";
  return { label, tone, over: false, ms };
}
