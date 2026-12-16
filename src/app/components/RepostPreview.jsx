import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Avatar from "./Avatar";
import { fetchPost } from "../lib/api";
import { parseMedia } from "../lib/media";
import { timeAgo } from "../lib/format";

const cache = new Map();

/** The original post inside a repost (the app's SharedPostPreviewCard, compact). */
export default function RepostPreview({ sourceId }) {
  const navigate = useNavigate();
  const [post, setPost] = useState(() => cache.get(sourceId));

  useEffect(() => {
    if (cache.has(sourceId)) return;
    let live = true;
    const p = fetchPost(sourceId).catch(() => null);
    cache.set(sourceId, undefined);
    p.then((row) => {
      cache.set(sourceId, row || null);
      if (live) setPost(row || null);
    });
    return () => { live = false; };
  }, [sourceId]);

  if (post === undefined) return <div className="mx-5 mb-3 h-20 animate-pulse rounded-2xl border border-line bg-night-850" />;
  if (!post || post.is_deleted) {
    return <p className="mx-5 mb-3 rounded-2xl border border-line bg-night-850 px-4 py-3 text-sm text-dust">This post isn't available anymore.</p>;
  }
  const anonymous = !!post.is_anonymous;
  const space = post.posted_as_kind && post.posted_as_name ? post.posted_as_name : null;
  const name = anonymous ? "Anonymous" : space || post.author_name || "Starstreak user";
  const media = parseMedia(post.media_urls);
  const thumb = media.images[0];
  return (
    <button onClick={(e) => { e.stopPropagation(); navigate(`/post/${post.id}`); }}
            className="mx-5 mb-3 block w-[calc(100%-2.5rem)] rounded-2xl border border-line bg-night-850 p-3 text-left transition-colors hover:border-flare/40">
      <div className="flex items-center gap-2 text-sm">
        <Avatar size="xs" anonymous={anonymous} src={space ? post.posted_as_avatar_url : post.author_avatar_url} name={name} />
        <span className="truncate font-bold text-star">{name}</span>
        {!anonymous && !space && post.author_username && <span className="truncate text-dust">@{post.author_username}</span>}
        <span className="shrink-0 text-dust">· {timeAgo(post.created_at)}</span>
      </div>
      <div className="mt-2 flex gap-3">
        {post.content && <p className="line-clamp-4 min-w-0 flex-1 whitespace-pre-wrap break-words text-sm text-star">{post.content}</p>}
        {thumb && <img src={thumb} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl object-cover" />}
      </div>
      {!post.content && !thumb && media.videos.length > 0 && <p className="mt-2 text-sm text-mist">🎬 Video</p>}
    </button>
  );
}
