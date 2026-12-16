import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FiArrowUp, FiArrowDown, FiCornerDownRight, FiMoreHorizontal, FiSend, FiImage, FiX, FiZap, FiTrendingUp, FiClock, FiTrash2,
  FiExternalLink, FiShare2, FiStar,
} from "react-icons/fi";
import Avatar from "./Avatar";
import RichText from "./RichText";
import PostMedia from "./PostMedia";
import Poll from "./Poll";
import MentionTextarea from "./MentionTextarea";
import ShareSheet from "./ShareSheet";
import { Menu } from "./PostCard";
import { Spinner } from "./Feed";
import { ReactionFaces, ReactionTray } from "./Reactions";
import { AnnouncementFrame, AnnouncementPicker, RoleBadge } from "./Announcement";
import { parseMedia, safeUrl } from "../lib/media";
import { compact, fullDate, timeAgo } from "../lib/format";
import { setPostAnnouncement } from "../lib/api";
import { setMyReaction, useReactions } from "../lib/reactions";
import { openComposer } from "../lib/compose";
import { usableStickerPacks } from "../lib/creators";
import { useAppSession } from "../AppSession";

/** How deep replies indent before "Continue thread" (as the app). */
const MAX_DEPTH = 4;
const SORTS = [
  { id: "hot", label: "Hot", icon: FiZap },
  { id: "new", label: "New", icon: FiClock },
  { id: "top", label: "Top", icon: FiTrendingUp },
];

const listOf = (x) => (Array.isArray(x) ? x : []);
const scoreOf = (n) => listOf(n.likes).length - listOf(n.dislikes).length;

