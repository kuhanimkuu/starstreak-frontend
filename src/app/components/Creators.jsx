import { useCallback, useEffect, useRef, useState } from "react";
import { FiPlus, FiTrash2, FiFlag, FiGlobe, FiUser, FiX } from "react-icons/fi";
import { Spinner } from "./Feed";
import {
  createAvatarItem, createStickerPack, deleteCreatorItem, reportCreatorItem, requestPublic, uploadCreatorFile,
  usableAvatarItems, usableStickerPacks,
} from "../lib/creators";
import { updateMyProfile } from "../lib/people";
import { useAppSession } from "../AppSession";

const STATUS = { pending: "In review", approved: "Public", rejected: "Not approved" };

/** Make a sticker pack: up to 12 images and a name, for yourself or a space you host. */
function PackForm({ ownerKind, ownerId, onDone, onCancel }) {
  const { notify } = useAppSession();
  const [name, setName] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  async function make() {
    setBusy(true);
    try {
      const urls = [];
      for (const f of files) urls.push(await uploadCreatorFile("stickers", f));
      await createStickerPack(ownerKind, ownerId, name.trim(), urls);
      notify("Sticker pack made");
      onDone();
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-night-850 p-3">
      <div className="flex items-center justify-between"><p className="font-bold text-star">New sticker pack</p>
        <button onClick={onCancel} className="grid h-7 w-7 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button></div>
      <input className="field !py-2 text-sm" maxLength={40} placeholder="Pack name" value={name} onChange={(e) => setName(e.target.value)} />
      <input ref={input} type="file" multiple hidden accept="image/png,image/webp,image/gif" onChange={(e) => { setFiles((c) => [...c, ...e.target.files].slice(0, 12)); e.target.value = ""; }} />
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <button key={i} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="h-14 w-14 overflow-hidden rounded-lg border border-line" title="Remove">
            <img src={URL.createObjectURL(f)} alt="" className="h-full w-full object-contain" />
          </button>
        ))}
        {files.length < 12 && <button onClick={() => input.current?.click()} className="grid h-14 w-14 place-items-center rounded-lg border border-dashed border-line text-dust" aria-label="Add stickers"><FiPlus /></button>}
      </div>
      <p className="text-xs text-dust">Square, transparent PNG or WebP works best. Up to 12, 1 MB each.</p>
      <button disabled={busy || name.trim().length < 2 || !files.length} onClick={make} className="btn-flare w-full !py-2 text-sm disabled:opacity-50">{busy ? "Uploading…" : "Make pack"}</button>
    </div>
  );
}

function AvatarForm({ ownerKind, ownerId, onDone, onCancel }) {
  const { notify } = useAppSession();
  const [name, setName] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try {
      const url = await uploadCreatorFile("avatars", file);
      await createAvatarItem(ownerKind, ownerId, name.trim(), url);
      notify("Avatar added");
      onDone();
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-night-850 p-3">
      <div className="flex items-center justify-between"><p className="font-bold text-star">New avatar</p>
        <button onClick={onCancel} className="grid h-7 w-7 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button></div>
      <input className="field !py-2 text-sm" maxLength={40} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-sm text-mist" />
      <button disabled={busy || name.trim().length < 2 || !file} onClick={add} className="btn-flare w-full !py-2 text-sm disabled:opacity-50">{busy ? "Uploading…" : "Add avatar"}</button>
    </div>
  );
}

/**
 * Stickers & avatars (the app's AvatarGalleryScreen / SpaceCreatorScreen).
 * For you (ownerKind "user"): every avatar you can use, with "Use as my
 * profile picture". For a space you host: its own packs and avatars.
 */
