import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FiArrowLeft, FiHeart, FiMessageCircle, FiShare2, FiVolume2, FiVolumeX } from "react-icons/fi";
import Avatar from "../components/Avatar";
import ShareSheet from "../components/ShareSheet";
import { fetchVideoFeed } from "../lib/api";
import { feedAdapter } from "../lib/adapters";
import { parseMedia } from "../lib/media";
import { compact } from "../lib/format";
import { useAppSession } from "../AppSession";

const SOUND_KEY = "ss_video_sound";

/** One full-height video: plays while on screen, hold for 2x, tap to pause. */
function VideoItem({ post, sound, onToggleSound }) {
  const { myId, requireAccount, notify } = useAppSession();
  const navigate = useNavigate();
  const ref = useRef(null);
  const box = useRef(null);
  const media = parseMedia(post.media_urls);
  const src = media.videos[0];
  const [liked, setLiked] = useState(!!post.liked_by_me);
  const [likes, setLikes] = useState(post.like_count ?? (post.likes || []).length);
  const [progress, setProgress] = useState(0);
  const [fast, setFast] = useState(false);
  const [sharing, setSharing] = useState(false);
  const hold = useRef(null);

  useEffect(() => {
    const el = box.current;
    const video = ref.current;
    if (!el || !video) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && e.intersectionRatio > 0.6) video.play().catch(() => {});
      else video.pause();
    }, { threshold: [0, 0.6, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (ref.current) ref.current.muted = !sound;
  }, [sound]);

  async function like() {
    if (!requireAccount("like posts")) return;
    const on = !liked;
    setLiked(on);
    setLikes((n) => n + (on ? 1 : -1));
    try {
      await feedAdapter.like(post, myId, on);
    } catch (e) {
      setLiked(!on);
      setLikes((n) => n + (on ? -1 : 1));
      notify(e.message, "error");
    }
  }

  const anonymous = !!post.is_anonymous;
  const space = post.posted_as_kind && post.posted_as_name ? post.posted_as_name : null;
  const name = anonymous ? "Anonymous" : space || post.author_name || "Starstreak user";

  return (
    <section ref={box} className="relative flex h-[calc(100dvh-0px)] snap-start snap-always items-center justify-center bg-black sm:h-screen">
      <video ref={ref} src={src} loop playsInline muted={!sound} preload="metadata"
             className="max-h-full w-full object-contain"
             onTimeUpdate={(e) => setProgress(e.target.duration ? e.target.currentTime / e.target.duration : 0)}
             onClick={(e) => (e.target.paused ? e.target.play() : e.target.pause())}
             onPointerDown={() => { hold.current = setTimeout(() => { if (ref.current) ref.current.playbackRate = 2; setFast(true); }, 400); }}
             onPointerUp={() => { clearTimeout(hold.current); if (ref.current) ref.current.playbackRate = 1; setFast(false); }}
             onPointerLeave={() => { clearTimeout(hold.current); if (ref.current) ref.current.playbackRate = 1; setFast(false); }} />
      {fast && <span className="absolute top-16 rounded-full bg-black/60 px-3 py-1 text-sm font-bold text-white">2x ▶▶</span>}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-6 pt-24">
        <div className="pointer-events-auto flex items-center gap-2">
          <Avatar size="sm" anonymous={anonymous} src={space ? post.posted_as_avatar_url : post.author_avatar_url} name={name} />
          <span className="font-bold text-white">{name}</span>
        </div>
        {post.content && <p className="pointer-events-auto mt-2 line-clamp-3 max-w-[80%] whitespace-pre-wrap text-sm text-white/90">{post.content}</p>}
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/20"><div className="h-full bg-flare" style={{ width: `${progress * 100}%` }} /></div>
      </div>

      <div className="absolute bottom-24 right-3 flex flex-col items-center gap-5 text-white">
        <button onClick={like} aria-pressed={liked} aria-label="Like" className="flex flex-col items-center text-xs font-bold">
          <FiHeart size={28} className={liked ? "fill-red-500 text-red-500" : ""} /> {compact(likes)}
        </button>
        <button onClick={() => navigate(`/post/${post.id}`)} aria-label="Comments" className="flex flex-col items-center text-xs font-bold">
          <FiMessageCircle size={28} /> {compact(post.comment_count || 0)}
        </button>
        <button onClick={() => setSharing(true)} aria-label="Share" className="flex flex-col items-center text-xs font-bold">
          <FiShare2 size={28} /> Share
        </button>
        <button onClick={onToggleSound} aria-label={sound ? "Sound off" : "Sound on"}>
          {sound ? <FiVolume2 size={26} /> : <FiVolumeX size={26} />}
        </button>
      </div>
      {sharing && (
        <ShareSheet post={post} media={media} canRepost={!anonymous && !post.community_id} feedPost={!post.community_id}
                    url={() => feedAdapter.shareUrl(post)} onClose={() => setSharing(false)} />
      )}
    </section>
  );
}

/** The endless Videos feed (video_feed), full screen, one video at a time. */
export default function VideosPage() {
  const [posts, setPosts] = useState([]);
  const [state, setState] = useState("loading");
  const [sound, setSound] = useState(() => localStorage.getItem(SOUND_KEY) === "1");
  const busy = useRef(false);
  const end = useRef(null);
  const ids = useRef([]);

  const more = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const page = (await fetchVideoFeed(ids.current)).filter((p) => parseMedia(p.media_urls).videos.length);
      ids.current = [...ids.current, ...page.map((p) => p.id)];
      setPosts((cur) => [...cur, ...page.filter((p) => !cur.some((c) => c.id === p.id))]);
      setState(page.length ? "idle" : "done");
    } catch {
      setState("error");
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => { more(); }, [more]);
  useEffect(() => { document.title = "Videos · Starstreak"; }, []);

  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && state === "idle" && more(), { rootMargin: "200%" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, state, posts.length]);

  const toggleSound = () => setSound((s) => {
    localStorage.setItem(SOUND_KEY, s ? "0" : "1");
    return !s;
  });

  return (
    <div className="fixed inset-0 z-[60] bg-black">
      <Link to="/home" className="absolute left-3 top-3 z-10 grid h-10 w-10 place-items-center rounded-full bg-black/50 text-white" aria-label="Back">
        <FiArrowLeft size={22} />
      </Link>
      <p className="absolute left-1/2 top-4 z-10 -translate-x-1/2 font-extrabold text-white">Videos</p>
      <div className="mx-auto h-full max-w-[520px] snap-y snap-mandatory overflow-y-scroll">
        {posts.map((p) => <VideoItem key={p.id} post={p} sound={sound} onToggleSound={toggleSound} />)}
        <div ref={end} className="h-px" />
        {state === "loading" && <div className="grid h-full place-items-center"><span className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-flare" /></div>}
        {state === "done" && !posts.length && <p className="grid h-full place-items-center text-white/70">No videos yet.</p>}
        {state === "done" && posts.length > 0 && <p className="py-10 text-center text-white/60">You're all caught up ✨</p>}
        {state === "error" && (
          <div className="grid h-full place-items-center">
            <button onClick={() => { setState("idle"); more(); }} className="btn-ghost">Couldn't load videos — try again</button>
          </div>
        )}
      </div>
    </div>
  );
}
