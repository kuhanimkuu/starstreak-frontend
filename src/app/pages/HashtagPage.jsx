import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import AppShell from "../AppShell";
import Feed from "../components/Feed";
import { BackHeader } from "./PostPage";
import { fetchHashtagPosts, hashtagPostCount } from "../lib/api";
import { compact } from "../lib/format";

const TABS = [
  { id: "top", label: "Top" },
  { id: "latest", label: "Latest" },
];

/** Posts with one #hashtag (the app's HashtagScreen): Top and Latest. */
export default function HashtagPage() {
  const { tag: raw } = useParams();
  const tag = decodeURIComponent(raw || "").replace(/^#/, "").toLowerCase();
  const [tab, setTab] = useState("top");
  const [counted, setCounted] = useState({ tag: null, n: null });
  const count = counted.tag === tag ? counted.n : null;
  const offset = useRef(0);

  useEffect(() => {
    hashtagPostCount(tag).then((n) => setCounted({ tag, n }));
  }, [tag]);

  const load = useCallback(async (before) => {
    if (tab === "latest") return fetchHashtagPosts(tag, { sort: "latest", before });
    if (!before) offset.current = 0;
    const page = await fetchHashtagPosts(tag, { sort: "top", offset: offset.current });
    offset.current += page.length;
    return page;
  }, [tag, tab]);

  return (
    <AppShell title={`#${tag}`}>
      <BackHeader title={`#${tag}`} subtitle={count === null ? null : `${compact(count)} ${count === 1 ? "post" : "posts"}`} />
      <div className="flex border-b border-line">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} aria-pressed={tab === t.id}
                  className="flex flex-1 justify-center py-3.5 text-[15px] transition-colors hover:bg-night-800">
            <span className={`relative ${tab === t.id ? "font-bold text-star" : "text-dust"}`}>
              {t.label}
              {tab === t.id && <span className="absolute -bottom-3.5 left-0 right-0 h-1 rounded-full bg-flare" />}
            </span>
          </button>
        ))}
      </div>
      <Feed key={`${tag}:${tab}`} load={load}
            empty={<p className="px-8 py-16 text-center text-mist">No posts with #{tag} yet.</p>} />
    </AppShell>
  );
}
