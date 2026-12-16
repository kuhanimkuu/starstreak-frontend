import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiZap, FiUsers, FiMapPin, FiPlus, FiStar, FiClock } from "react-icons/fi";
import AppShell from "../AppShell";
import { Spinner } from "../components/Feed";
import { CommunityIcon } from "../components/CommunityIcon";
import { flashType, liveFlashes, myFlashes, nearbyFlashes, toggleReminder, upcomingFlashes } from "../lib/flashes";
import { useCountdown } from "../lib/countdown";
import { compact } from "../lib/format";
import { useAppSession } from "../AppSession";

export function FlashRow({ f }) {
  const { label, tone } = useCountdown(f.expires_at, f.starts_at);
  const t = flashType(f.flash_trigger);
  return (
    <Link to={`/flashes/${f.id}`} className="relative flex gap-3 overflow-hidden rounded-2xl border border-line bg-night-800 p-3 pl-4 transition-colors hover:border-flare/40 hover:bg-night-700/70">
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundImage: `linear-gradient(${t.from}, ${t.to})` }} aria-hidden />
      <CommunityIcon src={f.image_url} name={f.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate font-bold text-star">{f.name}</p>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}>{label}</span>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-dust">
          <span style={{ color: t.from }} className="font-semibold">{t.label}</span>
          <span className="flex items-center gap-1"><FiUsers /> {compact(f.member_count)}</span>
          {f.location_name && <span className="flex items-center gap-1"><FiMapPin /> {f.location_name}</span>}
          {f.category && f.category !== "General" && <span>{f.category}</span>}
        </p>
        {f.rank_reason && <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-flare/90"><FiStar /> {f.rank_reason}</p>}
        {f.description && <p className="mt-1 line-clamp-2 text-sm text-mist">{f.description}</p>}
      </div>
    </Link>
  );
}

/** A scheduled Flash with Notify me (the app's UpcomingFlashesRow). */
function UpcomingCard({ u, onChange }) {
  const { requireAccount, notify } = useAppSession();
  const when = new Date(u.starts_at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="flex w-64 shrink-0 flex-col rounded-2xl border border-sky-400/30 bg-night-800 p-3">
      <Link to={`/flashes/${u.id}`} className="flex items-center gap-2">
        <CommunityIcon src={u.image_url} name={u.name} className="h-10 w-10" />
        <span className="min-w-0">
          <span className="block truncate font-bold text-star">{u.name}</span>
          <span className="flex items-center gap-1 text-xs text-sky-300"><FiClock /> {when}</span>
        </span>
      </Link>
      {u.host_name && <p className="mt-2 truncate text-xs text-dust">Hosted by {u.host_name}</p>}
      <button onClick={() => requireAccount("get reminders") && toggleReminder(u.id).then((r) => onChange({ ...u, ...r })).catch((e) => notify(e.message, "error"))}
              className={`mt-2 ${u.reminded ? "btn-ghost" : "btn-flare"} !py-1.5 text-xs`}>
        {u.reminded ? "You'll be notified" : `Notify me${u.reminder_count ? ` · ${u.reminder_count}` : ""}`}
      </button>
    </div>
  );
}

/** Flashes (the app's FlashCommunitiesScreen): live now, coming up, near you, and yours. */
export default function FlashesPage() {
  const { myId, requireAccount, isGuest } = useAppSession();
  const [tab, setTab] = useState("live");
  const [live, setLive] = useState(null);
  const [upcoming, setUpcoming] = useState([]);
  const [nearby, setNearby] = useState([]);
  const [mine, setMine] = useState(null);

  useEffect(() => {
    liveFlashes().then(setLive).catch(() => setLive([]));
    upcomingFlashes().then(setUpcoming).catch(() => {});
    if (myId) {
      nearbyFlashes().then(setNearby).catch(() => {});
      myFlashes(myId).then(setMine).catch(() => setMine([]));
    }
  }, [myId]);

  const liveIds = new Set((live || []).map((f) => f.id));
  return (
    <AppShell title="Flashes">
      <div className="sticky top-0 z-30 border-b border-line bg-night-900/85 backdrop-blur max-sm:top-[53px]">
        <div className="flex items-center justify-between px-4 pt-3">
          <h1 className="flex items-center gap-2 text-xl font-extrabold"><FiZap className="text-flare" /> Flashes</h1>
          <Link to="/flashes/new" onClick={(e) => !requireAccount("start Flashes") && e.preventDefault()} className="btn-flare !px-4 !py-1.5 text-sm"><FiPlus /> Start one</Link>
        </div>
        <div className="flex">
          {[["live", "Live now"], ["mine", "Your Flashes"]].map(([id, label]) => (
            <button key={id} onClick={() => (id === "live" || requireAccount("see your Flashes")) && setTab(id)} aria-pressed={tab === id}
                    className="flex flex-1 justify-center py-3.5 text-[15px] hover:bg-night-800">
              <span className={`relative ${tab === id ? "font-bold text-star" : "text-dust"}`}>
                {label}
                {tab === id && <span className="absolute -bottom-3.5 left-0 right-0 h-1 rounded-full bg-flare" />}
              </span>
            </button>
          ))}
        </div>
      </div>

      {tab === "live" && (
        <>
          {upcoming.length > 0 && (
            <section className="border-b border-line py-3">
              <h2 className="px-4 text-lg font-extrabold text-star">Next up</h2>
              <div className="mt-2 flex gap-3 overflow-x-auto px-4 pb-1">
                {upcoming.map((u) => <UpcomingCard key={u.id} u={u} onChange={(n) => setUpcoming((l) => l.map((x) => (x.id === n.id ? n : x)))} />)}
              </div>
            </section>
          )}
          {!isGuest && nearby.filter((f) => !liveIds.has(f.id)).length > 0 && (
            <section className="px-3 pt-3 sm:px-4">
              <h2 className="flex items-center gap-2 px-1 text-lg font-extrabold text-star"><FiMapPin className="text-flare" /> Near you</h2>
              <div className="mt-2 space-y-2.5">{nearby.filter((f) => !liveIds.has(f.id)).map((f) => <FlashRow key={f.id} f={f} />)}</div>
            </section>
          )}
          {!live && <Spinner />}
          {live?.length === 0 && <p className="px-8 py-16 text-center text-mist">No Flashes live right now. Check back soon.</p>}
          {live?.length > 0 && <div className="space-y-2.5 p-3 sm:p-4">{live.map((f) => <FlashRow key={f.id} f={f} />)}</div>}
        </>
      )}
      {tab === "mine" && (
        !mine ? <Spinner /> : mine.length === 0 ? <p className="px-8 py-16 text-center text-mist">You haven't joined any Flashes.</p>
          : <div className="space-y-2.5 p-3 sm:p-4">{mine.map((f) => <FlashRow key={f.id} f={f} />)}</div>
      )}
    </AppShell>
  );
}