/** One message in the thread: a post (top level) or a reply. */
function Message({ node, depth, adapter, canInteract, onBlocked, onReply, replyCount, collapsed, onToggle, onChanged, onRemoved }) {
  const { myId, notify } = useAppSession();
  const navigate = useNavigate();
  const isPost = depth === 0;
  const [item, setItem] = useState(node);
  const [menu, setMenu] = useState(false);
  const [tray, setTray] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const summary = useReactions(isPost ? adapter.reactionKind : null, isPost ? item.id : null);
  const likes = listOf(item.likes);
  const dislikes = listOf(item.dislikes);
  const vote = likes.includes(myId) ? "up" : dislikes.includes(myId) ? "down" : null;
  const anonymous = !!item.is_anonymous;
  const mine = item.is_mine ?? (!!myId && item.author_id === myId);
  const name = anonymous ? "Anonymous" : item.author_name || "Starstreak user";
  const role = !anonymous && adapter.roleOf ? adapter.roleOf(item.author_id) : null;
  const media = useMemo(() => (isPost ? parseMedia(item.media_urls) : null), [isPost, item.media_urls]);
  const sticker = safeUrl(item.sticker_url);

  async function cast(dir) {
    if (!canInteract) return onBlocked();
    const next = vote === dir ? null : dir;
    const before = item;
    const without = (l) => l.filter((x) => x !== myId);
    setItem({ ...item, likes: next === "up" ? [...without(likes), myId] : without(likes), dislikes: next === "down" ? [...without(dislikes), myId] : without(dislikes) });
    try {
      if (isPost) {
        if (next === "up" || (next === null && vote === "up")) await adapter.like(item, myId, next === "up");
        else await adapter.dislike(item, myId, next === "down");
        if (next !== "up" && summary.mine) setMyReaction(adapter.reactionKind, item.id, null).catch(() => {});
      } else {
        const stored = await adapter.comments.vote(item, next, vote);
        if (stored) setItem((x) => ({ ...x, ...stored }));
      }
    } catch (e) {
      setItem(before);
      notify(e.message, "error");
    }
  }

  async function pick(emoji) {
    setTray(false);
    if (vote !== "up") await cast("up");
    setMyReaction(adapter.reactionKind, item.id, emoji).catch((e) => notify(e.message, "error"));
  }

  async function remove() {
    if (!window.confirm(isPost ? "Delete this post? Its replies go with it. This can't be undone." : "Delete this reply?")) return;
    try {
      if (isPost) await adapter.remove(item, myId);
      else await adapter.comments.remove(item);
      onRemoved(item.id);
    } catch (e) {
      notify(e.message, "error");
    }
  }

  const items = [];
  if (isPost) items.push({ icon: FiExternalLink, label: "Open post", onClick: () => navigate(adapter.path(item)) });
  if (isPost) items.push({ icon: FiShare2, label: "Share post", onClick: () => setSharing(true) });
  if (isPost && mine && !anonymous && adapter.canAnnounce?.(myId)) {
    items.push({ icon: FiStar, label: item.announcement ? "Change announcement" : "Post as announcement", onClick: () => setAnnouncing(true) });
  }
  if (isPost && adapter.canPin?.(myId)) {
    items.push({
      icon: FiStar, label: item.is_pinned ? "Unpin post" : "Pin post",
      onClick: () => adapter.pin(item, !item.is_pinned).then(() => { setItem((x) => ({ ...x, is_pinned: !x.is_pinned })); onChanged(); }).catch((e) => notify(e.message, "error")),
    });
  }
  if (mine || adapter.canModerate?.(myId)) items.push({ icon: FiTrash2, label: isPost ? "Delete post" : "Delete reply", danger: true, onClick: remove });

  const body = (
    <div className={`relative flex gap-2.5 py-2.5 ${isPost ? "px-4" : "pr-4"}`}>
      <Avatar size={isPost ? "sm" : "xs"} anonymous={anonymous} src={item.author_avatar_url} name={name} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 text-sm">
          <span className="font-bold text-star">{name}</span>
          {!item.announcement && <RoleBadge role={role} />}
          {item.is_pinned && <span className="text-[11px] font-bold text-flare">📌</span>}
          <time className="text-xs text-dust" dateTime={item.created_at} title={fullDate(item.created_at)}>{timeAgo(item.created_at)}</time>
          {items.length > 0 && (
            <span className="relative ml-auto">
              <button onClick={() => setMenu((v) => !v)} className="grid h-7 w-7 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="More"><FiMoreHorizontal /></button>
              {menu && <Menu items={items} onClose={() => setMenu(false)} />}
            </span>
          )}
        </div>
        {item.content && <RichText text={item.content} className="mt-0.5 text-[15px] leading-6 text-star" />}
        {sticker && <img src={sticker} alt="Sticker" loading="lazy" className="mt-1 h-24 w-24 object-contain" />}
        {isPost && item.poll && <div className="mt-2"><Poll poll={item.poll} canVote={() => canInteract || (onBlocked(), false)} vote={(o) => adapter.vote(item, o, myId)} /></div>}
        {isPost && <div className="-mx-5"><PostMedia media={media} /></div>}
        <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-dust">
          <button onClick={() => cast("up")} aria-pressed={vote === "up"} aria-label="Like"
                  onContextMenu={isPost ? (e) => { e.preventDefault(); if (canInteract) setTray(true); else onBlocked(); } : undefined}
                  title={isPost ? "Like · right-click for reactions" : "Like"}
                  className={`flex items-center gap-1 rounded-full px-2 py-1 ${vote === "up" ? "bg-flare/15 text-flare" : "hover:bg-night-700"}`}>
            {isPost && summary.mine && vote === "up" ? <span className="text-sm leading-none">{summary.mine}</span> : <FiArrowUp />} {compact(likes.length)}
          </button>
          <button onClick={() => cast("down")} aria-pressed={vote === "down"} aria-label="Dislike"
                  className={`flex items-center gap-1 rounded-full px-2 py-1 ${vote === "down" ? "bg-slate-400/15 text-slate-300" : "hover:bg-night-700"}`}>
            <FiArrowDown /> {dislikes.length > 0 && compact(dislikes.length)}
          </button>
          {isPost && (
            <button onClick={() => (canInteract ? setTray(true) : onBlocked())} className="rounded-full px-2 py-1 hover:bg-night-700" aria-label="React">😊</button>
          )}
          {isPost && <ReactionFaces summary={summary} likeCount={likes.length} />}
          <button onClick={() => (canInteract ? onReply(item) : onBlocked())} className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-night-700">
            <FiCornerDownRight /> Reply
          </button>
          {replyCount > 0 && (
            <button onClick={onToggle} className="rounded-full px-2 py-1 hover:bg-night-700">
              {collapsed ? `Show ${replyCount} ${replyCount === 1 ? "reply" : "replies"}` : "Hide replies"}
            </button>
          )}
        </div>
      </div>
      {tray && (
        <ReactionTray spaceKind={adapter.space?.kind} spaceId={adapter.space?.id} current={summary.mine || (vote === "up" ? "❤️" : null)}
                      onPick={pick} onClear={() => { setTray(false); if (vote === "up") cast("up"); setMyReaction(adapter.reactionKind, item.id, null).catch(() => {}); }}
                      onClose={() => setTray(false)} />
      )}
      {sharing && <ShareSheet post={item} media={media} url={() => adapter.shareUrl(item)} onClose={() => setSharing(false)} />}
      {announcing && (
        <AnnouncementPicker current={item.announcement} onClose={() => setAnnouncing(false)}
                            onPick={async (k) => {
                              try {
                                const r = await setPostAnnouncement(adapter.announceKind, item.id, k || null);
                                setItem((x) => ({ ...x, announcement: r?.announcement ?? (k || null), announcement_role: r?.role ?? x.announcement_role }));
                                setAnnouncing(false);
                              } catch (e) {
                                notify(e.message || "Couldn't save that. Try again.", "error");
                              }
                            }} />
      )}
    </div>
  );

  return isPost && item.announcement
    ? <div className="px-3 py-2"><AnnouncementFrame announcement={item.announcement} role={item.announcement_role}><div className="bg-night-800">{body}</div></AnnouncementFrame></div>
    : body;
}

