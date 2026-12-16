import { useCallback, useEffect, useState } from "react";
import { FiBell, FiPlus, FiTrash2, FiX } from "react-icons/fi";
import { Spinner } from "../Feed";
import RichText from "../RichText";
import { Toggle } from "../FormBits";
import { createNotice, deleteNotice, fetchNotices, markNoticeViewed, NOTICE_PRIORITIES } from "../../lib/communities";
import { safeUrl } from "../../lib/media";
import { fullDate, timeAgo } from "../../lib/format";
import { useAppSession } from "../../AppSession";

const PRIORITY_STYLE = {
  normal: "border-line",
  important: "border-amber-400/60",
  emergency: "border-red-500/70",
};

export function NoticeCard({ n, canDelete, onDelete }) {
  const { myId } = useAppSession();
  const [open, setOpen] = useState(false);
  const img = safeUrl(n.image_url);
  const toggle = () => {
    if (!open) markNoticeViewed(n.id, myId);
    setOpen((v) => !v);
  };
  return (
    <article className={`rounded-2xl border-2 bg-night-800 p-4 ${PRIORITY_STYLE[n.priority] || PRIORITY_STYLE.normal}`}>
      <button onClick={toggle} className="block w-full text-left">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide">
          {n.is_pinned && <span className="text-flare">📌 Pinned</span>}
          {n.priority === "important" && <span className="text-amber-400">Important</span>}
          {n.priority === "emergency" && <span className="text-red-400">Emergency</span>}
          <span className="ml-auto font-normal normal-case tracking-normal text-dust" title={fullDate(n.created_at)}>{timeAgo(n.created_at)}</span>
        </div>
        <p className="mt-1 text-lg font-extrabold text-star">{n.title}</p>
        {!open && <p className="mt-1 line-clamp-2 text-sm text-mist">{n.content}</p>}
      </button>
      {open && (
        <div className="mt-2">
          <RichText text={n.content} className="text-[15px] leading-6 text-star" />
          {img && <img src={img} alt="" loading="lazy" className="mt-3 max-h-80 w-full rounded-xl object-cover" />}
          <p className="mt-3 text-xs text-dust">
            From {n.author_name || "the team"}{n.expires_at ? ` · until ${new Date(n.expires_at).toLocaleDateString()}` : ""}
          </p>
        </div>
      )}
      {canDelete && (
        <button onClick={() => window.confirm("Delete this notice?") && onDelete(n.id)} className="mt-2 flex items-center gap-1 text-xs text-dust hover:text-red-400">
          <FiTrash2 /> Delete
        </button>
      )}
    </article>
  );
}

function NoticeForm({ community, onDone, onCancel, isFlash }) {
  const { me, myId, notify } = useAppSession();
  const [f, setF] = useState({ title: "", content: "", imageUrl: "", priority: "normal", isPinned: false, expiresAt: "", showInFeed: false });
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const verified = !isFlash && community.verification_tier && community.verification_tier !== "unverified";

  async function submit(e) {
    e.preventDefault();
    if (!f.title.trim() || !f.content.trim() || busy) return;
    if (f.imageUrl.trim() && !safeUrl(f.imageUrl.trim())) return notify("The image link must start with https://", "error");
    setBusy(true);
    try {
      await createNotice(community, me, myId, f, isFlash);
      notify("Notice posted");
      onDone();
    } catch (err) {
      notify(err.message, "error");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-line bg-night-850 p-4">
      <div className="flex items-center justify-between">
        <p className="font-bold text-star">New notice</p>
        <button type="button" onClick={onCancel} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
      </div>
      <input className="field" required maxLength={100} placeholder="Notice Title" value={f.title} onChange={(e) => set("title")(e.target.value)} />
      <textarea className="field min-h-[110px]" required maxLength={2000} placeholder="Enter the full notice details" value={f.content} onChange={(e) => set("content")(e.target.value)} />
      <input className="field" maxLength={500} placeholder="Image URL (Optional)" value={f.imageUrl} onChange={(e) => set("imageUrl")(e.target.value)} />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Priority">
        {NOTICE_PRIORITIES.map((p) => (
          <button key={p.id} type="button" onClick={() => set("priority")(p.id)} aria-pressed={f.priority === p.id}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${f.priority === p.id ? "border-flare bg-flare/15 text-flare" : "border-line text-mist"}`}>
            {p.label}
          </button>
        ))}
      </div>
      <Toggle label="Pin this notice" hint="Keep it at the top" checked={f.isPinned} onChange={set("isPinned")} />
      {verified && <Toggle label="Show in everyone's feed" hint="Verified communities can share notices in the feed" checked={f.showInFeed} onChange={set("showInFeed")} />}
      <label className="block text-sm">
        <span className="mb-1 block font-semibold text-star">Expires (optional)</span>
        <input className="field" type="date" min={new Date().toISOString().slice(0, 10)} value={f.expiresAt} onChange={(e) => set("expiresAt")(e.target.value)} />
      </label>
      <button type="submit" disabled={busy || !f.title.trim() || !f.content.trim()} className="btn-flare w-full !py-2.5 disabled:opacity-50">
        {busy ? "Posting…" : "Post notice"}
      </button>
    </form>
  );
}

/** A community's notice board (the app's CommunityNoticesTab). */
export default function NoticesTab({ community, canPost, isFlash = false }) {
  const { notify } = useAppSession();
  const [list, setList] = useState(null);
  const [writing, setWriting] = useState(false);

  const load = useCallback(() => fetchNotices(community.id, isFlash).then(setList).catch(() => setList([])), [community.id, isFlash]);
  useEffect(() => { load(); }, [load]);

  async function remove(id) {
    try {
      await deleteNotice(id, isFlash);
      setList((l) => l.filter((n) => n.id !== id));
    } catch (e) {
      notify(e.message, "error");
    }
  }

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {canPost && !writing && (
        <button onClick={() => setWriting(true)} className="btn-ghost w-full !py-2.5 text-sm"><FiPlus /> New notice</button>
      )}
      {writing && <NoticeForm community={community} isFlash={isFlash} onCancel={() => setWriting(false)} onDone={() => { setWriting(false); load(); }} />}
      {!list && <Spinner />}
      {list?.length === 0 && (
        <div className="px-6 py-12 text-center">
          <FiBell className="mx-auto text-3xl text-dust" />
          <p className="mt-3 text-mist">No notices yet.</p>
        </div>
      )}
      {list?.map((n) => <NoticeCard key={n.id} n={n} canDelete={canPost} onDelete={remove} />)}
    </div>
  );
}
