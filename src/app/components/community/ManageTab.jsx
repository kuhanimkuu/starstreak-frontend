import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiCopy, FiFlag, FiLink, FiSettings, FiTrash2, FiTrendingUp, FiCheck, FiX } from "react-icons/fi";
import { Spinner } from "../Feed";
import EmojiPicker from "../EmojiPicker";
import LocationPicker from "../LocationPicker";
import { Choice, IconPicker, TagInput, Toggle } from "../FormBits";
import { COMMUNITY_CATEGORIES } from "../../lib/api";
import {
  COMMUNITY_TYPES, POSTING_PERMISSIONS, SUBCOMMUNITY_PERMISSIONS, createInviteLink, deleteCommunity, fetchCommunityAnalytics,
  fetchPendingReports, handleReport, updateCommunity, updateCommunityFields, uploadCommunityImage,
} from "../../lib/communities";
import { isLocationBased, locationComplete, setSpaceLocation } from "../../lib/location";
import { QUICK_REACTIONS, saveQuickReactions } from "../../lib/reactions";
import { roleIn } from "../../lib/roles";
import { compact, timeAgo } from "../../lib/format";
import Creators from "../Creators";
import { useAppSession } from "../../AppSession";

function Card({ title, icon: Icon, children }) {
  return (
    <section className="rounded-2xl border border-line bg-night-850 p-4">
      <h3 className="mb-3 flex items-center gap-2 font-extrabold text-star">{Icon && <Icon className="text-flare" />} {title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** Invite links: a link anyone can use to join (needed for private communities). */
function InviteLinks({ community }) {
  const { notify } = useAppSession();
  const [link, setLink] = useState(null);
  const [hours, setHours] = useState(168);
  const [uses, setUses] = useState(100);
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    try {
      setLink(await createInviteLink(community.id, hours, uses));
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Invite link" icon={FiLink}>
      <div className="flex flex-wrap gap-3 text-sm">
        <label className="flex items-center gap-2 text-mist">Expires after
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="rounded-lg border border-night-600 bg-night-850 px-2 py-1 text-star">
            {[[24, "1 day"], [72, "3 days"], [168, "7 days"], [720, "30 days"]].map(([h, l]) => <option key={h} value={h}>{l}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-mist">Max uses
          <select value={uses} onChange={(e) => setUses(Number(e.target.value))} className="rounded-lg border border-night-600 bg-night-850 px-2 py-1 text-star">
            {[10, 25, 100, 500].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <button onClick={make} disabled={busy} className="btn-ghost !py-2 text-sm">{busy ? "Making…" : "Create invite link"}</button>
      {link && (
        <div className="flex items-center gap-2 rounded-xl border border-line bg-night-800 p-2">
          <span className="min-w-0 flex-1 truncate text-sm text-star">{link}</span>
          <button onClick={() => navigator.clipboard.writeText(link).then(() => notify("Link copied"))} className="btn-flare !px-3 !py-1.5 text-xs"><FiCopy /> Copy</button>
        </div>
      )}
    </Card>
  );
}

/** Pending reports in this community: resolve or dismiss (the app's Moderation Dashboard). */
function Reports({ community }) {
  const { myId, notify } = useAppSession();
  const [list, setList] = useState(null);
  const load = useCallback(() => fetchPendingReports(community.id).then(setList).catch(() => setList([])), [community.id]);
  useEffect(() => { load(); }, [load]);
  async function decide(r, resolution) {
    try {
      await handleReport(r.id, resolution, myId);
      notify(`Report ${resolution}`);
      setList((l) => l.filter((x) => x.id !== r.id));
    } catch (e) {
      notify(e.message, "error");
    }
  }
  return (
    <Card title="Reports" icon={FiFlag}>
      {!list && <Spinner />}
      {list?.length === 0 && <p className="text-sm text-dust">No pending reports. 🎉</p>}
      {list?.map((r) => (
        <div key={r.id} className="rounded-xl border border-line bg-night-800 p-3 text-sm">
          <p className="font-semibold text-star">{(r.content_type || "content").toUpperCase()} · {r.reason?.replace(/_/g, " ")}</p>
          {r.detailed_description && <p className="mt-1 text-mist">{r.detailed_description}</p>}
          <p className="mt-1 text-xs text-dust">{timeAgo(r.created_at)}</p>
          <div className="mt-2 flex gap-2">
            <button onClick={() => decide(r, "resolved")} className="flex items-center gap-1 rounded-full border border-emerald-500/40 px-3 py-1 text-xs font-semibold text-emerald-400"><FiCheck /> Resolve</button>
            <button onClick={() => decide(r, "dismissed")} className="flex items-center gap-1 rounded-full border border-line px-3 py-1 text-xs font-semibold text-mist"><FiX /> Dismiss</button>
          </div>
        </div>
      ))}
    </Card>
  );
}

function Analytics({ community }) {
  const [a, setA] = useState(undefined);
  useEffect(() => { fetchCommunityAnalytics(community.id).then(setA).catch(() => setA(null)); }, [community.id]);
  const stats = [
    ["Members", a?.total_members ?? community.member_count],
    ["New this week", a?.new_members_this_week],
    ["Daily active", a?.daily_active_users],
    ["Weekly active", a?.weekly_active_users],
    ["Posts", a?.total_posts],
    ["Comments", a?.total_comments],
    ["Reactions", a?.total_reactions],
    ["Engagement", a?.engagement_rate != null ? `${Math.round(a.engagement_rate * (a.engagement_rate <= 1 ? 100 : 1))}%` : null],
  ];
  return (
    <Card title="Community Analytics" icon={FiTrendingUp}>
      {a === undefined ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {stats.map(([label, v]) => (
              <div key={label} className="rounded-xl border border-line bg-night-800 p-3">
                <p className="text-xl font-extrabold text-star">{v == null ? "—" : typeof v === "number" ? compact(v) : v}</p>
                <p className="text-xs text-dust">{label}</p>
              </div>
            ))}
          </div>
          {a?.last_updated && <p className="text-xs text-dust">Updated {timeAgo(a.last_updated)}</p>}
        </>
      )}
    </Card>
  );
}

/** The space's six quick reactions (shown when someone holds the like button). */
export function QuickReactionsEditor({ spaceKind, space }) {
  const { notify } = useAppSession();
  const [list, setList] = useState(() => (space.quick_reactions?.length === 6 ? space.quick_reactions : QUICK_REACTIONS));
  const [slot, setSlot] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save(next) {
    setBusy(true);
    try {
      await saveQuickReactions(spaceKind, space.id, next);
      setList(next || QUICK_REACTIONS);
      notify("Quick reactions saved");
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <p className="font-semibold text-star">Quick reactions</p>
      <p className="mb-2 text-sm text-dust">The six emoji people see first when they react.</p>
      <div className="flex flex-wrap gap-2">
        {list.map((e, i) => (
          <button key={`${e}${i}`} type="button" onClick={() => setSlot(i)} className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-night-800 text-2xl hover:border-flare">{e}</button>
        ))}
      </div>
      <div className="mt-2 flex gap-3">
        <button type="button" disabled={busy} onClick={() => save(list)} className="text-sm font-semibold text-accent">Save</button>
        <button type="button" disabled={busy} onClick={() => save(null)} className="text-sm text-dust hover:text-star">Use the defaults</button>
      </div>
      {slot !== null && (
        <EmojiPicker title="Pick a quick reaction" onClose={() => setSlot(null)}
                     onPick={(e) => { setList(list.map((x, j) => (j === slot ? e : x))); setSlot(null); }} />
      )}
    </div>
  );
}

/** Community settings for admins (the app's CommunitySettingsTab). */
function Settings({ community: c, onChanged, isOwner }) {
  const { notify } = useAppSession();
  const navigate = useNavigate();
  const [f, setF] = useState({ name: c.name, description: c.description || "", category: c.category || "", tags: c.tags || [] });
  const [icon, setIcon] = useState(null);
  const [cover, setCover] = useState(null);
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState(c.type || "public");
  const [location, setLocation] = useState(null);
  const [maxMembers, setMaxMembers] = useState(c.max_member_limit || "");

  async function save(label, fn) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      notify(label);
      await onChanged();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  const setting = (key, field) => (v) => save("Community updated", () => updateCommunity(c.id, { settings: { [key]: v } }).then(() => field));
  const direct = (fields, label = "Community updated") => save(label, () => updateCommunityFields(c.id, fields));

  async function saveDetails(e) {
    e.preventDefault();
    if (f.name.trim().length < 3) return notify("Name must be at least 3 characters", "error");
    await save("Community updated", async () => {
      const body = { name: f.name.trim(), description: f.description.trim(), category: f.category, tags: f.tags };
      if (icon) body.iconUrl = await uploadCommunityImage(icon, c.id, "icon");
      if (cover) body.coverUrl = await uploadCommunityImage(cover, c.id, "cover");
      await updateCommunity(c.id, body);
      setIcon(null);
      setCover(null);
    });
  }

  async function saveType() {
    if (isLocationBased(type) && !locationComplete(type, location)) {
      return notify(type === "local" ? "Set where this Local community is." : "Set which area this Regional community covers.", "error");
    }
    await save(`Community type changed to ${COMMUNITY_TYPES.find((t) => t.id === type)?.label}`, async () => {
      await updateCommunityFields(c.id, { type, ...(type === "private" ? { visibility: "inviteOnly" } : c.visibility === "inviteOnly" ? { visibility: "public" } : {}) });
      if (isLocationBased(type)) await setSpaceLocation("community", c.id, type, location);
    });
  }

  return (
    <>
      <Card title="Details" icon={FiSettings}>
        <form onSubmit={saveDetails} className="space-y-3">
          <IconPicker file={icon} onChange={setIcon} current={c.image_url} label="Community picture" />
          <IconPicker file={cover} onChange={setCover} current={c.cover_image_url} label="Cover image" />
          <input className="field" maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Name" />
          <textarea className="field min-h-[90px]" maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Description" />
          <select className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="Category">
            <option value="">No category</option>
            {COMMUNITY_CATEGORIES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <TagInput tags={f.tags} onChange={(tags) => setF({ ...f, tags })} />
          <button type="submit" disabled={busy} className="btn-flare !py-2 text-sm">Save details</button>
        </form>
      </Card>

      <Card title="Joining and posting">
        <Toggle label="Require Approval to Join" hint="New members must be approved by admins" checked={c.requires_approval} disabled={busy} onChange={setting("requiresApproval")} />
        <Toggle label="Thread mode" hint="Show discussions as a thread instead of cards" checked={c.discussion_layout === "thread"} disabled={busy}
                onChange={(v) => direct({ discussion_layout: v ? "thread" : "cards" })} />
        <Toggle label="Allow Anonymous Posts" hint="Members can post anonymously" checked={c.allow_anonymous !== false} disabled={busy} onChange={setting("allowAnonymous")} />
        <Toggle label="Allow Comments" hint="Members can comment on discussions" checked={c.allow_comments !== false} disabled={busy} onChange={setting("allowComments")} />
        <Toggle label="Allow Poll Voting" hint="Members can vote on polls" checked={c.allow_poll_voting !== false} disabled={busy} onChange={setting("allowPollVoting")} />
        <Toggle label="Allow Reactions" hint="Members can like/dislike posts" checked={c.allow_reactions !== false} disabled={busy} onChange={setting("allowReactions")} />
        <Toggle label="Allow Sharing" hint="Members can share posts" checked={c.allow_sharing !== false} disabled={busy} onChange={setting("allowSharing")} />
        <div>
          <p className="mb-2 font-semibold text-star">Posting Permission</p>
          <Choice name="Posting permission" options={POSTING_PERMISSIONS} value={c.posting_permission || "everyone"}
                  onChange={(v) => direct({ posting_permission: v }, "Posting permission updated")} />
        </div>
        <QuickReactionsEditor spaceKind="community" space={c} />
      </Card>

      <Card title="Subcommunities">
        <Toggle label="Allow Subcommunities" hint="Enable subcommunity creation" checked={c.allow_subcommunities !== false} disabled={busy} onChange={setting("allowSubcommunities")} />
        {c.allow_subcommunities !== false && (
          <Choice name="Subcommunity creation" options={SUBCOMMUNITY_PERMISSIONS} value={c.subcommunity_creation_permission || "anyone"}
                  onChange={(v) => direct({ subcommunity_creation_permission: v }, "Subcommunity permission updated")} />
        )}
      </Card>

      <Card title="Community Type">
        <Choice name="Community type" options={COMMUNITY_TYPES} value={type} onChange={(t) => { setType(t); setLocation(null); }} />
        {isLocationBased(type) && <LocationPicker key={type} type={type} value={location} onChange={setLocation} />}
        {(type !== c.type || isLocationBased(type)) && (
          <button onClick={saveType} disabled={busy} className="btn-ghost !py-2 text-sm">{type !== c.type ? "Change type" : "Save location"}</button>
        )}
        {type !== "private" && (
          <div className="space-y-2">
            <Toggle label="Limited Membership" hint="Cap the number of members" checked={c.visibility === "limited"} disabled={busy}
                    onChange={(v) => direct(v ? { visibility: "limited", max_member_limit: Number(maxMembers) || 100 } : { visibility: "public", max_member_limit: null })} />
            {c.visibility === "limited" && (
              <div className="flex gap-2">
                <input className="field" type="number" min={2} max={100000} value={maxMembers} onChange={(e) => setMaxMembers(e.target.value)} aria-label="Max members" />
                <button onClick={() => direct({ max_member_limit: Number(maxMembers) })} disabled={busy || !(Number(maxMembers) >= 2)} className="btn-ghost !py-2 text-sm">Save</button>
              </div>
            )}
          </div>
        )}
      </Card>

      {isOwner && (
        <Card title="Danger zone" icon={FiTrash2}>
          <p className="text-sm text-mist">Deleting removes the community, its posts, polls and notices. This action cannot be undone.</p>
          <button disabled={busy}
                  onClick={() => window.confirm(`Delete ${c.name} permanently? This action cannot be undone.`) &&
                    save("Community deleted successfully", () => deleteCommunity(c.id)).then(() => navigate("/communities", { replace: true }))}
                  className="rounded-full border border-red-500/50 px-4 py-2 text-sm font-semibold text-red-400 hover:bg-red-500/10">
            Delete Community
          </button>
        </Card>
      )}
    </>
  );
}

/** Running a community: settings (admins), invite links, reports and analytics. */
export default function ManageTab({ community, onChanged }) {
  const { myId } = useAppSession();
  const role = roleIn(community, myId);
  const isAdmin = role === "owner" || role === "admin";
  return (
    <div className="space-y-4 p-3 sm:p-4">
      <InviteLinks community={community} />
      <Reports community={community} />
      {isAdmin && <Analytics community={community} />}
      {isAdmin && <Settings community={community} onChanged={onChanged} isOwner={role === "owner"} />}
      {isAdmin && <Card title="Stickers & avatars"><Creators ownerKind="community" ownerId={community.id} spaceName={community.name} /></Card>}
    </div>
  );
}
