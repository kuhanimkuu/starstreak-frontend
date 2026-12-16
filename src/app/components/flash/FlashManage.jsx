import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FiAward, FiMoreVertical, FiPlus, FiSettings, FiTrash2, FiUsers, FiX, FiZap } from "react-icons/fi";
import Avatar from "../Avatar";
import { Spinner } from "../Feed";
import { Menu } from "../PostCard";
import { RoleBadge } from "../Announcement";
import { CommunityIcon } from "../CommunityIcon";
import { IconPicker, Toggle } from "../FormBits";
import { QuickReactionsEditor } from "../community/ManageTab";
import BadgeArt from "../../../components/BadgeArt";
import { COLORS, ICONS, TEMPLATES, TIERS } from "../../../components/badgeLook";
import {
  FLASH_DURATIONS, FLASH_TYPES, awardHostBadge, createSubFlash, deleteFlash, deleteHostBadge, flashTeamChange, hostBadges,
  saveHostBadge, subFlashes, updateFlash, updateFlashFields, uploadFlashCover,
} from "../../lib/flashes";
import { fetchUsersByIds } from "../../lib/api";
import { roleIn } from "../../lib/roles";
import Creators from "../Creators";
import { useAppSession } from "../../AppSession";
import { FiArrowDown, FiArrowUp, FiShield, FiSlash, FiUserMinus } from "react-icons/fi";

