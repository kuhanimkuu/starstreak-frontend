import { useEffect, useRef, useState } from "react";
import { FiImage, FiBarChart2, FiEyeOff, FiX, FiPlus, FiFileText, FiLink, FiChevronDown, FiUsers, FiZap, FiCheck, FiUser } from "react-icons/fi";
import Avatar from "./Avatar";
import MentionTextarea from "./MentionTextarea";
import RepostPreview from "./RepostPreview";
import { CommunityIcon } from "./CommunityIcon";
import {
  createPost, checkDocument, checkMedia, DOC_EXT, fetchPostableSpaces, IMAGE_TYPES, MAX_DOCS, MAX_MEDIA, VIDEO_TYPES,
} from "../lib/api";
import { useAppSession } from "../AppSession";

const LIMIT = 10000;
const DURATIONS = [
  { label: "No end", hours: 0 },
  { label: "1 day", hours: 24 },
  { label: "3 days", hours: 72 },
  { label: "7 days", hours: 168 },
];
const MAX_POLL_OPTIONS = 4;

function sizeLabel(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** "Post to the main feed as" — you, or a community / Flash you run (as the app). */
function PostAsPicker({ spaces, value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  if (!spaces.length) return null;
  return (
    <div ref={ref} className="relative mb-1">
      <button type="button" onClick={() => setOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-full border border-flare/40 px-3 py-1 text-xs font-bold text-flare hover:bg-flare/10">
        Post as {value ? value.name : "you"} <FiChevronDown />
      </button>
      {open && (
        <div className="absolute left-0 top-8 z-40 w-72 overflow-hidden rounded-2xl border border-line bg-night-800 py-1 shadow-night">
          <p className="px-4 pb-1 pt-2 text-xs font-bold text-dust">Post to the main feed as</p>
          <button type="button" onClick={() => { onChange(null); setOpen(false); }} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-night-700">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-night-700"><FiUser /></span>
            <span className="flex-1 text-star">You</span>
            {!value && <FiCheck className="text-flare" />}
          </button>
          {spaces.map((s) => (
            <button key={s.id} type="button" onClick={() => { onChange(s); setOpen(false); }} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-night-700">
              <CommunityIcon src={s.image_url} name={s.name} className="h-8 w-8" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-star">{s.name}</span>
                <span className="flex items-center gap-1 text-xs text-dust">{s.kind === "flash" ? <><FiZap /> Flash</> : <><FiUsers /> Community</>}</span>
              </span>
              {value?.id === s.id && <FiCheck className="text-flare" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Write a post: text with @mentions and #hashtags, up to 10 photos and
 * videos, documents, a link, a poll, optionally anonymous. `adapter` posts
 * into a community / Flash instead of the feed (lib/adapters). `repost`
 * ({id, name, username}) quotes a post.
 */
export default function Composer({ onPosted, autoFocus = false, compact = false, adapter = null, placeholder, repost = null }) {
  const { myId, me, notify, requireAccount, isGuest } = useAppSession();
  const [text, setText] = useState("");
  const [media, setMedia] = useState([]); // { file, url, video }
  const [docs, setDocs] = useState([]); // File[]
  const [link, setLink] = useState(null); // null = closed, string = open
  const [poll, setPoll] = useState(null); // { question, options[], hours }
  const allowAnonymous = adapter ? adapter.allowAnonymousPosts : true;
  const [anonymous, setAnonymous] = useState(allowAnonymous && !!me?.default_anonymous_mode);
  const [spaces, setSpaces] = useState([]);
  const [postAs, setPostAs] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mediaInput = useRef(null);
  const docInput = useRef(null);

  // Free the previews when the composer goes away.
  const previews = useRef(media);
  previews.current = media;
  useEffect(() => () => previews.current.forEach((m) => URL.revokeObjectURL(m.url)), []);

  useEffect(() => {
    if (!adapter && myId) fetchPostableSpaces().then(setSpaces).catch(() => {});
  }, [adapter, myId]);

  function addMedia(files) {
    setError("");
    const picked = [...files];
    const bad = picked.map(checkMedia).find(Boolean);
    const ok = picked.filter((f) => !checkMedia(f));
    if (bad) setError(bad);
    const room = MAX_MEDIA - media.length;
    if (ok.length > room) setError(`A post can have up to ${MAX_MEDIA} photos and videos; the first ${MAX_MEDIA} were added.`);
    setMedia((cur) => [...cur, ...ok.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file), video: VIDEO_TYPES.includes(file.type) }))]);
  }

  function addDocs(files) {
    setError("");
    const picked = [...files];
    const bad = picked.map(checkDocument).find(Boolean);
    if (bad) setError(bad);
    const ok = picked.filter((f) => !checkDocument(f));
    setDocs((cur) => [...cur, ...ok].slice(0, MAX_DOCS));
  }

  const pollValid = !poll || (poll.question.trim() && poll.options.filter((o) => o.trim()).length >= 2);
  const hasContent = text.trim() || media.length || docs.length || poll || (link || "").trim() || repost;
  const canPost = !busy && text.length <= LIMIT && pollValid && hasContent;

  async function submit() {
    if (!requireAccount("create posts") || !canPost) return;
    setBusy(true);
    setError("");
    try {
      const input = {
        me,
        myId,
        content: text,
        images: media.map((m) => m.file),
        documents: docs,
        link: link || null,
        repost,
        anonymous: postAs ? false : anonymous,
        postAs: postAs ? { kind: postAs.kind, id: postAs.id } : null,
        poll: poll && {
          question: poll.question,
          options: poll.options.filter((o) => o.trim()),
          expiresAt: poll.hours ? new Date(Date.now() + poll.hours * 3600000) : null,
        },
      };
      const post = adapter ? await adapter.create(input) : await createPost(input);
      setText("");
      media.forEach((m) => URL.revokeObjectURL(m.url));
      setMedia([]);
      setDocs([]);
      setLink(null);
      setPoll(null);
      notify(input.anonymous ? "Posted anonymously" : "Posted");
      onPosted?.(post);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const left = LIMIT - text.length;
  const showAnon = allowAnonymous && !postAs;

  return (
    <div className={`flex gap-3 ${compact ? "" : "border-b border-line px-4 py-3"}`}>
      {postAs ? <CommunityIcon src={postAs.image_url} name={postAs.name} className="h-11 w-11" />
        : <Avatar anonymous={anonymous} src={me?.avatar_url} name={me?.display_name} />}
      <div className="min-w-0 flex-1">
        {!adapter && <PostAsPicker spaces={spaces} value={postAs} onChange={(s) => { setPostAs(s); if (s) setAnonymous(false); }} />}
        {anonymous && !postAs && (
          <p className="mb-1 text-xs font-semibold text-mist">
            Posting as <span className="text-star">{me?.anonymous_name || "Anonymous"}</span> — your name won't be shown
          </p>
        )}
        <MentionTextarea
          value={text}
          autoFocus={autoFocus}
          autoGrow
          onChange={setText}
          onSubmit={submit}
          onFocus={() => isGuest && requireAccount("create posts")}
          placeholder={repost ? "Add your thoughts" : poll ? "Add some context (optional)" : placeholder || "What's happening?"}
          rows={compact ? 4 : 2}
          maxLength={LIMIT + 500}
          className="w-full resize-none bg-transparent py-2 text-lg text-star placeholder-dust focus:outline-none"
        />

        {repost?.id && <div className="-mx-5"><RepostPreview sourceId={repost.id} /></div>}

        {media.length > 0 && (
          <div className={`mt-2 grid gap-2 ${media.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
            {media.map((m, i) => (
              <div key={m.url} className="relative overflow-hidden rounded-2xl border border-line bg-black">
                {m.video
                  ? <video src={m.url} className="aspect-video w-full object-cover" muted playsInline controls />
                  : <img src={m.url} alt="" className="aspect-video w-full object-cover" />}
                <button onClick={() => { URL.revokeObjectURL(m.url); setMedia(media.filter((_, j) => j !== i)); }} aria-label="Remove"
                        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white">
                  <FiX />
                </button>
              </div>
            ))}
          </div>
        )}

        {docs.length > 0 && (
          <div className="mt-2 space-y-2">
            {docs.map((d, i) => (
              <div key={`${d.name}-${i}`} className="flex items-center gap-3 rounded-xl border border-line bg-night-850 p-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-flare/15 text-flare"><FiFileText /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-star">{d.name}</span>
                  <span className="block text-xs text-dust">{sizeLabel(d.size)}</span>
                </span>
                <button onClick={() => setDocs(docs.filter((_, j) => j !== i))} className="grid h-8 w-8 place-items-center rounded-full text-dust hover:bg-night-700" aria-label="Remove document"><FiX /></button>
              </div>
            ))}
          </div>
        )}

        {link !== null && (
          <div className="mt-2 flex gap-2">
            <input className="field !py-2 text-sm" placeholder="https://example.com" value={link} autoFocus
                   onChange={(e) => setLink(e.target.value)} maxLength={2000} inputMode="url" />
            <button onClick={() => setLink(null)} className="grid w-10 shrink-0 place-items-center rounded-xl text-dust hover:bg-night-700" aria-label="Remove link"><FiX /></button>
          </div>
        )}

        {poll && (
          <div className="mt-2 space-y-2 rounded-2xl border border-line p-3">
            <input className="field" placeholder="Ask a question..." maxLength={100} value={poll.question}
                   onChange={(e) => setPoll({ ...poll, question: e.target.value })} />
            {poll.options.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input className="field" placeholder={`Option ${i + 1}${i > 1 ? " (optional)" : ""}`} maxLength={50} value={o}
                       onChange={(e) => setPoll({ ...poll, options: poll.options.map((x, j) => (j === i ? e.target.value : x)) })} />
                {i > 1 && (
                  <button onClick={() => setPoll({ ...poll, options: poll.options.filter((_, j) => j !== i) })}
                          className="grid w-11 shrink-0 place-items-center rounded-xl text-dust hover:bg-night-700 hover:text-star" aria-label="Remove option">
                    <FiX />
                  </button>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {poll.options.length < MAX_POLL_OPTIONS ? (
                <button onClick={() => setPoll({ ...poll, options: [...poll.options, ""] })}
                        className="flex items-center gap-1 text-sm font-semibold text-accent hover:text-gold">
                  <FiPlus /> Add option
                </button>
              ) : <span />}
              <label className="flex items-center gap-2 text-sm text-mist">
                Poll length
                <select value={poll.hours} onChange={(e) => setPoll({ ...poll, hours: Number(e.target.value) })}
                        className="rounded-lg border border-night-600 bg-night-850 px-2 py-1 text-star">
                  {DURATIONS.map((d) => <option key={d.hours} value={d.hours}>{d.label}</option>)}
                </select>
              </label>
            </div>
            <button onClick={() => setPoll(null)} className="text-sm font-semibold text-red-400 hover:text-red-300">Remove poll</button>
          </div>
        )}

        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

        <div className="mt-2 flex items-center gap-1 border-t border-line pt-2">
          <input ref={mediaInput} type="file" accept={[...IMAGE_TYPES, ...VIDEO_TYPES].join(",")} multiple hidden
                 onChange={(e) => { addMedia(e.target.files); e.target.value = ""; }} />
          <input ref={docInput} type="file" accept={DOC_EXT.map((x) => `.${x}`).join(",")} multiple hidden
                 onChange={(e) => { addDocs(e.target.files); e.target.value = ""; }} />
          <button onClick={() => requireAccount("create posts") && mediaInput.current?.click()} disabled={media.length >= MAX_MEDIA}
                  className="grid h-9 w-9 place-items-center rounded-full text-flare hover:bg-flare/10 disabled:opacity-40" aria-label="Add photos or videos" title="Photos and videos">
            <FiImage />
          </button>
          <button onClick={() => requireAccount("create posts") && docInput.current?.click()} disabled={docs.length >= MAX_DOCS}
                  className="grid h-9 w-9 place-items-center rounded-full text-flare hover:bg-flare/10 disabled:opacity-40" aria-label="Add documents" title="Documents">
            <FiFileText />
          </button>
          <button onClick={() => requireAccount("create posts") && setLink((l) => (l === null ? "" : l))} disabled={link !== null}
                  className="grid h-9 w-9 place-items-center rounded-full text-flare hover:bg-flare/10 disabled:opacity-40" aria-label="Add a link" title="Link">
            <FiLink />
          </button>
          <button onClick={() => requireAccount("create polls") && setPoll((p) => p || { question: "", options: ["", ""], hours: 24 })}
                  className={`grid h-9 w-9 place-items-center rounded-full hover:bg-flare/10 ${poll ? "bg-flare/15 text-flare" : "text-flare"}`}
                  aria-label="Add a poll" title="Poll">
            <FiBarChart2 />
          </button>
          {showAnon && (
            <button onClick={() => setAnonymous((v) => !v)} aria-pressed={anonymous} title="Post anonymously"
                    className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors ${anonymous ? "bg-flare/15 text-flare" : "text-mist hover:bg-night-700"}`}>
              <FiEyeOff /> <span className="hidden sm:inline">Anonymous</span>
            </button>
          )}
          <div className="ml-auto flex items-center gap-3">
            {text.length > LIMIT - 500 && (
              <span className={`text-sm ${left < 0 ? "text-red-400" : "text-dust"}`}>{left}</span>
            )}
            <button onClick={submit} disabled={!canPost} className="btn-flare !px-5 !py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0">
              {busy ? "Posting…" : "Post"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
