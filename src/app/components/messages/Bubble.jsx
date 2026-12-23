import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiDownload, FiExternalLink, FiFileText, FiLink, FiPause, FiPlay } from "react-icons/fi";
import Avatar from "../Avatar";
import RichText from "../RichText";
import { safeUrl, parseMedia } from "../../lib/media";
import { useChatMedia } from "../../lib/chatMedia";
import { DECRYPT_FAILED } from "../../lib/e2e";
import { formatDuration, formatSize, mediaTypeOfBareUrl } from "../../lib/messaging";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Long messages fold after a few lines, with "Read more" (the app's ExpandableMessageText). */
function LongText({ text }) {
  const [open, setOpen] = useState(false);
  if (text.length <= 700 || open) return <RichText text={text} className="whitespace-pre-wrap break-words" />;
  return (
    <>
      <RichText text={`${text.slice(0, 600).trimEnd()}…`} className="whitespace-pre-wrap break-words" />
      <button onClick={() => setOpen(true)} className="mt-0.5 text-sm font-semibold underline-offset-2 hover:underline">Read more</button>
    </>
  );
}

/** Only one voice note plays at a time. */
let playing = null;

function VoicePlayer({ src, duration, waveform, mine }) {
  const audio = useRef(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(duration || 0);
  const bars = Array.isArray(waveform) && waveform.length >= 8 ? waveform.map((v) => Math.max(0, Math.min(100, Number(v) || 0))) : null;

  useEffect(() => () => { if (playing === audio.current) playing = null; }, []);

  function toggle() {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      if (playing && playing !== a) playing.pause();
      playing = a;
      a.play().catch(() => setOn(false));
    } else {
      a.pause();
    }
  }
  function seek(e) {
    const a = audio.current;
    if (!a || !length) return;
    const box = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * length;
  }
  const progress = length ? at / length : 0;
  return (
    <div className="flex w-60 max-w-full items-center gap-2.5 py-0.5">
      <audio ref={audio} src={src} preload="metadata" hidden
             onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => { setOn(false); setAt(0); }}
             onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
             onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)} />
      <button onClick={toggle} aria-label={on ? "Pause" : "Play voice message"}
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${mine ? "bg-white/20 text-white" : "bg-flare text-night-950"}`}>
        {on ? <FiPause /> : <FiPlay className="ml-0.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex h-7 cursor-pointer items-center gap-[2px]" onClick={seek} role="slider" aria-label="Position" aria-valuenow={Math.round(progress * 100)}>
          {bars ? bars.map((v, i) => (
            <span key={i} className={`w-[3px] flex-1 rounded-full ${i / bars.length < progress ? (mine ? "bg-white" : "bg-flare") : mine ? "bg-white/40" : "bg-night-500"}`}
                  style={{ height: `${Math.max(8, v)}%` }} />
          )) : (
            <span className={`relative h-1 w-full rounded-full ${mine ? "bg-white/30" : "bg-night-500"}`}>
              <span className={`absolute inset-y-0 left-0 rounded-full ${mine ? "bg-white" : "bg-flare"}`} style={{ width: `${progress * 100}%` }} />
            </span>
          )}
        </div>
        <p className={`text-[11px] ${mine ? "text-white/70" : "text-dust"}`}>{formatDuration(on || at ? at : length)}</p>
      </div>
    </div>
  );
}

function SharedPost({ m, mine }) {
  const d = m.shared_post_data || {};
  const media = parseMedia(Array.isArray(d.mediaUrls) ? d.mediaUrls : []);
  const id = m.shared_post_id || d.id;
  const card = (
    <div className={`w-64 max-w-full rounded-xl border p-3 text-left ${mine ? "border-white/25 bg-white/10" : "border-line bg-night-800"}`}>
      <div className="flex items-center gap-2">
        <Avatar size="xs" src={d.isAnonymous ? null : d.authorAvatarUrl} name={d.authorName} anonymous={!!d.isAnonymous} />
        <p className="min-w-0 truncate text-sm font-bold">{d.isAnonymous ? "Anonymous" : d.authorName || "Starstreak user"}</p>
      </div>
      {d.content && <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-sm">{String(d.content)}</p>}
      {media.images[0] && <img src={media.images[0]} alt="" loading="lazy" className="mt-2 max-h-48 w-full rounded-lg object-cover" />}
      {media.link && <p className="mt-1.5 flex items-center gap-1 truncate text-xs opacity-80"><FiLink className="shrink-0" /> {media.link.replace(/^https?:\/\//, "")}</p>}
      <p className={`mt-2 flex items-center gap-1 text-xs font-semibold ${mine ? "text-white/80" : "text-accent"}`}><FiExternalLink /> View post</p>
    </div>
  );
  return id && UUID.test(id) ? <Link to={`/post/${id}`}>{card}</Link> : card;
}

function ExternalLink({ m, mine }) {
  const url = safeUrl(m.external_content_url);
  const title = m.external_content_metadata?.title;
  if (!url) return <span>🔗 Shared a link</span>;
  const inApp = (() => {
    try {
      const u = new URL(url);
      return /(^|\.)starstreak\.org$/i.test(u.hostname) ? u.pathname + u.search : null;
    } catch { return null; }
  })();
  const body = (
    <span className={`flex w-64 max-w-full flex-col rounded-xl border p-3 ${mine ? "border-white/25 bg-white/10" : "border-line bg-night-800"}`}>
      {title && <span className="line-clamp-2 text-sm font-bold">{title}</span>}
      <span className="flex items-center gap-1 truncate text-xs opacity-80"><FiLink className="shrink-0" /> {url.replace(/^https?:\/\//, "").slice(0, 60)}</span>
    </span>
  );
  return inApp ? <a href={inApp}>{body}</a> : <a href={url} target="_blank" rel="noopener noreferrer nofollow">{body}</a>;
}

function FileCard({ m, mine, href }) {
  return (
    <a href={href || undefined} target="_blank" rel="noopener noreferrer" download={m.file_name || true}
       className={`flex w-64 max-w-full items-center gap-3 rounded-xl p-2.5 ${mine ? "bg-white/10" : "bg-night-800"} ${href ? "" : "pointer-events-none opacity-60"}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${mine ? "bg-white/15" : "bg-flare/15 text-flare"}`}><FiFileText /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{m.file_name || m.content || "File"}</span>
        <span className="block text-xs opacity-70">{formatSize(m.file_size) || (m.message_type === "document" ? "Document" : "File")}</span>
      </span>
      <FiDownload className="shrink-0 opacity-80" />
    </a>
  );
}

/** What a message shows inside its bubble (every type the app sends). */
export default function MessageBody({ m, mine }) {
  // Chat media is private: a signed link (null while it's being made).
  const media = useChatMedia(safeUrl(m.media_url));
  const poster = useChatMedia(safeUrl(m.thumbnail_url));
  const text = m.text === DECRYPT_FAILED ? "🔒 This message can't be read on this device." : m.text ?? m.content ?? "";
  let type = m.message_type;
  // Older GIFs, stickers and photos were sent as a bare address.
  if ((type === "text" || type === "link") && !m.is_encrypted) type = mediaTypeOfBareUrl(text) || type;

  switch (type) {
    case "image": {
      const src = media || (m.message_type === "text" ? safeUrl(text) : null);
      const caption = m.message_type === "image" && text && text !== "Photo" && !/^https?:\/\//.test(text) ? text : null;
      return (
        <>
          {src ? (
            <a href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt="Photo" loading="lazy" className="max-h-80 rounded-xl object-cover" /></a>
          ) : <div className="h-40 w-56 animate-pulse rounded-xl bg-night-600" aria-label="Loading photo" />}
          {caption && <RichText text={caption} className="mt-1" />}
        </>
      );
    }
    case "video": {
      const src = media || (m.message_type === "text" ? safeUrl(text) : null);
      return src ? <video src={src} poster={poster || undefined} controls preload="metadata" className="max-h-80 max-w-full rounded-xl" />
        : <div className="h-40 w-56 animate-pulse rounded-xl bg-night-600" aria-label="Loading video" />;
    }
    case "voice":
      return media ? <VoicePlayer src={media} duration={m.duration} waveform={m.external_content_metadata?.waveform} mine={mine} /> : <p className="text-sm">🎤 Voice message</p>;
    case "audio":
      return media ? (
        <div className="w-64 max-w-full">
          <p className="mb-1 truncate text-xs opacity-80">🎵 {m.file_name || "Audio"}</p>
          <audio src={media} controls preload="metadata" className="w-full" />
        </div>
      ) : <p className="text-sm">🎵 Audio</p>;
    case "document":
    case "file":
      return <FileCard m={m} mine={mine} href={media} />;
    case "gif": {
      const src = safeUrl(m.gif_url) || safeUrl(text) || media;
      return src ? <img src={src} alt="GIF" loading="lazy" className="max-h-56 rounded-xl" /> : <span>🎬 GIF</span>;
    }
    case "sticker": {
      const raw = m.sticker_url || text || m.media_url || "";
      if (raw.startsWith("emoji:")) return <span className="block text-6xl leading-tight" role="img" aria-label="Sticker">{raw.slice(6)}</span>;
      const src = safeUrl(raw) || media;
      return src ? <img src={src} alt="Sticker" loading="lazy" className="h-32 w-32 object-contain" /> : <span>🎨 Sticker</span>;
    }
    case "sharedPost":
      return <SharedPost m={m} mine={mine} />;
    case "externalContent":
      return <ExternalLink m={m} mine={mine} />;
    default:
      return <LongText text={text} />;
  }
}
