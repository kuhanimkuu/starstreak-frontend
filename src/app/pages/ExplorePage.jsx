import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FiSearch, FiX, FiZap, FiUsers, FiTrendingUp, FiHash, FiMapPin, FiClock } from "react-icons/fi";
import { MdVerified } from "react-icons/md";
import AppShell from "../AppShell";
import Avatar from "../components/Avatar";
import Feed, { Spinner } from "../components/Feed";
import PostCard from "../components/PostCard";
import FollowButton from "../components/FollowButton";
import { CommunityRow } from "./CommunitiesPage";
import { FlashRow } from "./FlashesPage";
import { fetchSuggestions, fetchTrending, searchPosts, searchUsers, trendingHashtags } from "../lib/api";
import { nearbyCommunities, rankedCommunities, searchCommunities } from "../lib/communities";
import { liveFlashes, upcomingFlashes } from "../lib/flashes";
import { compact } from "../lib/format";
import { supabase } from "../../lib/supabase";
import { useAppSession } from "../AppSession";

const TABS = [
  { id: "posts", label: "Posts" },
  { id: "people", label: "People" },
  { id: "communities", label: "Communities" },
  { id: "flashes", label: "Flashes" },
];

function Section({ title, icon: Icon, children, more }) {
  return (
    <section className="border-b border-line py-4">
      <div className="flex items-center justify-between px-4">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-star">{Icon && <Icon className="text-flare" />} {title}</h2>
        {more}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function PersonRow({ u }) {
  return (
    <Link to={`/profile/${u.username}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-night-800">
      <Avatar size="sm" src={u.avatar_url} name={u.display_name} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 truncate font-bold text-star">{u.display_name || u.username} {u.is_verified && <MdVerified className="text-sky-500" />}</span>
        <span className="block truncate text-sm text-dust">{u.reason || `@${u.username}`}</span>
        {u.bio && <span className="block truncate text-sm text-mist">{u.bio}</span>}
      </span>
      <FollowButton userId={u.firebase_uid} size="sm" />
    </Link>
  );
}

/** People search through user-search (as the app), with the direct query as a fallback. */
async function findPeople(q) {
  try {
    const { data, error } = await supabase.functions.invoke("user-search", { body: { query: q.trim(), limit: 20 } });
    if (!error && Array.isArray(data?.users)) return data.users.filter((u) => u.username);
  } catch { /* fall back */ }
  return searchUsers(q);
}

/** Search results for one query. */
function Results({ q }) {
  const [tab, setTab] = useState("posts");
  const [people, setPeople] = useState(null);
  const [spaces, setSpaces] = useState(null);
  const [flashes, setFlashes] = useState(null);
  const tag = q.startsWith("#") ? q.slice(1).toLowerCase() : null;

  useEffect(() => {
    let live = true;
    findPeople(q).then((r) => live && setPeople(r)).catch(() => live && setPeople([]));
    searchCommunities({ q }).then((r) => live && setSpaces(r)).catch(() => live && setSpaces([]));
    liveFlashes().then((r) => live && setFlashes(r.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())))).catch(() => live && setFlashes([]));
    return () => { live = false; };
  }, [q]);

  const postSearch = useCallback((before) => searchPosts(q, before), [q]);

  return (
    <>
      {tag && (
        <Link to={`/hashtag/${encodeURIComponent(tag)}`} className="flex items-center gap-3 border-b border-line px-4 py-3 hover:bg-night-800">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-accent/15 text-accent"><FiHash /></span>
          <span className="font-bold text-star">See all posts with #{tag}</span>
        </Link>
      )}
      <div className="flex overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} aria-pressed={tab === t.id} className="flex shrink-0 grow justify-center px-4 py-3.5 text-[15px] hover:bg-night-800">
            <span className={`relative ${tab === t.id ? "font-bold text-star" : "text-dust"}`}>
              {t.label}
              {tab === t.id && <span className="absolute -bottom-3.5 left-0 right-0 h-1 rounded-full bg-flare" />}
            </span>
          </button>
        ))}
      </div>
      {tab === "posts" && <Feed key={q} load={postSearch} empty={<p className="px-8 py-16 text-center text-mist">No posts match “{q}”.</p>} />}
      {tab === "people" && (!people ? <Spinner /> : people.length ? people.map((u) => <PersonRow key={u.firebase_uid} u={u} />) : <p className="px-8 py-16 text-center text-mist">No people match “{q}”.</p>)}
      {tab === "communities" && (!spaces ? <Spinner /> : spaces.length ? <div className="space-y-2.5 p-3 sm:p-4">{spaces.map((c) => <CommunityRow key={c.id} c={c} />)}</div> : <p className="px-8 py-16 text-center text-mist">No communities match “{q}”.</p>)}
      {tab === "flashes" && (!flashes ? <Spinner /> : flashes.length ? <div className="space-y-2.5 p-3 sm:p-4">{flashes.map((f) => <FlashRow key={f.id} f={f} />)}</div> : <p className="px-8 py-16 text-center text-mist">No live Flashes match “{q}”.</p>)}
    </>
  );
}

/** Discover (the app's DiscoveryScreen): live now, upcoming, communities for you, near you, people, trending. */
function Discover() {
  const { myId, following } = useAppSession();
  const [flashes, setFlashes] = useState(null);
  const [upcoming, setUpcoming] = useState([]);
  const [spaces, setSpaces] = useState([]);
  const [near, setNear] = useState([]);
  const [people, setPeople] = useState([]);
  const [hot, setHot] = useState(null);
  const [topics, setTopics] = useState([]);
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    liveFlashes().then((l) => setFlashes(l.slice(0, 5))).catch(() => setFlashes([]));
    upcomingFlashes(10).then(setUpcoming).catch(() => {});
    rankedCommunities({ limit: 12 }).then((l) => setSpaces((l || []).slice(0, 6))).catch(() => {});
    trendingHashtags(10).then(setTopics).catch(() => {});
    fetchTrending(0).then((l) => setHot(l.slice(0, 5))).catch(() => setHot([]));
    if (myId) {
      nearbyCommunities(30).then((l) => setNear(l.slice(0, 6))).catch(() => {});
      fetchSuggestions(myId, following, 5).then(setPeople).catch(() => {});
    }
  }, [myId, following]);

  return (
    <>
      {topics.length > 0 && (
        <Section title="Hot Topics" icon={FiHash}>
          <div className="flex flex-wrap gap-2 px-4">
            {topics.map((t) => (
              <Link key={t.tag} to={`/hashtag/${encodeURIComponent(t.tag)}`} className="rounded-full border border-line px-3 py-1.5 text-sm text-star hover:border-accent">
                <span className="text-accent">#{t.tag}</span> <span className="text-xs text-dust">{compact(t.n)}</span>
              </Link>
            ))}
          </div>
        </Section>
      )}
      <Section title="Live now" icon={FiZap} more={<Link to="/flashes" className="text-sm font-semibold text-accent">See all</Link>}>
        {!flashes ? <Spinner /> : flashes.length ? <div className="space-y-2.5 px-3 sm:px-4">{flashes.map((f) => <FlashRow key={f.id} f={f} />)}</div>
          : <p className="px-4 text-sm text-dust">Nothing live right now.</p>}
      </Section>
      {upcoming.length > 0 && (
        <Section title="Upcoming" icon={FiClock}>
          <div className="space-y-2.5 px-3 sm:px-4">{upcoming.slice(0, 4).map((u) => <FlashRow key={u.id} f={u} />)}</div>
        </Section>
      )}
      {spaces.length > 0 && (
        <Section title="Communities for you" icon={FiUsers} more={<Link to="/communities" className="text-sm font-semibold text-accent">See all</Link>}>
          <div className="space-y-2.5 px-3 sm:px-4">{spaces.map((c) => <CommunityRow key={c.id} c={c} />)}</div>
        </Section>
      )}
      {near.length > 0 && (
        <Section title="Near you" icon={FiMapPin}>
          <div className="space-y-2.5 px-3 sm:px-4">{near.map((c) => <CommunityRow key={c.id} c={c} />)}</div>
        </Section>
      )}
      {people.length > 0 && <Section title="People to follow" icon={FiUsers}>{people.map((u) => <PersonRow key={u.firebase_uid} u={u} />)}</Section>}
      <Section title="Trending posts" icon={FiTrendingUp}>
        {!hot ? <Spinner /> : hot.length ? <div className="space-y-3 px-3 sm:px-4">{hot.map((p) => <PostCard key={p.id} post={p} />)}</div>
          : <p className="px-4 text-sm text-dust">Nothing trending yet.</p>}
      </Section>
    </>
  );
}

export default function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") || "").trim();
  const [input, setInput] = useState(q);

  useEffect(() => setInput(q), [q]);

  function submit(e) {
    e.preventDefault();
    const v = input.trim();
    setParams(v ? { q: v } : {});
  }

  return (
    <AppShell title={q ? `${q} – Search` : "Explore"}>
      <div className="sticky top-0 z-30 border-b border-line bg-night-900/85 px-4 py-2 backdrop-blur max-sm:top-[53px]">
        <form onSubmit={submit}>
          <label className="flex items-center gap-3 rounded-full border border-line bg-night-850 px-4 py-2.5 focus-within:border-flare">
            <FiSearch className="text-dust" />
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Search people, posts, #hashtags, communities"
                   className="w-full bg-transparent text-sm text-star placeholder-dust focus:outline-none" maxLength={100} />
            {input && <button type="button" onClick={() => { setInput(""); setParams({}); }} aria-label="Clear search" className="text-dust hover:text-star"><FiX /></button>}
          </label>
        </form>
      </div>
      {q ? <Results key={q} q={q} /> : <Discover />}
    </AppShell>
  );
}
