import { useEffect, useRef, useState } from "react";
import { FiMic, FiSend, FiSquare, FiTrash2 } from "react-icons/fi";
import { Spinner } from "../Feed";
import { safeUrl } from "../../lib/media";
import { formatDuration, searchGifs, stickerPacks } from "../../lib/messaging";

/** GIF search (trending when empty), like the app's InlineGifPanel. */
export function GifPanel({ onPick }) {
  const [q, setQ] = useState("");
  const [gifs, setGifs] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setError(false);
      searchGifs(q).then((g) => live && setGifs(g)).catch(() => { if (live) { setGifs([]); setError(true); } });
    }, q ? 350 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return (
    <div className="flex h-72 flex-col">
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search GIFs"
             className="mx-2 mb-2 rounded-full border border-line bg-night-850 px-4 py-2 text-sm text-star placeholder-dust focus:border-flare focus:outline-none" />
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {!gifs ? <Spinner /> : error ? <p className="py-8 text-center text-sm text-dust">Couldn't load GIFs. Try again.</p>
          : !gifs.length ? <p className="py-8 text-center text-sm text-dust">No GIFs found.</p> : (
            <div className="columns-3 gap-1.5 sm:columns-4">
              {gifs.map((g) => {
                const preview = safeUrl(g.preview);
                return preview && (
                  <button key={g.id} onClick={() => onPick(g.url)} className="mb-1.5 block w-full overflow-hidden rounded-lg hover:opacity-80" aria-label="Send GIF">
                    <img src={preview} alt="" loading="lazy" className="w-full" />
                  </button>
                );
              })}
            </div>
          )}
      </div>
      <p className="px-3 pt-1 text-right text-[10px] text-dust">Powered by GIPHY</p>
    </div>
  );
}

/** Built-in emoji stickers, then the creator packs you can use. */
export function StickerPanel({ onPick }) {
  const [packs, setPacks] = useState(null);
  const [tab, setTab] = useState(0);
  useEffect(() => { stickerPacks().then(setPacks).catch(() => setPacks([])); }, []);
  if (!packs) return <div className="h-72"><Spinner /></div>;
  const pack = packs[tab] || packs[0];
  return (
    <div className="flex h-72 flex-col">
      <div className="flex gap-1 overflow-x-auto px-2 pb-2">
        {packs.map((p, i) => (
          <button key={p.id} onClick={() => setTab(i)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${i === tab ? "bg-flare text-night-950" : "bg-night-800 text-mist hover:text-star"}`}>
            {p.name || "Stickers"}
          </button>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-5 content-start gap-1.5 overflow-y-auto px-2 sm:grid-cols-6">
        {(pack?.stickers || []).map((s) => {
          const emoji = typeof s.url === "string" && s.url.startsWith("emoji:") ? s.url.slice(6) : null;
          const src = emoji ? null : safeUrl(s.url);
          if (!emoji && !src) return null;
          return (
            <button key={s.id || s.url} onClick={() => onPick(s.url)} className="grid aspect-square place-items-center rounded-xl hover:bg-night-700" aria-label="Send sticker">
              {emoji ? <span className="text-4xl">{emoji}</span> : <img src={src} alt="" loading="lazy" className="h-full w-full object-contain p-1" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const BARS = 40;
const MAX_SECONDS = 300;

/** Loudness readings (dBFS) → 40 levels 0-100, like the app's waveformFromDecibels. */
function waveformFrom(readings) {
  if (!readings.length) return [];
  const level = (db) => (Number.isFinite(db) ? ((Math.max(-50, Math.min(0, db)) + 50) / 50) * 100 : 0);
  const out = [];
  for (let i = 0; i < BARS; i++) {
    const from = Math.floor((i * readings.length) / BARS);
    const to = Math.max(from + 1, Math.floor(((i + 1) * readings.length) / BARS));
    const slice = readings.slice(from, to);
    out.push(Math.round(slice.reduce((s, v) => s + level(v), 0) / slice.length));
  }
  return out;
}

function recorderType() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

/**
 * Record a voice note in the browser. Calls onDone(file, seconds, waveform),
 * or onCancel. Starts recording as soon as it opens.
 */
export function VoiceRecorder({ onDone, onCancel, onError }) {
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const rec = useRef(null);
  const chunks = useRef([]);
  const readings = useRef([]);
  const started = useRef(0);
  const cleanup = useRef(() => {});
  const keep = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const type = recorderType();
      if (type === null || !navigator.mediaDevices?.getUserMedia) {
        onError("This browser can't record voice messages.");
        return;
      }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        onError("Allow the microphone for this site to record a voice message.");
        return;
      }
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const sampler = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const db = 20 * Math.log10(Math.sqrt(sum / buf.length) || 1e-8);
        readings.current.push(db);
        setLevel(Math.max(0, Math.min(1, (db + 50) / 50)));
        const s = (Date.now() - started.current) / 1000;
        setSeconds(s);
        if (s >= MAX_SECONDS) stop(true);
      }, 100);

      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      rec.current = r;
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        const secs = Math.max(1, Math.round((Date.now() - started.current) / 1000));
        cleanup.current();
        if (!keep.current) return;
        const mime = (r.mimeType || type || "audio/webm").split(";")[0];
        const ext = mime === "audio/mp4" ? "m4a" : mime === "audio/ogg" ? "ogg" : "webm";
        const file = new File(chunks.current, `voice-note-${Date.now()}.${ext}`, { type: mime });
        if (file.size < 800) { onCancel(); return; }
        onDone(file, secs, waveformFrom(readings.current));
      };
      cleanup.current = () => {
        clearInterval(sampler);
        stream.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => {});
      };
      started.current = Date.now();
      r.start(250);
    })();
    return () => {
      cancelled = true;
      keep.current = false;
      if (rec.current?.state === "recording") rec.current.stop();
      else cleanup.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stop(send) {
    keep.current = send;
    if (rec.current?.state === "recording") rec.current.stop();
    if (!send) onCancel();
  }

  return (
    <div className="flex items-center gap-3 px-1">
      <button onClick={() => stop(false)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-red-400 hover:bg-red-500/10" aria-label="Discard recording">
        <FiTrash2 />
      </button>
      <div className="flex flex-1 items-center gap-3 rounded-full border border-red-500/40 bg-night-850 px-4 py-2.5">
        <span className="relative grid h-3 w-3 place-items-center">
          <span className="absolute h-3 w-3 animate-ping rounded-full bg-red-500/60" />
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
        </span>
        <span className="text-sm font-semibold tabular-nums text-star">{formatDuration(seconds)}</span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-night-700">
          <span className="block h-full rounded-full bg-red-400 transition-[width] duration-100" style={{ width: `${Math.round(level * 100)}%` }} />
        </span>
        <FiMic className="text-dust" />
      </div>
      <button onClick={() => stop(true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-flare-gradient text-night-950" aria-label="Send voice message">
        {seconds < 0.5 ? <FiSquare /> : <FiSend />}
      </button>
    </div>
  );
}