export default function Creators({ ownerKind = "user", ownerId = null, spaceName = null }) {
  const { myId, notify, reload } = useAppSession();
  const [packs, setPacks] = useState(null);
  const [avatars, setAvatars] = useState(null);
  const [form, setForm] = useState(null);
  const load = useCallback(async () => {
    const [p, a] = await Promise.all([usableStickerPacks(), usableAvatarItems()]);
    const mineHere = (x) => (ownerKind === "user" ? true : x.owner_kind === ownerKind && (x.owner_id === ownerId || x.space_name === spaceName));
    setPacks(p.filter((x) => (ownerKind === "user" ? x.mine && x.owner_kind === "user" : mineHere(x))));
    setAvatars(a.filter(mineHere));
  }, [ownerKind, ownerId, spaceName]);
  useEffect(() => { load().catch(() => { setPacks([]); setAvatars([]); }); }, [load]);

  const act = (fn, done) => fn().then(() => { notify(done); load(); }).catch((e) => notify(e.message, "error"));

  if (!packs || !avatars) return <Spinner />;
  return (
    <div className="space-y-4">
      <section>
        <div className="mb-2 flex items-center justify-between">
          <p className="font-bold text-star">Avatars</p>
          {form !== "avatar" && <button onClick={() => setForm("avatar")} className="flex items-center gap-1 text-sm font-semibold text-accent"><FiPlus /> {ownerKind === "user" ? "Add an avatar" : "New avatar"}</button>}
        </div>
        {form === "avatar" && <AvatarForm ownerKind={ownerKind} ownerId={ownerId} onCancel={() => setForm(null)} onDone={() => { setForm(null); load(); }} />}
        {!avatars.length && <p className="text-sm text-dust">No avatars yet.</p>}
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {avatars.map((a) => (
            <div key={a.id} className="flex flex-col items-center rounded-2xl border border-line bg-night-800 p-2 text-center">
              <img src={a.url} alt="" className="h-16 w-16 rounded-full object-cover" />
              <span className="mt-1 line-clamp-1 text-xs font-semibold text-star">{a.name}</span>
              <span className="text-[10px] text-dust">{a.official ? "Starstreak" : a.space_name || a.by || ""}{a.mine && a.public_status ? ` · ${STATUS[a.public_status] || ""}` : ""}</span>
              <div className="mt-1 flex gap-1.5 text-dust">
                {ownerKind === "user" && (
                  <button title="Use as my profile picture" onClick={() => act(() => updateMyProfile(myId, { avatar_url: a.url }).then(reload), "Profile picture updated")} className="hover:text-flare"><FiUser /></button>
                )}
                {a.mine && !a.public_status && <button title="Let everyone use it (review)" onClick={() => act(() => requestPublic("avatar", a.id), "Sent for review")} className="hover:text-star"><FiGlobe /></button>}
                {a.mine && <button title="Delete" onClick={() => window.confirm("Delete this avatar?") && act(() => deleteCreatorItem("avatar", a.id), "Deleted")} className="hover:text-red-400"><FiTrash2 /></button>}
                {!a.mine && !a.official && <button title="Report" onClick={() => act(() => reportCreatorItem("avatar", a.id, "inappropriate"), "Thanks — our team will review it")} className="hover:text-red-400"><FiFlag /></button>}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <p className="font-bold text-star">Sticker packs</p>
          {form !== "pack" && <button onClick={() => setForm("pack")} className="flex items-center gap-1 text-sm font-semibold text-accent"><FiPlus /> New pack</button>}
        </div>
        {form === "pack" && <PackForm ownerKind={ownerKind} ownerId={ownerId} onCancel={() => setForm(null)} onDone={() => { setForm(null); load(); }} />}
        {!packs.length && <p className="text-sm text-dust">No sticker packs yet. Stickers can be used in Flash and community replies.</p>}
        {packs.map((p) => (
          <div key={p.id} className="mb-2 rounded-2xl border border-line bg-night-800 p-3">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-star">{p.name} <span className="text-xs font-normal text-dust">{(p.stickers || []).length} stickers{p.public_status ? ` · ${STATUS[p.public_status] || ""}` : ""}</span></p>
              <div className="flex gap-2 text-dust">
                {!p.public_status && <button title="Let everyone use it (review)" onClick={() => act(() => requestPublic("sticker_pack", p.id), "Sent for review")} className="hover:text-star"><FiGlobe /></button>}
                <button title="Delete pack" onClick={() => window.confirm(`Delete ${p.name}?`) && act(() => deleteCreatorItem("sticker_pack", p.id), "Deleted")} className="hover:text-red-400"><FiTrash2 /></button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">{(p.stickers || []).map((s) => <img key={s.id} src={s.url} alt="" className="h-12 w-12 object-contain" />)}</div>
          </div>
        ))}
      </section>
    </div>
  );
}
