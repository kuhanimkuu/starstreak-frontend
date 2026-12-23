import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FiHeart, FiMessageCircle, FiShare2, FiMoreHorizontal, FiThumbsDown, FiTrendingUp,
  FiSlash, FiLink, FiTrash2, FiUserX, FiRepeat, FiUsers, FiBookmark, FiFlag, FiBellOff, FiBell,
  FiVolumeX, FiVolume2, FiUser, FiZap, FiStar, FiMapPin,
} from "react-icons/fi";
import { MdVerified } from "react-icons/md";
import Avatar from "./Avatar";
import RichText from "./RichText";
import PostMedia from "./PostMedia";
import Poll from "./Poll";
import ReportDialog from "./ReportDialog";
import RepostPreview from "./RepostPreview";
import ShareSheet from "./ShareSheet";
import { ReactionFaces, ReactionTray } from "./Reactions";
import { AnnouncementFrame, AnnouncementPicker, RoleBadge } from "./Announcement";
import { parseMedia } from "../lib/media";
import { compact, timeAgo, fullDate } from "../lib/format";
import { hidePost, blockUser, recordView, setPostAnnouncement } from "../lib/api";
import { setMyReaction, useReactions } from "../lib/reactions";
import { feedAdapter } from "../lib/adapters";
import { useAppSession } from "../AppSession";
import { OfficialAvatar, OfficialBadge, OfficialCheck, OFFICIAL_CARD, OFFICIAL_STRIPE } from "../../components/Official";

const TRUNCATE = 400; // characters before "Read more" (as in the app)
const HOLD_MS = 450;

