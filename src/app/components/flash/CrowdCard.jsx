import { useCallback, useEffect, useRef, useState } from "react";
import { FiX, FiImage, FiMoreHorizontal } from "react-icons/fi";
import { Menu } from "../PostCard";
import { cardNow, createCard, hostCard, pickCard, reactCard, uploadCardMedia } from "../../lib/flashes";
import { safeUrl } from "../../lib/media";
import { useAppSession } from "../../AppSession";
import { FiLock, FiCheckCircle, FiSquare, FiTrash2 } from "react-icons/fi";

const KINDS = {
  shout: { label: "Shout", emoji: "📣", color: "#6366F1" },
  poll: { label: "Poll", emoji: "📊", color: "#22C55E" },
  prediction: { label: "Prediction", emoji: "🔮", color: "#A855F7" },
};
const CARD_REACTIONS = ["🔥", "😂", "😮", "👏", "❤️", "😢"];

/** The host's composer: a shout (with an optional photo or video), a poll or a prediction. */
function CardComposer({ flashId, onDone, onCancel }) {
  const { myId, notify } = useAppSession();
  const [kind, setKind] = useState("shout");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [media, setMedia] = useState(null);
  const [busy, setBusy] = useState(false);
  const file = useRef(null);
  const filled = options.filter((o) => o.trim());

  async function upload(f) {
    if (!f) return;
    setBusy(true);
    try {
      setMedia(await uploadCardMedia(f, myId, flashId));
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function post() {
    setBusy(true);
    try {
      await createCard(flashId, { kind, question: question.trim(), options: kind === "shout" ? [] : filled, media: kind === "shout" ? media : null });
      onDone();
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-2xl border border-line bg-night-850 p-3">
      <div className="flex items-center gap-1">
        {Object.entries(KINDS).map(([k, v]) => (
          <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k}
                  className={`rounded-full px-3 py-1.5 text-sm font-semibold ${kind === k ? "bg-flare/15 text-flare" : "text-mist hover:bg-night-700"}`}>
            {v.emoji} {v.label}
          </button>
        ))}
        <button onClick={onCancel} className="ml-auto grid h-7 w-7 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
      </div>
      <textarea className="field min-h-[64px] text-sm" maxLength={kind === "shout" ? 280 : 120} value={question} onChange={(e) => setQuestion(e.target.value)}
                placeholder={kind === "shout" ? "Say something to the crowd" : kind === "poll" ? "Ask the crowd" : "What will happen?"} />
      {kind !== "shout" && options.map((o, i) => (
        <div key={i} className="flex gap-2">
          <input className="field !py-2 text-sm" maxLength={40} placeholder={`Answer ${i + 1}`} value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} />
          {i > 1 && <button onClick={() => setOptions(options.filter((_, j) => j !== i))} className="grid w-9 place-items-center text-dust" aria-label="Remove answer"><FiX /></button>}
        </div>
      ))}
      {kind !== "shout" && options.length < 4 && <button onClick={() => setOptions([...options, ""])} className="text-sm font-semibold text-accent">+ Add answer</button>}
      {kind === "shout" && (
        <div className="flex items-center gap-2">
          <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          <button onClick={() => file.current?.click()} disabled={busy} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm text-mist hover:text-star"><FiImage /> {media ? "Change" : "Photo or video"}</button>
          {media && <span className="text-xs text-dust">{media.type === "video" ? "🎬 Video added" : "🖼️ Photo added"} <button onClick={() => setMedia(null)} className="ml-1 text-red-400">remove</button></span>}
        </div>
      )}
      <button onClick={post} disabled={busy || question.trim().length < 2 || (kind !== "shout" && filled.length < 2)} className="btn-flare w-full !py-2 text-sm disabled:opacity-50">
        {busy ? "Posting…" : `Post ${KINDS[kind].label.toLowerCase()}`}
      </button>
    </div>
  );
}

/**
 * Crowd cards (the app's FlashPredictionBar): the host's line to everyone —
 * a shout, a poll, or a prediction the host settles later ("Called it" badge
 * for everyone who picked right). Everyone can react with emoji.
 */
export default function CrowdCard({ flashId, isHost, member, live, refreshKey, onBlocked }) {
  const { notify } = useAppSession();
  const [card, setCard] = useState(null);
  const [writing, setWriting] = useState(false);
  const [menu, setMenu] = useState(false);
  const load = useCallback(() => cardNow(flashId).then(setCard).catch(() => {}), [flashId]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const act = (fn) => fn().then(load).catch((e) => notify(e.message, "error"));

  if (!card) {
    if (!isHost || !live) return null;
    return (
      <div className="mx-3 my-2">
        {writing ? <CardComposer flashId={flashId} onCancel={() => setWriting(false)} onDone={() => { setWriting(false); load(); }} />
          : <button onClick={() => setWriting(true)} className="w-full rounded-2xl border border-dashed border-line py-2.5 text-sm font-semibold text-mist hover:text-star">📣 Talk to the crowd: shout, poll or prediction</button>}
      </div>
    );
  }

  const k = KINDS[card.kind] || KINDS.shout;
  const counts = card.counts || [];
  const total = counts.reduce((a, b) => a + b, 0);
  const picked = card.my_pick;
  const closed = card.locked || card.settled;
  const media = card.media && safeUrl(card.media.url) ? card.media : null;
  const mine = new Set(card.my_reactions || []);
  const hostItems = [];
  if (isHost && !card.settled) {
    if (card.kind !== "shout" && !card.locked) hostItems.push({ icon: FiLock, label: "Lock picks", onClick: () => act(() => hostCard(card.id, "lock")) });
    if (card.kind === "prediction") {
      card.options.forEach((o, i) => hostItems.push({ icon: FiCheckCircle, label: `Settle: "${o}" was right`, onClick: () => act(() => hostCard(card.id, "settle", i)) }));
    } else hostItems.push({ icon: FiSquare, label: "End it", onClick: () => act(() => hostCard(card.id, "end")) });
    hostItems.push({ icon: FiTrash2, label: "Cancel card", danger: true, onClick: () => window.confirm("Cancel this card?") && act(() => hostCard(card.id, "cancel")) });
  }

  return (
    <div className="mx-3 my-2">
      <article className="rounded-2xl border-2 bg-night-800 p-3.5" style={{ borderColor: `${k.color}99` }}>
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide" style={{ color: k.color }}>
          {k.emoji} {k.label}{card.settled ? " · Settled" : card.locked ? " · Locked" : ""}
          {hostItems.length > 0 && (
            <span className="relative ml-auto">
              <button onClick={() => setMenu((v) => !v)} className="grid h-7 w-7 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Host actions"><FiMoreHorizontal /></button>
              {menu && <Menu items={hostItems} onClose={() => setMenu(false)} />}
            </span>
          )}
        </div>
        <p className="mt-1 whitespace-pre-wrap text-[15px] font-semibold text-star">{card.question}</p>
        {media && (media.type === "video"
          ? <video src={media.url} controls playsInline className="mt-2 max-h-72 w-full rounded-xl bg-black" />
          : <img src={media.url} alt="" className="mt-2 max-h-72 w-full rounded-xl object-cover" />)}
        {card.kind !== "shout" && (
          <div className="mt-2 space-y-1.5">
            {(card.options || []).map((o, i) => {
              const pct = total ? Math.round(((counts[i] || 0) / total) * 100) : 0;
              const right = card.settled && card.correct === i;
              const showing = picked != null || closed;
              return (
                <button key={i} disabled={closed}
                        onClick={() => (!member ? onBlocked() : act(() => pickCard(card.id, i)))}
                        className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-sm ${picked === i ? "border-flare" : "border-line"} ${right ? "ring-2 ring-emerald-400" : ""}`}>
                  {showing && <span className="absolute inset-y-0 left-0 bg-flare/15" style={{ width: `${pct}%` }} aria-hidden />}
                  <span className="relative flex justify-between gap-2 text-star">
                    <span>{o}{right ? " ✅" : ""}</span>{showing && <span className="text-dust">{pct}%</span>}
                  </span>
                </button>
              );
            })}
            <p className="text-xs text-dust">{total} {total === 1 ? "pick" : "picks"}{card.kind === "prediction" && card.badge ? ` · right answers earn ${card.badge.name}` : ""}{card.earned ? " · You called it! 🎉" : ""}</p>
          </div>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CARD_REACTIONS.map((e) => (
            <button key={e} onClick={() => (!member ? onBlocked() : act(() => reactCard(card.id, e)))} aria-pressed={mine.has(e)}
                    className={`rounded-full border px-2.5 py-1 text-sm ${mine.has(e) ? "border-flare bg-flare/15" : "border-line hover:bg-night-700"}`}>
              {e} {card.reactions?.[e] ? <span className="text-xs text-mist">{card.reactions[e]}</span> : null}
            </button>
          ))}
        </div>
      </article>
      {isHost && live && !writing && card.settled && (
        <button onClick={() => setWriting(true)} className="mt-2 w-full text-sm font-semibold text-accent">+ New card</button>
      )}
      {writing && <div className="mt-2"><CardComposer flashId={flashId} onCancel={() => setWriting(false)} onDone={() => { setWriting(false); load(); }} /></div>}
    </div>
  );
}
