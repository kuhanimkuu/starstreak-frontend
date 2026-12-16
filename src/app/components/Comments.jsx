import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiHeart, FiThumbsDown, FiCornerDownRight, FiTrash2, FiEyeOff, FiFlag } from "react-icons/fi";
import { MdVerified } from "react-icons/md";
import ReportDialog from "./ReportDialog";
import Avatar from "./Avatar";
import RichText from "./RichText";
import MentionTextarea from "./MentionTextarea";
import { RoleBadge } from "./Announcement";
import { supabase } from "../../lib/supabase";
import { feedAdapter } from "../lib/adapters";
import { safeUrl } from "../lib/media";
import { timeAgo, fullDate, compact } from "../lib/format";
import { useAppSession } from "../AppSession";

const REPLIES_SHOWN = 3; // replies under a comment before "View more replies" (as the app)
const MAX_DEPTH = 4; // deeper replies line up at this level

export function CommentBox({ placeholder, onSubmit, autoFocus, onCancel, allowAnonymous = true, action = "comment on posts" }) {
  const { me, requireAccount, isGuest } = useAppSession();
  const [text, setText] = useState("");
  const [anonymous, setAnonymous] = useState(allowAnonymous && !!me?.default_anonymous_mode);
  const [busy, setBusy] = useState(false);

  async function send() {
    if (!requireAccount(action) || !text.trim() || busy) return;
    setBusy(true);
    const ok = await onSubmit(text, anonymous);
    setBusy(false);
    if (ok) setText("");
  }

  return (
    <div className="flex gap-3">
      <Avatar size="sm" anonymous={anonymous} src={me?.avatar_url} name={me?.display_name} />
      <div className="min-w-0 flex-1">
        <MentionTextarea value={text} onChange={setText} autoFocus={autoFocus} rows={2} maxLength={2000}
                         onFocus={() => isGuest && requireAccount(action)}
                         onSubmit={send} placeholder={placeholder}
                         className="w-full resize-none rounded-xl border border-night-600 bg-night-850 px-3 py-2 text-sm text-star placeholder-dust focus:border-flare focus:outline-none" />
        <div className="mt-1.5 flex items-center gap-2">
          {allowAnonymous && (
            <button onClick={() => setAnonymous((v) => !v)} aria-pressed={anonymous}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${anonymous ? "bg-flare/15 text-flare" : "text-mist hover:bg-night-700"}`}>
              <FiEyeOff /> Anonymous
            </button>
          )}
          <div className="ml-auto flex gap-2">
            {onCancel && <button onClick={onCancel} className="px-3 py-1.5 text-sm text-mist hover:text-star">Cancel</button>}
            <button onClick={send} disabled={!text.trim() || busy} className="btn-flare !px-4 !py-1.5 text-sm disabled:opacity-50">
              {busy ? "Sending…" : "Reply"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const voteOf = (myId, likes, dislikes) => (likes.includes(myId) ? "up" : dislikes.includes(myId) ? "down" : null);

function Comment({ c, profile, onReply, onDeleted, depth = 0, replyingTo, api }) {
  const { myId, notify, requireAccount } = useAppSession();
  const [likes, setLikes] = useState(c.likes || []);
  const [dislikes, setDislikes] = useState(c.dislikes || []);
  const mineVote = myId ? voteOf(myId, likes, dislikes) : null;
  const anonymous = !!c.is_anonymous;
  const mine = c.is_mine ?? (!!myId && c.author_id === myId);
  const [reporting, setReporting] = useState(false);
  const username = !anonymous ? profile?.username : null;
  const role = !anonymous && api.roleOf ? api.roleOf(c.author_id) : null;
  const sticker = safeUrl(c.sticker_url);

  async function vote(dir) {
    if (!requireAccount(dir === "up" ? "like comments" : "react to comments")) return;
    const next = mineVote === dir ? null : dir;
    const before = { likes, dislikes };
    const without = (l) => l.filter((x) => x !== myId);
    setLikes(next === "up" ? [...without(likes), myId] : without(likes));
    setDislikes(next === "down" ? [...without(dislikes), myId] : without(dislikes));
    try {
      const stored = await api.vote(c, next, mineVote);
      if (stored) {
        setLikes(stored.likes);
        setDislikes(stored.dislikes);
      }
    } catch (e) {
      setLikes(before.likes);
      setDislikes(before.dislikes);
      notify(e.message, "error");
    }
  }

  async function remove() {
    if (!window.confirm("Delete this comment?")) return;
    try {
      await api.remove(c);
      onDeleted(c.id);
    } catch (e) {
      notify(e.message, "error");
    }
  }

  const toProfile = (e) => {
    if (!requireAccount("see profiles")) e.preventDefault();
  };
  const nameEl = <span className="font-bold text-star">{anonymous ? "Anonymous" : c.author_name || "Starstreak user"}</span>;
  const indent = Math.min(depth, MAX_DEPTH);
  return (
    <div className={`relative flex gap-3 ${depth ? "mt-3" : ""}`} style={indent ? { marginLeft: `${indent * 1.75}rem` } : undefined}>
      {depth > 0 && <span className="absolute -left-4 top-0 h-full w-px bg-line" aria-hidden />}
      {username ? (
        <Link to={`/profile/${username}`} onClick={toProfile} className="shrink-0"><Avatar size="sm" src={c.author_avatar_url} name={c.author_name} /></Link>
      ) : (
        <Avatar size="sm" anonymous={anonymous} src={c.author_avatar_url} name={c.author_name} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 text-sm">
          {username ? <Link to={`/profile/${username}`} onClick={toProfile} className="hover:underline">{nameEl}</Link> : nameEl}
          {profile?.is_verified && !anonymous && <MdVerified className="text-accent" />}
          <RoleBadge role={role} />
          {username && <span className="text-dust">@{username}</span>}
          {anonymous && mine && <span className="rounded-full bg-night-700 px-2 py-0.5 text-[11px] text-mist">You · anonymous</span>}
          <span className="text-dust">·</span>
          <time dateTime={c.created_at} title={fullDate(c.created_at)} className="text-dust">{timeAgo(c.created_at)}</time>
        </div>
        {replyingTo && <p className="text-xs text-dust">Replying to <span className="text-accent">{replyingTo}</span></p>}
        <RichText text={c.content} className="mt-0.5 text-[15px] leading-6 text-star" />
        {sticker && <img src={sticker} alt="Sticker" loading="lazy" className="mt-1 h-24 w-24 object-contain" />}
        <div className="mt-1 flex items-center gap-4 text-xs text-dust">
          {api.vote && (
            <>
              <button onClick={() => vote("up")} className={`flex items-center gap-1 ${mineVote === "up" ? "text-red-400" : "hover:text-star"}`} aria-pressed={mineVote === "up"} aria-label="Like">
                <FiHeart className={mineVote === "up" ? "fill-current" : ""} /> {likes.length > 0 && compact(likes.length)}
              </button>
              <button onClick={() => vote("down")} className={`flex items-center gap-1 ${mineVote === "down" ? "text-slate-300" : "hover:text-star"}`} aria-pressed={mineVote === "down"} aria-label="Dislike">
                <FiThumbsDown /> {dislikes.length > 0 && compact(dislikes.length)}
              </button>
            </>
          )}
          <button onClick={() => requireAccount("reply to comments") && onReply(c)} className="flex items-center gap-1 hover:text-star">
            <FiCornerDownRight /> Reply
          </button>
          {!mine && (
            <button onClick={() => requireAccount("report content") && setReporting(true)} className="flex items-center gap-1 hover:text-red-400" aria-label="Report comment">
              <FiFlag /> Report
            </button>
          )}
          {reporting && <ReportDialog onClose={() => setReporting(false)} target={{ type: "comment", id: c.id, communityId: c.community_id, label: "comment" }} />}
          {mine && (
            <button onClick={remove} className="flex items-center gap-1 hover:text-red-400">
              <FiTrash2 /> Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Every reply under a top-level comment, in order, with its depth and who it answers. */
function threadOf(root, comments) {
  const parentOf = (c) => c.parent_comment_id || c.parent_id || null;
  const children = new Map();
  for (const c of comments) {
    const p = parentOf(c);
    if (!p) continue;
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(c);
  }
  const out = [];
  const walk = (parent, depth) => {
    for (const c of children.get(parent.id) || []) {
      out.push({ c, depth, replyingTo: depth > 1 ? (parent.is_anonymous ? "Anonymous" : parent.author_name) : null });
      walk(c, depth + 1);
    }
  };
  walk(root, 1);
  return out;
}

/** Comments on a post: oldest first, threads of replies under each comment. */
export default function Comments(props) {
  const { isGuest } = useAppSession();
  return isGuest ? <GuestComments count={props.post.comment_count || 0} /> : <MemberComments {...props} />;
}

/** Signed-out visitors see how many comments there are, not who wrote them (as the app). */
function GuestComments({ count }) {
  const { requireAccount } = useAppSession();
  return (
    <div className="border-t border-line px-4 py-4">
      <p className="text-lg font-bold text-star">Comments ({count})</p>
      {count > 0 && (
        <button onClick={() => requireAccount("read comments")} className="mt-2 flex items-center gap-2 text-sm font-semibold text-accent hover:underline">
          <FiCornerDownRight /> View comments
        </button>
      )}
    </div>
  );
}

function MemberComments({ post, adapter = feedAdapter, onCountChange }) {
  const { notify, me, myId, isGuest } = useAppSession();
  const api = adapter.comments;
  const [comments, setComments] = useState(null);
  const [profiles, setProfiles] = useState({});
  const [replyTo, setReplyTo] = useState(null); // { comment, rootId }
  const [open, setOpen] = useState(() => new Set());

  const load = useCallback(async () => {
    try {
      const list = (await api.fetch(post)).filter((c) => !c.is_deleted);
      setComments(list);
      // Usernames for the profile links (anonymous comments have no author id).
      const ids = [...new Set(list.map((c) => c.author_id).filter(Boolean))];
      if (ids.length && !isGuest) {
        const { data } = await supabase.from("users").select("firebase_uid, username, is_verified").in("firebase_uid", ids);
        setProfiles(Object.fromEntries((data || []).map((u) => [u.firebase_uid, u])));
      }
    } catch (e) {
      setComments([]);
      notify(e.message, "error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id, notify, isGuest]);

  useEffect(() => { load(); }, [load]);

  async function submit(text, anonymous, parent, rootId) {
    try {
      await api.create(post, { content: text, parentId: parent?.id || null, parent, anonymous, me, myId });
      setReplyTo(null);
      if (rootId) setOpen((s) => new Set(s).add(rootId));
      onCountChange?.(1);
      await load();
      return true;
    } catch (e) {
      notify(e.message, "error");
      return false;
    }
  }

  function removed(id) {
    setComments((cs) => cs.filter((c) => c.id !== id && (c.parent_comment_id || c.parent_id) !== id));
    onCountChange?.(-1);
  }

  if (!comments) {
    return <div className="flex justify-center py-8"><span className="h-6 w-6 animate-spin rounded-full border-2 border-night-600 border-t-flare" /></div>;
  }

  const top = comments.filter((c) => !(c.parent_comment_id || c.parent_id));
  const replyBox = (target, rootId, depth) => (
    <div className="mt-3" style={{ marginLeft: `${Math.min(depth, MAX_DEPTH) * 1.75}rem` }}>
      <CommentBox autoFocus allowAnonymous={api.anonymous} action="reply to comments"
                  placeholder={`Reply to ${target.is_anonymous ? "Anonymous" : target.author_name || "this comment"}`}
                  onSubmit={(t, a) => submit(t, a, target, rootId)} onCancel={() => setReplyTo(null)} />
    </div>
  );

  return (
    <div>
      <div className="border-b border-line px-4 py-3">
        <CommentBox placeholder="Write a comment..." allowAnonymous={api.anonymous} onSubmit={(t, a) => submit(t, a, null, null)} />
      </div>
      {top.length === 0 && <p className="px-4 py-10 text-center text-sm text-dust">No replies yet. Start the conversation.</p>}
      {top.map((root) => {
        const replies = threadOf(root, comments);
        const expanded = open.has(root.id);
        const shown = expanded ? replies : replies.slice(0, REPLIES_SHOWN);
        const hidden = replies.length - shown.length;
        return (
          <div key={root.id} className="border-b border-line px-4 py-3">
            <Comment c={root} api={api} profile={profiles[root.author_id]} onReply={(c) => setReplyTo({ comment: c, rootId: root.id })} onDeleted={removed} />
            {replyTo?.comment.id === root.id && replyBox(root, root.id, 1)}
            {shown.map(({ c, depth, replyingTo }) => (
              <div key={c.id}>
                <Comment c={c} api={api} depth={depth} replyingTo={replyingTo} profile={profiles[c.author_id]}
                         onReply={(x) => setReplyTo({ comment: x, rootId: root.id })} onDeleted={removed} />
                {replyTo?.comment.id === c.id && replyBox(c, root.id, depth + 1)}
              </div>
            ))}
            {(hidden > 0 || (expanded && replies.length > REPLIES_SHOWN)) && (
              <button onClick={() => setOpen((s) => {
                const n = new Set(s);
                if (n.has(root.id)) n.delete(root.id);
                else n.add(root.id);
                return n;
              })} className="ml-12 mt-2 text-sm font-semibold text-accent hover:underline">
                {hidden > 0 ? `View ${hidden} more ${hidden === 1 ? "reply" : "replies"}` : "Show fewer replies"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