export function Menu({ items, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const away = (e) => !ref.current?.contains(e.target) && onClose();
    const esc = (e) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  return (
    <div ref={ref} role="menu" onClick={(e) => e.stopPropagation()}
         className="absolute right-0 top-8 z-30 w-64 overflow-hidden rounded-2xl border border-line bg-night-800 py-1 shadow-night">
      {items.map(({ icon: Icon, label, sub, onClick, danger }) => (
        <button key={label} role="menuitem" onClick={() => { onClose(); onClick(); }}
                className={`flex w-full items-start gap-3 px-4 py-2.5 text-left text-sm hover:bg-night-700 ${danger ? "text-red-400" : "text-star"}`}>
          <Icon className="mt-0.5 shrink-0" />
          <span>
            {label}
            {sub && <span className="block text-xs text-dust">{sub}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Engagement pill, as in the app (rounded 14, tinted when active). */
function Pill({ icon: Icon, count, active, tone, label, onClick, onHold, showZero = true, emoji }) {
  const tones = {
    like: "border-red-500/25 bg-red-500/10 text-red-400",
    dislike: "border-slate-400/25 bg-slate-400/10 text-slate-300",
  };
  const timer = useRef(null);
  const held = useRef(false);
  const start = () => {
    if (!onHold) return;
    held.current = false;
    timer.current = setTimeout(() => {
      held.current = true;
      onHold();
    }, HOLD_MS);
  };
  const stop = () => clearTimeout(timer.current);
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        if (held.current) {
          held.current = false;
          return;
        }
        onClick?.();
      }}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop}
      onContextMenu={onHold ? (e) => { e.preventDefault(); e.stopPropagation(); stop(); onHold(); } : undefined}
      aria-label={label} aria-pressed={active} title={onHold ? `${label} · hold for reactions` : label}
      className={`flex select-none items-center gap-1.5 rounded-[14px] border px-3 py-2 text-[13px] font-bold transition-colors ${
        active ? tones[tone] : "border-transparent text-star hover:bg-night-700"}`}>
      {emoji ? <span className="text-[17px] leading-none">{emoji}</span> : <Icon className="text-[18px]" />}
      {(showZero || count > 0) && count !== undefined && <span>{compact(count)}</span>}
    </button>
  );
}

/**
 * Likes or dislikes as a list the card can count and check for "mine".
 * Feed posts now come with a count and whether you reacted (like_count,
 * liked_by_me) instead of every user id; other entries are "" placeholders.
 * Rows without counts (community, Flash) still carry the full list.
 */
function reactionList(post, kind, myId) {
  const count = post[`${kind}_count`];
  const mine = post[`${kind}d_by_me`];
  if (typeof mine !== "boolean" || typeof count !== "number") return post[`${kind}s`] || [];
  const list = new Array(Math.max(count, mine ? 1 : 0)).fill("");
  if (mine && myId) list[0] = myId;
  return list;
}

/** "Popular near you", "3 people you follow liked this"… (ranked posts only). */
export function ReasonLabel({ reason }) {
  if (!reason) return null;
  const Icon = /near|in |local/i.test(reason) ? FiMapPin : FiStar;
  return (
    <p className="flex items-center gap-1.5 px-5 pt-3.5 text-xs font-semibold text-flare/90">
      <Icon className="shrink-0" /> <span className="truncate">{reason}</span>
    </p>
  );
}

/**
 * A post — feed, community or Flash, depending on `adapter` (lib/adapters).
 * `detail` shows the full timestamp and doesn't link to itself. Anonymous
 * posts show no profile link (the author fields arrive masked).
 */
export default function PostCard({ post: initial, detail = false, onRemoved, adapter = feedAdapter, showCommunity = true }) {
  const {
    myId, notify, hidePostLocally, unhidePostLocally, savedPostIds, toggleSaved, requireAccount,
    mutedPostIds, toggleMutedPost, mutedUserIds, toggleMutedUser, flags,
  } = useAppSession();
  const navigate = useNavigate();
  const [post, setPost] = useState(initial);
  const media = useMemo(() => parseMedia(post.media_urls), [post.media_urls]);
  const [likes, setLikes] = useState(() => reactionList(post, "like", myId));
  const [dislikes, setDislikes] = useState(() => reactionList(post, "dislike", myId));
  const [expanded, setExpanded] = useState(false);
  const [shares, setShares] = useState(post.share_count || 0);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [tray, setTray] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const cardRef = useRef(null);
  const reactionKind = adapter.reactionKind || "post";
  const summary = useReactions(reactionKind, post.id);

  const liked = !!myId && likes.includes(myId);
  const disliked = !!myId && dislikes.includes(myId);
  const anonymous = !!post.is_anonymous;
  const mine = !!post.is_mine;
  // Posted as a community/Flash (or by the Starstreak team): show the space,
  // never the admin who published it (as in the app).
  const official = !!post.is_official;
  const space = post.posted_as_kind && post.posted_as_name ? post.posted_as_name : null;
  const username = !anonymous && !space ? post.author_username : null;
  // Anonymous posts always read "Anonymous" — even to their author (as in the app).
  const name = anonymous ? "Anonymous" : space || post.author_name || "Starstreak user";
  const role = !anonymous && adapter.roleOf ? adapter.roleOf(post.author_id) : null;
  const viewKind = adapter.viewKind || "post";

  // Count an impression once the post is half on screen for half a second
  // (as the app's ViewTracker); opening a post counts at once.
  useEffect(() => {
    const el = cardRef.current;
    if (!el || !myId) return;
    if (detail) {
      recordView(post.id, myId, viewKind);
      return;
    }
    let t;
    const io = new IntersectionObserver(([e]) => {
      clearTimeout(t);
      if (e.isIntersecting) t = setTimeout(() => recordView(post.id, myId, viewKind), 500);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [post.id, myId, viewKind, detail]);

  // Like and dislike are exclusive: setting one clears the other.
  async function react(kind) {
    if (!requireAccount(kind === "like" ? "like posts" : "react to posts")) return;
    const before = { likes, dislikes };
    const without = (list) => list.filter((l) => l !== myId);
    if (kind === "like") {
      setLikes(liked ? without(likes) : [...likes, myId]);
      setDislikes(without(dislikes));
    } else {
      setDislikes(disliked ? without(dislikes) : [...dislikes, myId]);
      setLikes(without(likes));
    }
    // Un-liking (or disliking) takes the emoji away too.
    if (((kind === "like" && liked) || kind === "dislike") && summary.mine) {
      setMyReaction(reactionKind, post.id, null).catch(() => {});
    }
    try {
      await (kind === "like" ? adapter.like(post, myId, !liked) : adapter.dislike(post, myId, !disliked));
    } catch (e) {
      setLikes(before.likes);
      setDislikes(before.dislikes);
      notify(e.message, "error");
    }
  }

  async function pickReaction(emoji) {
    setTray(false);
    if (!liked) await react("like");
    setMyReaction(reactionKind, post.id, emoji).catch((e) => notify(e.message, "error"));
  }

  async function clearReaction() {
    setTray(false);
    if (liked) await react("like");
    setMyReaction(reactionKind, post.id, null).catch(() => {});
  }

  const saved = savedPostIds.has(post.id);
  const postMuted = mutedPostIds.has(post.id);
  const authorMuted = !!post.author_id && mutedUserIds.has(post.author_id);
  const guard = (action, fn) => () => requireAccount(action) && fn();
  const menuItems = [];
  if (space && post.posted_as_id) {
    menuItems.push({
      icon: post.posted_as_kind === "flash" ? FiZap : FiUsers, label: `View ${space}`,
      onClick: () => navigate(post.posted_as_kind === "flash" ? `/flashes/${post.posted_as_id}` : `/communities/${post.posted_as_id}`),
    });
  } else if (username) {
    menuItems.push({ icon: FiUser, label: "View profile", onClick: guard("see profiles", () => navigate(`/profile/${username}`)) });
  }
  if (adapter.kind === "feed") {
    menuItems.push({
      icon: FiBookmark, label: saved ? "Remove from saved" : "Save post",
      onClick: guard("save posts", () => toggleSaved(post.id).then((on) => notify(on ? "Saved" : "Removed from saved")).catch((e) => notify(e.message, "error"))),
    });
  }
  menuItems.push({ icon: FiLink, label: "Copy link", onClick: () => Promise.resolve(adapter.shareUrl(post)).then((url) => navigator.clipboard.writeText(url)).then(() => notify("Link copied")).catch(() => notify("Couldn't copy the link", "error")) });
  if (mine && !anonymous && adapter.canAnnounce?.(myId)) {
    menuItems.push({ icon: FiStar, label: post.announcement ? "Change announcement" : "Post as announcement", onClick: () => setAnnouncing(true) });
  }
  if (adapter.canPin?.(myId)) {
    menuItems.push({
      icon: FiStar, label: post.is_pinned ? "Unpin post" : "Pin post",
      onClick: () => adapter.pin(post, !post.is_pinned)
        .then(() => {
          setPost((p) => ({ ...p, is_pinned: !p.is_pinned }));
          notify(post.is_pinned ? "Unpinned" : "Pinned to the top");
        })
        .catch((e) => notify(e.message, "error")),
    });
  }
  if (mine || adapter.canModerate?.(myId)) {
    menuItems.push({
      icon: FiTrash2, label: "Delete post", danger: true,
      onClick: async () => {
        if (!window.confirm("Delete this post? This can't be undone.")) return;
        try {
          await adapter.remove(post, myId);
          notify("Post deleted");
          onRemoved?.(post.id);
          if (detail) navigate(-1);
        } catch (e) {
          notify(e.message, "error");
        }
      },
    });
  }
  if (!mine) {
    menuItems.push({ icon: FiFlag, label: "Report post", onClick: guard("report content", () => setReporting(true)) });
    if (adapter.canHide) menuItems.push({
      icon: FiSlash, label: "Not interested in this post", sub: "Hide it from your feed",
      onClick: guard("hide posts", async () => {
        try {
          await hidePost(post.id, myId);
          hidePostLocally(post.id);
          onRemoved?.(post.id);
          notify("You'll see less like this");
        } catch (e) {
          unhidePostLocally(post.id);
          notify(e.message, "error");
        }
      }),
    });
    if (adapter.kind === "feed") menuItems.push({
      icon: postMuted ? FiBell : FiBellOff, label: postMuted ? "Unmute this post" : "Mute this post",
      sub: postMuted ? "Get notifications about it again" : "No more notifications about it",
      onClick: guard("mute posts", () => toggleMutedPost(post.id).then((on) => notify(on ? "Post muted" : "Post unmuted")).catch((e) => notify(e.message, "error"))),
    });
    if (!anonymous && !space && post.author_id) {
      const handle = username ? `@${username}` : name;
      menuItems.push({
        icon: authorMuted ? FiVolume2 : FiVolumeX, label: authorMuted ? `Unmute ${handle}` : `Mute ${handle}`,
        sub: authorMuted ? "See their posts again" : "Hide their posts without unfollowing",
        onClick: guard("mute people", () => toggleMutedUser(post.author_id).then((on) => {
          notify(on ? `${handle} muted` : `${handle} unmuted`);
          if (on) onRemoved?.(post.id);
        }).catch((e) => notify(e.message, "error"))),
      });
      menuItems.push({
        icon: FiUserX, label: `Block ${handle}`, danger: true,
        sub: "They can't message you or see your activity",
        onClick: guard("block users", async () => {
          if (!window.confirm(`Block ${name}? They won't be able to message you or see your activity, and you won't see their posts.`)) return;
          try {
            await blockUser(post.author_id);
            onRemoved?.(post.id);
            notify(`${handle} blocked.`);
          } catch (e) {
            notify(e.message, "error");
          }
        }),
      });
    }
  }

  async function saveAnnouncement(kind) {
    try {
      const r = await setPostAnnouncement(adapter.announceKind, post.id, kind || null);
      setPost((p) => ({ ...p, announcement: r?.announcement ?? (kind || null), announcement_role: r?.role ?? p.announcement_role }));
      setAnnouncing(false);
      notify(kind ? "It's an announcement now" : "Back to a normal post");
    } catch (e) {
      notify(e.message || "Couldn't save that. Try again.", "error");
    }
  }

  const authorLink = space
    ? (post.posted_as_kind === "flash" ? `/flashes/${post.posted_as_id}` : `/communities/${post.posted_as_id}`)
    : username ? `/profile/${username}` : null;
  const toAuthor = (e) => {
    e.stopPropagation();
    if (!space && !requireAccount("see profiles")) e.preventDefault();
  };
  const open = () => !detail && navigate(adapter.path(post));

  const content = post.content || "";
  const long = !detail && content.length > TRUNCATE;
  const canRepost = adapter.kind === "feed" && flags.repost !== false && !anonymous && !post.community_id;
  const myEmoji = summary.mine;

  const card = (
    <article ref={cardRef} onClick={open}
             className={`relative overflow-hidden bg-night-800 transition-colors ${
               post.announcement ? "rounded-b-[24px]" : "rounded-3xl shadow-[0_4px_15px_rgba(0,0,0,0.3)]"} ${
               official ? OFFICIAL_CARD : ""} ${detail ? "" : "cursor-pointer hover:bg-night-700/80"}`}>
      {/* Flare stripe down the left edge, as in the app (gold when official). */}
      {!post.announcement && <span className={`absolute inset-y-0 left-0 w-[3px] ${official ? OFFICIAL_STRIPE : "bg-flare-deep"}`} aria-hidden />}

      <ReasonLabel reason={post.rank_reason} />

      {/* Header: avatar · name · verified · more / @handle · time */}
      <header className="flex items-center gap-2.5 py-4 pl-5 pr-2">
        {official ? (
          <Link to={authorLink} onClick={(e) => e.stopPropagation()} className="shrink-0">
            <OfficialAvatar />
          </Link>
        ) : authorLink ? (
          <Link to={authorLink} onClick={toAuthor} className="shrink-0">
            <Avatar glow verified={post.is_verified && !space} size="glow"
                    src={space ? post.posted_as_avatar_url : post.author_avatar_url} name={name} />
          </Link>
        ) : (
          <Avatar glow size="glow" anonymous={anonymous} src={post.author_avatar_url} name={name} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            {authorLink ? (
              <Link to={authorLink} onClick={toAuthor} className="truncate text-[15px] font-bold text-star hover:underline">
                {name}
              </Link>
            ) : (
              <span className="truncate text-[15px] font-bold text-star">{name}</span>
            )}
            {official ? <OfficialCheck className="text-[15px]" />
              : post.is_verified && !anonymous && !space && <MdVerified className="shrink-0 text-[14px] text-sky-500" aria-label="Verified" />}
            {role && !post.announcement && <RoleBadge role={role} />}
            {anonymous && mine && <span className="ml-1 shrink-0 rounded-full bg-night-700 px-2 py-0.5 text-[11px] text-mist">You</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-xs text-mist">
            {official && <OfficialBadge />}
            {username && <><span className="truncate">@{username}</span><span>·</span></>}
            <time dateTime={post.created_at} title={fullDate(post.created_at)} className="shrink-0">
              {detail ? fullDate(post.created_at) : timeAgo(post.created_at)}
            </time>
            {post.is_pinned && <span className="ml-1 shrink-0 rounded-full bg-flare/15 px-2 py-0.5 text-[10px] font-bold text-flare">📌 Pinned</span>}
          </div>
        </div>
        <div className="relative">
          <button onClick={(e) => { e.stopPropagation(); setMenu((v) => !v); }} aria-label="More"
                  className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700 hover:text-star">
            <FiMoreHorizontal size={20} />
          </button>
          {menu && <Menu items={menuItems} onClose={() => setMenu(false)} />}
        </div>
      </header>

      {showCommunity && post.community_name && !space && (
        <div className="px-5 pb-2.5">
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-flare/20 bg-flare/10 px-2.5 py-1 text-xs font-semibold text-flare">
            <FiUsers className="shrink-0 text-[13px]" /> <span className="truncate">{post.community_name}</span>
          </span>
        </div>
      )}

      {media.repost && (
        <p className="flex items-center gap-1.5 px-5 pb-1.5 text-xs font-semibold text-flare/80">
          <FiRepeat /> Shared from {media.repost.username ? `@${media.repost.username}` : media.repost.name}
        </p>
      )}
      {media.repostSourceId && <RepostPreview sourceId={media.repostSourceId} />}

      {content && (
        <div className="px-5 pb-4">
          <RichText text={long && !expanded ? `${content.slice(0, TRUNCATE)}…` : content}
                    className={`text-star ${detail ? "text-lg leading-8" : "text-[15px] leading-[1.6]"}`} />
          {long && (
            <button onClick={(e) => { e.stopPropagation(); setExpanded((v) => !v); }}
                    className="mt-1.5 text-sm font-semibold text-flare hover:underline">
              {expanded ? "Show less" : "Read more"}
            </button>
          )}
        </div>
      )}

      {post.poll && (
        <div className="px-5">
          <Poll key={post.id} poll={post.poll} canVote={() => requireAccount("vote in polls")}
                vote={(optionId) => adapter.vote(post, optionId, myId)} />
        </div>
      )}
      <PostMedia media={media} />
      {post.is_edited && <p className="px-5 pt-2 text-xs text-dust">Edited</p>}

      {/* Engagement: views on the left, actions on the right. */}
      <footer className="mx-4 mt-3 flex items-center border-t border-line py-2">
        <span className="flex items-center gap-1 pl-1 text-xs text-mist">
          <FiTrendingUp className="text-[15px]" />
          <b className="text-[13px] font-extrabold text-star">{compact(post.view_count)}</b> views
        </span>
        <ReactionFaces summary={summary} likeCount={likes.length} />
        <div className="ml-auto flex items-center gap-0.5">
          <Pill icon={FiHeart} tone="like" count={likes.length} active={liked} emoji={liked && myEmoji ? myEmoji : null}
                label={liked ? "Unlike" : "Like"} onClick={() => react("like")}
                onHold={() => requireAccount("react to posts") && setTray(true)} />
          <Pill icon={FiThumbsDown} tone="dislike" count={dislikes.length} showZero={false} active={disliked} label={disliked ? "Remove dislike" : "Dislike"} onClick={() => react("dislike")} />
          <Pill icon={FiMessageCircle} count={post.comment_count || 0} label="Comments" onClick={open} />
          <Pill icon={FiShare2} label={`Share${shares ? ` (${shares})` : ""}`} onClick={() => setSharing(true)} />
        </div>
      </footer>
      {reporting && (
        <ReportDialog onClose={() => setReporting(false)}
                      target={{ type: adapter.reportType || "post", id: post.id, communityId: post.community_id, label: "post" }} />
      )}
      {tray && (
        <ReactionTray spaceKind={adapter.space?.kind} spaceId={adapter.space?.id} current={myEmoji || (liked ? "❤️" : null)}
                      onPick={pickReaction} onClear={clearReaction} onClose={() => setTray(false)} />
      )}
      {sharing && (
        <ShareSheet post={post} media={media} canRepost={canRepost} feedPost={adapter.kind === "feed"} url={() => adapter.shareUrl(post)}
                    onShared={() => {
                      setShares((s) => s + 1);
                      adapter.share?.(post)?.catch(() => {});
                    }}
                    onClose={() => setSharing(false)} />
      )}
      {announcing && <AnnouncementPicker current={post.announcement} onPick={saveAnnouncement} onClose={() => setAnnouncing(false)} />}
    </article>
  );

  return <AnnouncementFrame announcement={post.announcement} role={post.announcement_role}>{card}</AnnouncementFrame>;
}