function Card({ title, icon: Icon, children }) {
  return (
    <section className="rounded-2xl border border-line bg-night-850 p-4">
      <h3 className="mb-3 flex items-center gap-2 font-extrabold text-star">{Icon && <Icon className="text-flare" />} {title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** Everyone in the Flash, and what the hosts can do to them (the app's settings screen). */
export function FlashMembers({ flash: f, onChanged }) {
  const { myId, notify } = useAppSession();
  const [people, setPeople] = useState(null);
  const [menu, setMenu] = useState(null);
  const [busy, setBusy] = useState(false);
  const myRole = roleIn(f, myId, true);
  const isHost = myRole === "host" || myRole === "cohost";
  const isStaff = isHost || myRole === "moderator";
  const ids = [...new Set([f.creator_id, ...(f.admins || []), ...(f.moderators || []), ...(f.members || [])].filter(Boolean))].slice(0, 300);
  const banned = f.banned_users || [];
  useEffect(() => { fetchUsersByIds([...ids, ...banned]).then(setPeople).catch(() => setPeople({})); }, [f]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(userId, action, done) {
    setBusy(true);
    try {
      await flashTeamChange(f.id, userId, action);
      notify(done);
      await onChanged();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (!people) return <Spinner />;
  const order = { host: 0, cohost: 1, moderator: 2 };
  const list = [...ids].sort((a, b) => (order[roleIn(f, a, true)] ?? 3) - (order[roleIn(f, b, true)] ?? 3));
  return (
    <div className="pb-6">
      <h3 className="px-4 pb-1 pt-4 text-sm font-bold uppercase tracking-wide text-dust">People ({f.member_count || list.length})</h3>
      {list.map((id) => {
        const u = people[id];
        const role = roleIn(f, id, true);
        const name = u?.display_name || "Starstreak user";
        const items = [];
        if (isStaff && id !== myId && role !== "host") {
          if (isHost && !role) items.push({ icon: FiArrowUp, label: "Make Moderator", onClick: () => run(id, "make_moderator", `${name} is now a moderator`) });
          if (isHost && role !== "cohost") items.push({ icon: FiShield, label: "Make Co-host", onClick: () => run(id, "make_admin", `${name} is now a co-host`) });
          if (isHost && role === "moderator") items.push({ icon: FiArrowDown, label: "Remove Moderator", onClick: () => run(id, "remove_moderator", `${name} is no longer a moderator`) });
          if (myRole === "host" && role === "cohost") items.push({ icon: FiArrowDown, label: "Remove Co-host", onClick: () => run(id, "remove_admin", `${name} is no longer a co-host`) });
          if (role !== "cohost" || myRole === "host") {
            items.push({ icon: FiUserMinus, label: "Remove", danger: true, onClick: () => window.confirm(`Remove ${name} from this Flash?`) && run(id, "remove", `${name} was removed`) });
            items.push({ icon: FiSlash, label: "Ban", danger: true, onClick: () => window.confirm(`Ban ${name}? They can't rejoin.`) && run(id, "ban", `${name} was banned`) });
          }
        }
        return (
          <div key={id} className="relative flex items-center gap-3 px-4 py-2">
            <Link to={u?.username ? `/profile/${u.username}` : "#"} className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar size="sm" src={u?.avatar_url} name={name} />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 truncate font-semibold text-star">{name} <RoleBadge role={role} /></span>
                {u?.username && <span className="block truncate text-xs text-dust">@{u.username}</span>}
              </span>
            </Link>
            {items.length > 0 && (
              <>
                <button disabled={busy} onClick={() => setMenu(menu === id ? null : id)} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Actions"><FiMoreVertical /></button>
                {menu === id && <Menu items={items} onClose={() => setMenu(null)} />}
              </>
            )}
          </div>
        );
      })}
      {isStaff && banned.length > 0 && (
        <>
          <h3 className="px-4 pb-1 pt-5 text-sm font-bold uppercase tracking-wide text-dust">Banned ({banned.length})</h3>
          {banned.map((id) => (
            <div key={id} className="flex items-center gap-3 px-4 py-2">
              <Avatar size="sm" src={people[id]?.avatar_url} name={people[id]?.display_name} />
              <span className="min-w-0 flex-1 truncate text-star">{people[id]?.display_name || "Starstreak user"}</span>
              <button disabled={busy} onClick={() => run(id, "unban", "Unbanned")} className="rounded-full border border-line px-3 py-1 text-xs text-mist">Unban</button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/** Up to 10 badges a host designs and gives out in their Flash (the app's HostBadgesScreen). */
export function HostBadges({ flash: f }) {
  const { notify } = useAppSession();
  const [list, setList] = useState(null);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => hostBadges("flash", f.id).then(setList).catch(() => setList([])), [f.id]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    if (!edit.name.trim()) return notify("Give it a name", "error");
    setBusy(true);
    try {
      await saveHostBadge("flash", f.id, edit);
      setEdit(null);
      await load();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function give(b, target) {
    try {
      const n = await awardHostBadge(b.id, target);
      notify(`Given to ${n || 0} ${n === 1 ? "person" : "people"}`);
      load();
    } catch (e) {
      notify(e.message, "error");
    }
  }

  return (
    <Card title="Your badges for this Flash" icon={FiAward}>
      {!list && <Spinner />}
      {list?.map((b) => (
        <div key={b.id} className="flex items-center gap-3 rounded-xl border border-line bg-night-800 p-3">
          <BadgeArt template={b.template} icon={b.icon} color={b.color} tier={b.tier} size={44} official={false} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold text-star">{b.name}</p>
            <p className="text-xs text-dust">{b.holders || 0} {b.holders === 1 ? "holder" : "holders"}</p>
          </div>
          <select defaultValue="" onChange={(e) => { if (e.target.value) give(b, e.target.value); e.target.value = ""; }}
                  className="rounded-lg border border-night-600 bg-night-850 px-2 py-1 text-xs text-star" aria-label="Give badge">
            <option value="" disabled>Give to…</option>
            <option value="members">Everyone here</option>
            <option value="active">Everyone who posted</option>
            <option value="prediction">Who called the prediction</option>
          </select>
          <button onClick={() => setEdit({ ...b })} className="text-xs font-semibold text-accent">Edit</button>
          <button onClick={() => window.confirm(`Delete ${b.name}?`) && deleteHostBadge(b.id).then(load).catch((e) => notify(e.message, "error"))} className="text-dust hover:text-red-400" aria-label="Delete"><FiTrash2 /></button>
        </div>
      ))}
      {list && list.length < 10 && !edit && (
        <button onClick={() => setEdit({ name: "", description: "", template: "medal", icon: "star", color: "flare", tier: "common" })} className="btn-ghost !py-2 text-sm"><FiPlus /> Make a badge</button>
      )}
      {edit && (
        <div className="space-y-2 rounded-xl border border-line bg-night-800 p-3">
          <div className="flex items-center gap-3">
            <BadgeArt template={edit.template} icon={edit.icon} color={edit.color} tier={edit.tier} size={64} official={false} />
            <div className="flex-1 space-y-2">
              <input className="field !py-2 text-sm" maxLength={40} placeholder="Badge name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              <input className="field !py-2 text-sm" maxLength={140} placeholder="What it's for" value={edit.description || ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <select className="field !py-2" value={edit.template} onChange={(e) => setEdit({ ...edit, template: e.target.value })} aria-label="Template">
              {TEMPLATES.filter((t) => t.value !== "flarely").map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <select className="field !py-2" value={edit.tier} onChange={(e) => setEdit({ ...edit, tier: e.target.value })} aria-label="Tier">
              {TIERS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <select className="field !py-2" value={edit.icon} onChange={(e) => setEdit({ ...edit, icon: e.target.value })} aria-label="Icon">
              {Object.keys(ICONS).map((k) => <option key={k} value={k}>{k.replace(/_/g, " ")}</option>)}
            </select>
            <select className="field !py-2" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} aria-label="Colour">
              {Object.keys(COLORS).filter((c) => c !== "flare").map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <button disabled={busy} onClick={save} className="btn-flare !py-2 text-sm">Save badge</button>
            <button onClick={() => setEdit(null)} className="text-sm text-dust">Cancel</button>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Smaller Flashes inside a big one. */
export function SubFlashes({ flash: f, canCreate }) {
  const { notify } = useAppSession();
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { subFlashes(f.id).then(setList).catch(() => setList([])); }, [f.id]);
  async function create(e) {
    e.preventDefault();
    if (form.name.trim().length < 3) return notify("Name must be at least 3 characters", "error");
    setBusy(true);
    try {
      const data = await createSubFlash(f, form);
      const id = data?.community?.id || data?.subcommunity?.id || data?.id;
      notify("Sub-Flash created");
      if (id) navigate(`/flashes/${id}`);
      else setForm(null);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }
  if (!list) return <Spinner />;
  return (
    <div className="space-y-2 p-3 sm:p-4">
      {canCreate && !form && f.allow_subcommunities !== false && <button onClick={() => setForm({ name: "", description: "" })} className="btn-ghost w-full !py-2.5 text-sm"><FiPlus /> Start a sub-Flash</button>}
      {form && (
        <form onSubmit={create} className="space-y-2 rounded-2xl border border-line bg-night-850 p-4">
          <div className="flex items-center justify-between"><p className="font-bold text-star">New sub-Flash</p>
            <button type="button" onClick={() => setForm(null)} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button></div>
          <input className="field" maxLength={100} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <textarea className="field min-h-[70px]" maxLength={500} placeholder="What's it for?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <button type="submit" disabled={busy} className="btn-flare w-full !py-2.5">Create</button>
        </form>
      )}
      {list.length === 0 && <p className="px-6 py-10 text-center text-mist">No sub-Flashes yet.</p>}
      {list.map((s) => (
        <Link key={s.id} to={`/flashes/${s.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-night-800 p-3 hover:bg-night-700">
          <CommunityIcon src={s.image_url} name={s.name} />
          <span className="min-w-0"><span className="block truncate font-bold text-star">{s.name}</span><span className="text-xs text-dust"><FiUsers className="inline" /> {s.member_count || 0}</span></span>
          <FiZap className="ml-auto text-flare" />
        </Link>
      ))}
    </div>
  );
}

/** Flash settings for hosts (the app's FlashCommunitySettingsScreen). */
export default function FlashSettings({ flash: f, onChanged }) {
  const { myId, notify } = useAppSession();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: f.name, description: f.description || "", trigger: f.flash_trigger || "event", visibility: f.visibility || "public" });
  const [seconds, setSeconds] = useState(null);
  const [cover, setCover] = useState(null);
  const [busy, setBusy] = useState(false);
  const isOwner = f.creator_id === myId;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      let durationSeconds;
      if (seconds && f.expires_at) {
        // Counted from what has already run, as the app does.
        const original = f.flash_duration_seconds || seconds;
        const remaining = (new Date(f.expires_at).getTime() - Date.now()) / 1000;
        durationSeconds = Math.max(60, Math.round(remaining + (seconds - original)));
      }
      await updateFlash(f.id, { name: form.name.trim(), description: form.description.trim(), trigger: form.trigger, visibility: form.visibility, ...(durationSeconds ? { durationSeconds } : {}) });
      if (cover) await uploadFlashCover(cover, f.id);
      notify("Settings saved successfully!");
      await onChanged();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }

  const toggle = (field, label) => (v) => updateFlashFields(f.id, { [field]: v }).then(onChanged).then(() => notify(label)).catch((e) => notify(e.message, "error"));

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <Card title="Flash settings" icon={FiSettings}>
        <form onSubmit={save} className="space-y-3">
          <IconPicker file={cover} onChange={setCover} current={f.cover_image_url || f.image_url} label="Cover image" />
          <input className="field" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="Name" />
          <textarea className="field min-h-[80px]" maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} aria-label="Description" />
          <div className="flex flex-wrap gap-2">
            {FLASH_TYPES.map((t) => (
              <button key={t.id} type="button" onClick={() => setForm({ ...form, trigger: t.id })} aria-pressed={form.trigger === t.id}
                      className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${form.trigger === t.id ? "text-night-950" : "border-line text-mist"}`}
                      style={form.trigger === t.id ? { backgroundImage: `linear-gradient(135deg, ${t.from}, ${t.to})`, borderColor: "transparent" } : undefined}>
                {t.label}
              </button>
            ))}
          </div>
          <select className="field" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })} aria-label="Who can join">
            <option value="public">Public</option>
            <option value="limited">Limited</option>
            <option value="inviteOnly">Invite only</option>
          </select>
          <select className="field" value={seconds || ""} onChange={(e) => setSeconds(Number(e.target.value) || null)} aria-label="Length">
            <option value="">Keep the current length</option>
            {FLASH_DURATIONS.map((d) => <option key={d.seconds} value={d.seconds}>{d.label}</option>)}
          </select>
          <button type="submit" disabled={busy} className="btn-flare !py-2 text-sm">Save</button>
        </form>
      </Card>
      <Card title="Joining">
        <Toggle label="Require Approval to Join" hint="New members must be approved by an admin" checked={f.requires_approval} onChange={toggle("requires_approval", "Saved")} />
        {!f.parent_community_id && <Toggle label="Allow Sub-Flashes" hint="Smaller Flashes inside this one" checked={f.allow_subcommunities !== false} onChange={toggle("allow_subcommunities", "Saved")} />}
        <Toggle label="Allow Anonymous Posts" hint="People can post without their name" checked={f.allow_anonymous !== false} onChange={toggle("allow_anonymous", "Saved")} />
        <QuickReactionsEditor spaceKind="flash" space={f} />
      </Card>
      <HostBadges flash={f} />
      <Card title="Stickers & avatars"><Creators ownerKind="flash" ownerId={f.id} spaceName={f.name} /></Card>
      {isOwner && (
        <Card title="Danger zone" icon={FiTrash2}>
          <button disabled={busy}
                  onClick={() => window.confirm(`Delete ${f.name}? Its posts go too. This can't be undone.`) &&
                    deleteFlash(f.id).then(() => { notify("Flash deleted"); navigate("/flashes", { replace: true }); }).catch((e) => notify(e.message, "error"))}
                  className="rounded-full border border-red-500/50 px-4 py-2 text-sm font-semibold text-red-400 hover:bg-red-500/10">Delete Flash</button>
        </Card>
      )}
    </div>
  );
}
