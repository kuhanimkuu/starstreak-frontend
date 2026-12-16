import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiSearch, FiUsers, FiLock, FiX, FiPlus, FiMapPin, FiStar } from "react-icons/fi";
import { CommunityIcon } from "../components/CommunityIcon";
import AppShell from "../AppShell";
import { Spinner } from "../components/Feed";
import { COMMUNITY_CATEGORIES, fetchMyCommunities } from "../lib/api";
import { COMMUNITY_TYPES, nearbyCommunities, rankedCommunities, searchCommunities } from "../lib/communities";
import { compact } from "../lib/format";
import { useAppSession } from "../AppSession";

const TYPE_LABEL = { local: "Local", regional: "Regional", private: "Private" };

export function CommunityRow({ c }) {
  const locked = c.type === "private" || c.visibility === "inviteOnly";
  return (
    <Link to={`/communities/${c.id}`} className="flex gap-3 rounded-2xl border border-line bg-night-800 p-3 transition-colors hover:border-flare/40 hover:bg-night-700/70">
      <CommunityIcon src={c.image_url} name={c.name} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate font-bold text-star">
          {c.name} {locked && <FiLock className="shrink-0 text-xs text-dust" aria-label="Private" />}
        </p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-dust">
          <FiUsers /> {compact(c.member_count)} members
          {TYPE_LABEL[c.type] && <span>· {TYPE_LABEL[c.type]}{c.location_name ? ` · ${c.location_name}` : ""}</span>}
          {c.category && <span>· {c.category}</span>}
        </p>
        {c.rank_reason && <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-flare/90"><FiStar /> {c.rank_reason}</p>}
        {c.description && <p className="mt-1 line-clamp-2 text-sm text-mist">{c.description}</p>}
      </div>
    </Link>
  );
}

function Section({ title, subtitle, icon: Icon, list }) {
  if (!list?.length) return null;
  return (
    <section className="px-3 pt-4 sm:px-4">
      <h2 className="flex items-center gap-2 px-1 text-lg font-extrabold text-star">{Icon && <Icon className="text-flare" />} {title}</h2>
      {subtitle && <p className="px-1 text-sm text-dust">{subtitle}</p>}
      <div className="mt-2 space-y-2.5">{list.map((c) => <CommunityRow key={c.id} c={c} />)}</div>
    </section>
  );
}

/**
 * Communities (the app's CommunitiesListScreen): yours, then discovery —
 * recommended by the ranking engine, nearby, and popular — with search,
 * category and type filters.
 */
export default function CommunitiesPage() {
  const { myId, requireAccount, isGuest } = useAppSession();
  const [tab, setTab] = useState(isGuest ? "discover" : "mine");
  const [mine, setMine] = useState(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState(null);
  const [type, setType] = useState(null);
  const [found, setFound] = useState(null);
  const [ranked, setRanked] = useState(null);
  const [nearby, setNearby] = useState([]);

  useEffect(() => {
    if (!myId) return;
    fetchMyCommunities(myId)
      .then((list) => {
        setMine(list);
        if (!list.length) setTab("discover");
      })
      .catch(() => setMine([]));
  }, [myId]);

  // Discovery sections (once).
  useEffect(() => {
    if (tab !== "discover") return;
    rankedCommunities().then((r) => setRanked(r || [])).catch(() => setRanked([]));
    if (myId) nearbyCommunities().then(setNearby).catch(() => {});
  }, [tab, myId]);

  // Search / filtered list.
  const filtering = !!(q.trim() || category || type);
  useEffect(() => {
    if (tab !== "discover") return;
    let live = true;
    const t = setTimeout(() => {
      searchCommunities({ q, category, type }).then((r) => live && setFound(r)).catch(() => live && setFound([]));
    }, filtering ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [tab, q, category, type, filtering]);

  const mineIds = new Set((mine || []).map((c) => c.id));
  const notMine = (list) => (list || []).filter((c) => !mineIds.has(c.id));

  return (
    <AppShell title="Communities">
      <div className="sticky top-0 z-30 border-b border-line bg-night-900/85 backdrop-blur max-sm:top-[53px]">
        <div className="flex items-center justify-between px-4 pt-3">
          <h1 className="text-xl font-extrabold">Communities</h1>
          <Link to="/communities/new" onClick={(e) => !requireAccount("create communities") && e.preventDefault()}
                className="btn-flare !px-4 !py-1.5 text-sm"><FiPlus /> Create</Link>
        </div>
        <div className="flex">
          {[["mine", "Your communities"], ["discover", "Discover"]].map(([id, label]) => (
            <button key={id} onClick={() => (id === "discover" || requireAccount("see your communities")) && setTab(id)} aria-pressed={tab === id}
                    className="flex flex-1 justify-center py-3.5 text-[15px] hover:bg-night-800">
              <span className={`relative ${tab === id ? "font-bold text-star" : "text-dust"}`}>
                {label}
                {tab === id && <span className="absolute -bottom-3.5 left-0 right-0 h-1 rounded-full bg-flare" />}
              </span>
            </button>
          ))}
        </div>
      </div>

      {tab === "mine" && (
        !mine ? <Spinner /> : mine.length === 0 ? (
          <div className="px-8 py-16 text-center">
            <p className="text-2xl font-extrabold">No communities yet</p>
            <p className="mt-2 text-mist">Find spaces for the things you love.</p>
            <button onClick={() => setTab("discover")} className="btn-flare mt-6 !py-2.5 text-sm">Discover communities</button>
          </div>
        ) : (
          <div className="space-y-2.5 p-3 sm:p-4">{mine.map((c) => <CommunityRow key={c.id} c={c} />)}</div>
        )
      )}

      {tab === "discover" && (
        <>
          <div className="space-y-3 border-b border-line px-4 py-3">
            <label className="flex items-center gap-3 rounded-full border border-line bg-night-850 px-4 py-2.5 focus-within:border-flare">
              <FiSearch className="text-dust" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search communities..." maxLength={80}
                     className="w-full bg-transparent text-sm text-star placeholder-dust focus:outline-none" />
              {q && <button onClick={() => setQ("")} aria-label="Clear" className="text-dust hover:text-star"><FiX /></button>}
            </label>
            <div className="flex flex-wrap gap-2">
              <select value={category || ""} onChange={(e) => setCategory(e.target.value || null)} aria-label="Category"
                      className="rounded-full border border-line bg-night-850 px-3 py-1.5 text-sm text-star">
                <option value="">All Categories</option>
                {COMMUNITY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={type || ""} onChange={(e) => setType(e.target.value || null)} aria-label="Type"
                      className="rounded-full border border-line bg-night-850 px-3 py-1.5 text-sm text-star">
                <option value="">All Types</option>
                {COMMUNITY_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
          </div>

          {filtering ? (
            !found ? <Spinner /> : found.length === 0 ? (
              <div className="px-8 py-16 text-center">
                <p className="text-xl font-extrabold">No communities found</p>
                <p className="mt-2 text-mist">Try adjusting your search or filters</p>
              </div>
            ) : <div className="space-y-2.5 p-3 sm:p-4">{found.map((c) => <CommunityRow key={c.id} c={c} />)}</div>
          ) : (
            <div className="pb-6">
              {ranked === null && <Spinner />}
              <Section title="Recommended For You" subtitle="Based on your activity" icon={FiStar} list={notMine(ranked).slice(0, 8)} />
              <Section title="Nearby" subtitle="Communities in your area" icon={FiMapPin} list={notMine(nearby).slice(0, 6)} />
              <Section title="Popular right now" subtitle="The biggest communities on Starstreak" icon={FiUsers}
                       list={notMine(found).filter((c) => !(ranked || []).some((r) => r.id === c.id)).slice(0, 20)} />
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
