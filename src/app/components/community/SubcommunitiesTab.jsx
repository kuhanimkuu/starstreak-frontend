import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiPlus, FiTrash2, FiX } from "react-icons/fi";
import { Spinner } from "../Feed";
import { CommunityIcon } from "../CommunityIcon";
import {
  approveSubcommunity, createSubcommunity, deleteSubcommunity, fetchPendingSubcommunities, fetchSubcommunities, rejectSubcommunity,
} from "../../lib/communities";
import { compact } from "../../lib/format";
import { roleIn } from "../../lib/roles";
import { useAppSession } from "../../AppSession";

/**
 * Subcommunities (the app's SubcommunitiesTab): smaller communities inside
 * this one. Who may start one follows the community's setting (anyone,
 * anyone with approval, or admins only); the admins approve or reject.
 */
export default function SubcommunitiesTab({ community: c, member }) {
  const { myId, notify } = useAppSession();
  const [subs, setSubs] = useState(null);
  const [pending, setPending] = useState([]);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const role = roleIn(c, myId);
  const isAdmin = role === "owner" || role === "admin";
  const perm = c.subcommunity_creation_permission || "anyone";
  const canCreate = c.allow_subcommunities !== false && member && (perm !== "adminsOnly" || isAdmin);

  const load = useCallback(async () => {
    setSubs(await fetchSubcommunities(c.id));
    if (isAdmin) setPending(await fetchPendingSubcommunities(c.id));
  }, [c.id, isAdmin]);
  useEffect(() => { load().catch(() => setSubs([])); }, [load]);

  async function run(fn, done) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      notify(done);
      await load();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function create(e) {
    e.preventDefault();
    if (form.name.trim().length < 3) return notify("Name must be at least 3 characters", "error");
    await run(() => createSubcommunity(c, form), perm === "restricted" && !isAdmin ? "Sent to the admins for approval" : "Subcommunity created");
    setForm(null);
  }

  if (c.allow_subcommunities === false && !subs?.length) {
    return <p className="px-8 py-16 text-center text-mist">This community doesn't have subcommunities.</p>;
  }

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {canCreate && !form && <button onClick={() => setForm({ name: "", description: "" })} className="btn-ghost w-full !py-2.5 text-sm"><FiPlus /> Create a subcommunity</button>}
      {form && (
        <form onSubmit={create} className="space-y-2 rounded-2xl border border-line bg-night-850 p-4">
          <div className="flex items-center justify-between">
            <p className="font-bold text-star">New subcommunity</p>
            <button type="button" onClick={() => setForm(null)} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
          </div>
          <input className="field" maxLength={100} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <textarea className="field min-h-[80px]" maxLength={2000} placeholder="What is it for?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          {perm === "restricted" && !isAdmin && <p className="text-xs text-dust">The admins approve new subcommunities first.</p>}
          <button type="submit" disabled={busy} className="btn-flare w-full !py-2.5 disabled:opacity-50">Create</button>
        </form>
      )}

      {isAdmin && pending.length > 0 && (
        <div className="rounded-2xl border border-amber-400/40 bg-night-800 p-3">
          <p className="mb-2 text-sm font-bold text-star">Waiting for approval ({pending.length})</p>
          {pending.map((s) => (
            <div key={s.id} className="flex items-center gap-3 py-2">
              <CommunityIcon src={s.image_url} name={s.name} className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-star">{s.name}</p>
                {s.description && <p className="truncate text-xs text-dust">{s.description}</p>}
              </div>
              <button disabled={busy} onClick={() => run(() => approveSubcommunity(c.id, s.id), "Subcommunity approved")}
                      className="flex items-center gap-1 rounded-full border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-400"><FiCheck /> Approve</button>
              <button disabled={busy} onClick={() => window.confirm(`Reject ${s.name}?`) && run(() => rejectSubcommunity(c.id, s.id), "Subcommunity rejected")}
                      className="flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-mist"><FiX /> Reject</button>
            </div>
          ))}
        </div>
      )}

      {!subs && <Spinner />}
      {subs?.length === 0 && <p className="px-6 py-10 text-center text-mist">No subcommunities yet.</p>}
      {subs?.map((s) => (
        <div key={s.id} className="flex items-center gap-3 rounded-2xl border border-line bg-night-800 p-3">
          <Link to={`/communities/${s.id}`} className="flex min-w-0 flex-1 items-center gap-3">
            <CommunityIcon src={s.image_url} name={s.name} />
            <div className="min-w-0">
              <p className="truncate font-bold text-star">{s.name}</p>
              <p className="text-xs text-dust">{compact(s.member_count)} members</p>
            </div>
          </Link>
          {(isAdmin || s.creator_id === myId) && (
            <button disabled={busy} onClick={() => window.confirm(`Delete ${s.name}? This can't be undone.`) && run(() => deleteSubcommunity(c.id, s.id), "Subcommunity deleted")}
                    className="grid h-9 w-9 place-items-center rounded-full text-dust hover:bg-red-500/10 hover:text-red-400" aria-label="Delete"><FiTrash2 /></button>
          )}
        </div>
      ))}
    </div>
  );
}