/**
 * A conversation, Reddit style (the app's FlashThreadView): posts at the top
 * level, replies nested under them with thread lines, sorted Hot / New / Top,
 * and a bar at the bottom to post or reply. Used by Flashes and by
 * communities in thread mode.
 *
 * `canInteract`: joined (and, for a Flash, live); otherwise `onBlocked` explains.
 */
export default function ThreadView({ adapter, canInteract, onBlocked, placeholder = "Say something…", live = false, focusId = null, refreshKey = 0 }) {
  const { me, myId, notify, isGuest, requireAccount } = useAppSession();
  const [posts, setPosts] = useState(null);
  const [replies, setReplies] = useState([]);
  const [sort, setSort] = useState("hot");
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [replyTo, setReplyTo] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(0);
  const [loadedAt, setLoadedAt] = useState(() => Date.now()); // "now" for Hot, as of the last load
  const [stickers, setStickers] = useState(null); // null = closed; [] = loading/empty
  const known = useRef(new Set());
  const box = useRef(null);

  const load = useCallback(async (quiet = false) => {
    try {
      let all = [];
      let before = null;
      for (let i = 0; i < 5; i++) {
        const page = await adapter.fetchPage(before);
        all = all.concat(page.filter((p) => !all.some((x) => x.id === p.id)));
        const cursor = page.cursor !== undefined ? page.cursor : page[page.length - 1]?.created_at;
        if ((page.fetched ?? page.length) < 20 || !cursor) break;
        before = cursor;
      }
      // Replies are about people: guests see counts and the sign-up sheet (as the app).
      const reps = adapter.comments.fetchForPosts && !isGuest ? await adapter.comments.fetchForPosts(all.map((p) => p.id)) : [];
      const ids = [...all.map((p) => p.id), ...reps.map((r) => r.id)];
      if (quiet && known.current.size) setFresh((n) => n + ids.filter((id) => !known.current.has(id)).length);
      known.current = new Set(ids);
      setPosts(all);
      setReplies(reps.filter((r) => !r.is_deleted));
      setLoadedAt(Date.now());
    } catch (e) {
      if (!quiet) {
        setPosts([]);
        notify(e.message, "error");
      }
    }
  }, [adapter, notify, isGuest]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (refreshKey) load(true);
  }, [refreshKey, load]);

  // Live: check for new messages every 15 s while the tab is open.
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(() => document.visibilityState === "visible" && load(true), 15000);
    return () => clearInterval(t);
  }, [live, load]);

  useEffect(() => {
    const posted = (e) => e.detail?._space?.id === adapter.space?.id && load(true);
    window.addEventListener("ss:posted", posted);
    return () => window.removeEventListener("ss:posted", posted);
  }, [adapter.space?.id, load]);

  const tree = useMemo(() => {
    const byParent = new Map();
    for (const r of replies) {
      const key = r.parent_comment_id || `post:${r.post_id}`;
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(r);
    }
    const now = loadedAt;
    const countUnder = (key) => (byParent.get(key) || []).reduce((n, c) => n + 1 + countUnder(c.id), 0);
    const hot = (n, key) => (scoreOf(n) + countUnder(key) * 0.5 + 1) / Math.pow((now - new Date(n.created_at).getTime()) / 3600000 + 2, 1.5);
    const sorter = (getKey) => (a, b) => {
      if (sort === "new") return new Date(b.created_at) - new Date(a.created_at);
      if (sort === "top") return scoreOf(b) - scoreOf(a) || new Date(b.created_at) - new Date(a.created_at);
      return hot(b, getKey(b)) - hot(a, getKey(a));
    };
    return { byParent, countUnder, sorter };
  }, [replies, sort, loadedAt]);

  function send(stickerUrl = null) {
    if (!canInteract) return onBlocked();
    const t = text.trim();
    if ((!t && !stickerUrl) || busy) return;
    setStickers(null);
    setBusy(true);
    const done = () => {
      setText("");
      setReplyTo(null);
      load(true);
    };
    const job = replyTo
      ? adapter.comments.create(posts.find((p) => p.id === (replyTo.post_id || replyTo.discussion_id)) || { id: replyTo.post_id || replyTo.discussion_id },
        { content: t, parentId: replyTo.isPost ? null : replyTo.id, parent: replyTo.isPost ? null : replyTo, me, myId, stickerUrl })
      : adapter.create({ me, myId, content: t });
    Promise.resolve(job).then(done).catch((e) => notify(e.message, "error")).finally(() => setBusy(false));
  }

  function reply(node, isPost) {
    setReplyTo({ ...node, isPost, post_id: isPost ? node.id : node.post_id || node.discussion_id });
    box.current?.focus();
  }

  const remove = (id) => {
    setPosts((ps) => ps.filter((p) => p.id !== id));
    setReplies((rs) => rs.filter((r) => r.id !== id && r.parent_comment_id !== id));
  };

  function renderReplies(parentKey, depth, postId) {
    const kids = [...(tree.byParent.get(parentKey) || [])].sort(tree.sorter((x) => x.id));
    return kids.map((r) => {
      const count = tree.countUnder(r.id);
      const hidden = collapsed.has(r.id);
      return (
        <div key={r.id} className="relative pl-4" style={{ marginLeft: depth === 1 ? "2.75rem" : "1rem" }}>
          <button onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
                  className="absolute bottom-0 left-0 top-0 w-3 before:absolute before:bottom-0 before:left-1 before:top-0 before:w-px before:bg-line hover:before:bg-flare"
                  aria-label={hidden ? "Expand thread" : "Collapse thread"} />
          <Message node={r} depth={depth} adapter={adapter} canInteract={canInteract} onBlocked={onBlocked}
                   onReply={(n) => reply(n, false)} replyCount={count} collapsed={hidden}
                   onToggle={() => setCollapsed((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
                   onChanged={() => load(true)} onRemoved={remove} />
          {!hidden && count > 0 && (depth >= MAX_DEPTH ? (
            <Link to={`${adapter.path({ id: postId, community_id: adapter.space?.id })}?thread=${r.id}`} className="mb-2 ml-8 inline-block text-xs font-semibold text-accent hover:underline">
              Continue thread →
            </Link>
          ) : renderReplies(r.id, depth + 1, postId))}
        </div>
      );
    });
  }

  if (!posts) return <Spinner />;
  const top = [...posts].sort((a, b) => Number(!!b.is_pinned) - Number(!!a.is_pinned) || tree.sorter((x) => `post:${x.id}`)(a, b));
  const shownPosts = focusId ? [] : top;
  const focusReply = focusId ? replies.find((r) => r.id === focusId) : null;

  return (
    <div className="relative">
      <div className="sticky top-[53px] z-20 flex items-center gap-1 border-b border-line bg-night-900/90 px-3 py-2 backdrop-blur sm:top-[57px]">
        {SORTS.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setSort(id)} aria-pressed={sort === id}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ${sort === id ? "bg-flare/15 text-flare" : "text-mist hover:bg-night-800"}`}>
            <Icon /> {label}
          </button>
        ))}
        {fresh > 0 && (
          <button onClick={() => { setFresh(0); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="ml-auto rounded-full bg-flare px-3 py-1 text-xs font-bold text-night-950">
            {fresh} new
          </button>
        )}
      </div>

      {focusReply && (
        <div className="py-2">
          <Message node={focusReply} depth={1} adapter={adapter} canInteract={canInteract} onBlocked={onBlocked} onReply={(n) => reply(n, false)}
                   replyCount={tree.countUnder(focusReply.id)} collapsed={false} onToggle={() => {}} onChanged={() => load(true)} onRemoved={remove} />
          {renderReplies(focusReply.id, 2, focusReply.post_id)}
        </div>
      )}
      {!focusId && shownPosts.length === 0 && <p className="px-8 py-16 text-center text-mist">Nothing posted yet. Start the conversation.</p>}
      {shownPosts.map((p) => {
        const key = `post:${p.id}`;
        const count = tree.countUnder(key);
        const hidden = collapsed.has(p.id);
        return (
          <div key={p.id} className="border-b border-line">
            <Message node={p} depth={0} adapter={adapter} canInteract={canInteract} onBlocked={onBlocked}
                     onReply={(n) => reply(n, true)} replyCount={count} collapsed={hidden}
                     onToggle={() => setCollapsed((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}
                     onChanged={() => load(true)} onRemoved={remove} />
            {!hidden && renderReplies(key, 1, p.id)}
            {isGuest && (p.comment_count || 0) > 0 && (
              <button onClick={() => requireAccount("read replies")} className="mb-2 ml-[3.75rem] text-xs font-semibold text-accent hover:underline">
                View {p.comment_count} {p.comment_count === 1 ? "reply" : "replies"}
              </button>
            )}
          </div>
        );
      })}
      <div className="h-28" />

      {/* The bar pinned at the bottom: post, or reply to the message picked with "Reply". */}
      <div className="sticky bottom-16 z-20 border-t border-line bg-night-900/95 px-3 py-2 backdrop-blur sm:bottom-0">
        {replyTo && (
          <div className="mb-1.5 flex items-center gap-2 text-xs text-mist">
            <FiCornerDownRight /> Replying to <b className="text-star">{replyTo.is_anonymous ? "Anonymous" : replyTo.author_name}</b>
            <button onClick={() => setReplyTo(null)} className="ml-auto grid h-6 w-6 place-items-center rounded-full hover:bg-night-700" aria-label="Cancel reply"><FiX /></button>
          </div>
        )}
        {stickers && (
          <div className="mb-2 max-h-48 overflow-y-auto rounded-2xl border border-line bg-night-850 p-2">
            {stickers.length === 0 ? <p className="p-2 text-xs text-dust">No sticker packs yet. Make one in Settings → Stickers & avatars.</p>
              : stickers.map((p) => (
                <div key={p.id} className="mb-1">
                  <p className="px-1 text-[11px] font-semibold text-dust">{p.name}</p>
                  <div className="flex flex-wrap gap-1">
                    {(p.stickers || []).map((st) => (
                      <button key={st.id} onClick={() => send(st.url)} className="h-12 w-12 rounded-lg p-0.5 hover:bg-night-700" aria-label="Send sticker">
                        <img src={st.url} alt="" className="h-full w-full object-contain" />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          {replyTo && (
            <button onClick={() => (stickers ? setStickers(null) : (setStickers([]), usableStickerPacks().then(setStickers)))}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-flare hover:bg-flare/10" aria-label="Stickers" title="Reply with a sticker">
              🙂
            </button>
          )}
          {!replyTo && adapter.space && (
            <button onClick={() => (canInteract ? openComposer({ space: adapter.space }) : onBlocked())}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-flare hover:bg-flare/10" aria-label="Photos, videos and more" title="Photos, videos, polls">
              <FiImage />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <MentionTextarea ref={box} value={text} onChange={setText} onSubmit={() => send()} rows={1} maxLength={2000}
                             onFocus={() => !canInteract && onBlocked()}
                             placeholder={replyTo ? "Write a reply…" : placeholder}
                             className="max-h-40 w-full resize-none rounded-2xl border border-night-600 bg-night-850 px-4 py-2.5 text-sm text-star placeholder-dust focus:border-flare focus:outline-none" />
          </div>
          <button onClick={() => send()} disabled={!text.trim() || busy} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-flare-gradient text-night-950 disabled:opacity-40" aria-label="Send">
            <FiSend />
          </button>
        </div>
      </div>
    </div>
  );
}
