import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  FiUsers, FiLock, FiCalendar, FiTag, FiShield, FiMoreHorizontal, FiShare2, FiFlag, FiLogOut, FiZap, FiMapPin, FiX, FiCheckCircle,
} from "react-icons/fi";
import AppShell from "../AppShell";
import Composer from "../components/Composer";
import Feed, { Spinner } from "../components/Feed";
import ThreadView from "../components/ThreadView";
import ShareSheet from "../components/ShareSheet";
import ReportDialog from "../components/ReportDialog";
import { Menu } from "../components/PostCard";
import { RoleBadge } from "../components/Announcement";
import { CommunityIcon } from "../components/CommunityIcon";
import MembersTab from "../components/community/MembersTab";
import NoticesTab from "../components/community/NoticesTab";
import PollsTab from "../components/community/PollsTab";
import SubcommunitiesTab from "../components/community/SubcommunitiesTab";
import ManageTab from "../components/community/ManageTab";
import { BackHeader, UUID } from "./PostPage";
import { communityStatus, fetchCommunity, fetchUsersByIds, joinCommunity, leaveCommunity, requestToJoinCommunity } from "../lib/api";
import { communityFlashes, createInviteLink, QUICK_FLASH_DURATIONS, startQuickFlash } from "../lib/communities";
import { ensureCanJoin } from "../lib/location";
import { communityAdapter } from "../lib/adapters";
import { roleIn } from "../lib/roles";
import { safeUrl } from "../lib/media";
import { compact } from "../lib/format";
import { useAppSession } from "../AppSession";

const TYPE_LABEL = { local: "Local", regional: "Regional", private: "Private", public: "Public" };

/** "Start a Quick Flash": a live Flash for this community (the app's community_flashes.dart). */
function QuickFlashDialog({ community, onClose }) {
  const { notify } = useAppSession();
  const navigate = useNavigate();
  const [name, setName] = useState(`${community.name} live`.slice(0, 100));
  const [details, setDetails] = useState("");
  const [minutes, setMinutes] = useState(180);
  const [busy, setBusy] = useState(false);
  async function start() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const id = await startQuickFlash(community.id, { name, description: details, minutes });
      notify("Your Flash is live ⚡");
      navigate(`/flashes/${id}`);
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/60 sm:items-center" onMouseDown={onClose} role="dialog" aria-modal aria-label="Start a Quick Flash">
      <div onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-md space-y-3 rounded-t-3xl border border-line bg-night-850 p-5 sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-lg font-extrabold text-star"><FiZap className="text-flare" /> Start a Quick Flash</p>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
        </div>
        <input className="field" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="What's happening?" aria-label="What's happening?" />
        <textarea className="field min-h-[70px]" maxLength={300} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Details (optional)" />
        <div>
          <p className="mb-2 text-sm font-semibold text-star">How long</p>
          <div className="flex flex-wrap gap-2">
            {QUICK_FLASH_DURATIONS.map((d) => (
              <button key={d.minutes} onClick={() => setMinutes(d.minutes)} aria-pressed={minutes === d.minutes}
                      className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${minutes === d.minutes ? "border-flare bg-flare/15 text-flare" : "border-line text-mist"}`}>
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <button onClick={start} disabled={busy || !name.trim()} className="btn-flare w-full !py-3 disabled:opacity-50"><FiZap /> {busy ? "Starting…" : "Go live"}</button>
      </div>
    </div>
  );
}

/** The team: owner, admins and moderators. */
function TeamDialog({ community: c, onClose }) {
  const [people, setPeople] = useState(null);
  useEffect(() => {
    fetchUsersByIds([c.creator_id, ...(c.admins || []), ...(c.moderators || [])]).then(setPeople).catch(() => setPeople({}));
  }, [c]);
  const ids = [...new Set([c.creator_id, ...(c.admins || []), ...(c.moderators || [])].filter(Boolean))];
  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/60 sm:items-center" onMouseDown={onClose} role="dialog" aria-modal aria-label="Admins & moderators">
      <div onMouseDown={(e) => e.stopPropagation()} className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-night-850 p-5 sm:rounded-3xl">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-lg font-extrabold text-star">Admins & moderators</p>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
        </div>
        {!people ? <Spinner /> : ids.map((id) => {
          const u = people[id];
          return (
            <Link key={id} to={u?.username ? `/profile/${u.username}` : "#"} className="flex items-center gap-3 rounded-xl p-2 hover:bg-night-700">
              <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-night-700">
                {u?.avatar_url ? <img src={u.avatar_url} alt="" className="h-full w-full object-cover" /> : (u?.display_name || "?")[0]}
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold text-star">{u?.display_name || "Starstreak user"}</span>
              <RoleBadge role={roleIn(c, id)} />
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default function CommunityPage() {
  const { communityId } = useParams();
  const [search] = useSearchParams();
  const { myId, me, notify, requireAccount, flags } = useAppSession();
  const [c, setC] = useState(undefined);
  const [tab, setTab] = useState(() => (["polls", "notices", "subs", "about"].includes(search.get("tab")) ? search.get("tab") : "posts"));
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(null);
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [quick, setQuick] = useState(false);
  const [team, setTeam] = useState(false);
  const [flashes, setFlashes] = useState([]);

  const reload = useCallback(async () => {
    if (!UUID.test(communityId || "")) return setC(null);
    try {
      const data = await fetchCommunity(communityId);
      setC(data && !data.is_archived ? data : null);
      if (data) communityFlashes(communityId).then(setFlashes).catch(() => {});
    } catch {
      setC(null);
    }
  }, [communityId]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Posts made from the editor pop-up into this community.
  useEffect(() => {
    const posted = (e) => e.detail?._space?.id === communityId && setFresh(e.detail);
    window.addEventListener("ss:posted", posted);
    return () => window.removeEventListener("ss:posted", posted);
  }, [communityId]);

  const adapter = useMemo(() => (c ? communityAdapter(c) : null), [c]);
  const load = useCallback((before) => adapter.fetchPage(before), [adapter]);
  const status = communityStatus(c, myId);

  async function act(kind) {
    if (busy) return;
    if (!requireAccount("join communities")) return;
    if (kind === "leave" && !window.confirm(`Leave ${c.name}?`)) return;
    if (kind === "join") {
      const ok = await ensureCanJoin({
        kind: "community", id: c.id, type: c.type,
        confirm: async (title, body) => window.confirm(`${title}\n\n${body}`),
        say: (text) => notify(text, "error"),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      if (kind === "join") await joinCommunity(c.id);
      if (kind === "request") await requestToJoinCommunity(c.id, me?.display_name);
      if (kind === "leave") await leaveCommunity(c.id);
      notify(kind === "join" ? "Joined community successfully" : kind === "request" ? "Request sent — an admin will review it" : "Left community successfully");
      await reload();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (c === undefined) return <AppShell title="Community"><BackHeader title="Community" /><Spinner /></AppShell>;
  if (c === null) {
    return (
      <AppShell title="Community">
        <BackHeader title="Community" />
        <div className="px-8 py-16 text-center">
          <p className="text-2xl font-extrabold">This community isn't available</p>
          <p className="mt-2 text-mist">It may be private, archived, or no longer exist.</p>
          <Link to="/communities" className="btn-ghost mt-6 !py-2.5 text-sm">Browse communities</Link>
        </div>
      </AppShell>
    );
  }

  const locked = c.type === "private" || c.visibility === "inviteOnly";
  const cover = safeUrl(c.cover_image_url);
  const canSeePosts = !locked || status.member;
  const full = c.visibility === "limited" && c.max_member_limit && (c.member_count || 0) >= c.max_member_limit;
  const role = roleIn(c, myId);
  const staff = !!role;
  const thread = c.discussion_layout === "thread";
  const verified = c.verification_tier && c.verification_tier !== "unverified";
  // As the app: an invite-only community shares an invite link (7 days, 100 uses).
  const shareUrl = async () => (c.visibility === "inviteOnly" && status.member
    ? createInviteLink(c.id, 168, 100)
    : `${window.location.origin}${c.short_id ? `/community/${c.short_id}` : `/c/${c.id}`}`);

  let action = null;
  if (status.role === "banned") action = <span className="rounded-full bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-400">Banned</span>;
  else if (status.role === "pending") action = <span className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-mist">Pending</span>;
  else if (status.member) {
    action = c.creator_id === myId
      ? <span className="flex items-center gap-1.5 rounded-full border border-line px-4 py-2 text-sm font-semibold text-mist"><FiShield /> Owner</span>
      : <span className="flex items-center gap-1.5 rounded-full border border-line px-4 py-2 text-sm font-semibold text-mist"><FiCheckCircle /> Joined</span>;
  } else if (c.visibility === "inviteOnly") action = <span className="rounded-full border border-line px-4 py-2 text-sm text-mist">Invite only</span>;
  else if (full) action = <span className="rounded-full border border-line px-4 py-2 text-sm text-mist">Full</span>;
  else if (c.requires_approval) action = <button onClick={() => act("request")} disabled={busy} className="btn-flare !px-5 !py-2 text-sm">Request to join</button>;
  else action = <button onClick={() => act("join")} disabled={busy} className="btn-flare !px-5 !py-2 text-sm">Join</button>;

  const menuItems = [
    { icon: FiShare2, label: "Share", onClick: () => setSharing(true) },
    { icon: FiFlag, label: "Report Community", onClick: () => requireAccount("report content") && setReporting(true) },
  ];
  if (status.member && c.creator_id !== myId) menuItems.push({ icon: FiLogOut, label: "Leave Community", danger: true, onClick: () => act("leave") });

  const tabs = [
    ["posts", "Discussions"],
    ["polls", "Polls"],
    ["notices", "Notices"],
    ...(c.allow_subcommunities !== false ? [["subs", "Subcommunities"]] : []),
    ["members", "Members"],
    ["about", "About"],
    ...(staff ? [["manage", `Manage${c.pending_join_requests?.length ? ` (${c.pending_join_requests.length})` : ""}`]] : []),
  ];

  const blocked = () => {
    if (!requireAccount("join the conversation")) return;
    notify(status.member ? (c.posting_permission === "readOnly" ? "This community is read-only." : "Only admins and moderators can post here.") : "Join the community to take part.", "error");
  };

  return (
    <AppShell title={c.name}>
      <BackHeader title={c.name} subtitle={`${compact(c.member_count)} members`}>
        <div className="relative">
          <button onClick={() => setMenu((v) => !v)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-night-700" aria-label="More"><FiMoreHorizontal size={20} /></button>
          {menu && <Menu items={menuItems} onClose={() => setMenu(false)} />}
        </div>
      </BackHeader>
      <div className="h-32 bg-night-gradient sm:h-44" style={cover ? { backgroundImage: `url("${cover}")`, backgroundSize: "cover", backgroundPosition: "center" } : { backgroundImage: "linear-gradient(135deg,#1A1D3D,#343868 60%,#E8590C33)" }} />
      <div className="px-4">
        <div className="-mt-10 flex items-end justify-between gap-3">
          <CommunityIcon src={c.image_url} name={c.name} className="h-20 w-20 border-4 border-night-900" />
          <div className="mb-1">{action}</div>
        </div>
        <h2 className="mt-3 flex items-center gap-2 text-xl font-extrabold">
          {c.name} {locked && <FiLock className="text-base text-dust" aria-label="Private" />}
          {verified && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-400">Verified community</span>}
        </h2>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-dust">
          <span className="flex items-center gap-1.5"><FiUsers /> {compact(c.member_count)} members{full ? " · Full" : ""}</span>
          {TYPE_LABEL[c.type] && <span>{TYPE_LABEL[c.type]}</span>}
          {c.location_name && <span className="flex items-center gap-1.5"><FiMapPin /> {c.location_name}</span>}
          {c.category && <span className="flex items-center gap-1.5"><FiTag /> {c.category}</span>}
        </p>
        {c.description && <p className="mt-3 whitespace-pre-wrap text-[15px] text-star">{c.description}</p>}

        <div className="mt-3 flex flex-wrap gap-2">
          {flashes.length > 0 && <button onClick={() => document.getElementById("community-flashes")?.scrollIntoView({ behavior: "smooth" })} className="rounded-full border border-flare/40 px-3 py-1 text-xs font-semibold text-flare">⚡ Flashes ({flashes.length})</button>}
          <button onClick={() => setTab("notices")} className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-mist hover:text-star">Notices</button>
          <button onClick={() => setTab("polls")} className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-mist hover:text-star">Polls</button>
          <button onClick={() => (requireAccount("see who runs it") ? setTeam(true) : null)} className="flex items-center gap-1 rounded-full border border-line px-3 py-1 text-xs font-semibold text-mist hover:text-star"><FiShield /> Mods</button>
          {staff && flags.quick_flash !== false && (
            <button onClick={() => setQuick(true)} className="flex items-center gap-1 rounded-full bg-flare-gradient px-3 py-1 text-xs font-bold text-night-950"><FiZap /> Start a Quick Flash</button>
          )}
        </div>
        {flashes.length > 0 && (
          <div id="community-flashes" className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
            {flashes.map((f) => (
              <Link key={f.id} to={`/flashes/${f.id}`} className="flex w-56 shrink-0 items-center gap-2 rounded-2xl border border-flare/40 bg-night-800 p-2.5 hover:bg-night-700">
                <CommunityIcon src={f.image_url} name={f.name} className="h-10 w-10" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-star">{f.name}</span>
                  <span className="block text-xs text-flare">⚡ Live Flash</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 flex overflow-x-auto border-b border-line">
        {tabs.map(([id, label]) => (
          <button key={id} onClick={() => (id === "members" && !requireAccount("see members") ? null : setTab(id))} aria-pressed={tab === id}
                  className="flex shrink-0 grow justify-center px-4 py-3.5 text-[15px] hover:bg-night-800">
            <span className={`relative whitespace-nowrap ${tab === id ? "font-bold text-star" : "text-dust"}`}>
              {label}
              {tab === id && <span className="absolute -bottom-3.5 left-0 right-0 h-1 rounded-full bg-flare" />}
            </span>
          </button>
        ))}
      </div>

      {tab === "posts" && (
        !canSeePosts ? (
          <p className="px-8 py-16 text-center text-mist">This community is private. Join to see its posts.</p>
        ) : thread ? (
          <ThreadView key={c.id} adapter={adapter} canInteract={status.canPost} onBlocked={blocked} placeholder={`Post in ${c.name}`} />
        ) : (
          <>
            {status.canPost && (
              <div className="border-b border-line">
                <Composer adapter={adapter} onPosted={setFresh} placeholder={`Post in ${c.name}`} />
              </div>
            )}
            {status.member && !status.canPost && (
              <p className="border-b border-line px-4 py-3 text-center text-sm text-dust">
                {c.posting_permission === "readOnly" ? "This community is read-only." : "Only admins and moderators can post here."}
              </p>
            )}
            <Feed key={c.id} load={load} adapter={adapter} prepend={fresh} showCommunity={false}
                  empty={<p className="px-8 py-16 text-center text-mist">No posts yet{status.canPost ? " — start the conversation." : "."}</p>} />
          </>
        )
      )}
      {tab === "polls" && <PollsTab community={c} canCreate={staff} canVote={status.member && c.allow_poll_voting !== false} />}
      {tab === "notices" && <NoticesTab community={c} canPost={staff} />}
      {tab === "subs" && <SubcommunitiesTab community={c} member={status.member} />}
      {tab === "members" && <MembersTab community={c} onChanged={reload} />}
      {tab === "manage" && staff && <ManageTab community={c} onChanged={reload} />}
      {tab === "about" && (
        <div className="space-y-4 px-4 py-4 text-sm">
          <div className="rounded-2xl border border-line bg-night-800 p-4">
            <p className="font-bold text-star">About this community</p>
            <p className="mt-2 whitespace-pre-wrap text-mist">{c.description || "No description yet."}</p>
            {c.tags?.length > 0 && <p className="mt-2 flex flex-wrap gap-1.5">{c.tags.map((t) => <span key={t} className="rounded-full bg-night-700 px-2 py-0.5 text-xs text-mist">#{t}</span>)}</p>}
            <p className="mt-3 flex items-center gap-1.5 text-dust">
              <FiCalendar /> Created {new Date(c.created_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-night-800 p-4 text-mist">
            <p className="font-bold text-star">How it works</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>{locked ? "Private — only members see posts." : "Public — anyone can see posts."}</li>
              {c.type === "local" && <li>Local — members must be within {c.location_radius || 5} km{c.location_name ? ` of ${c.location_name}` : ""}.</li>}
              {c.type === "regional" && <li>Regional — for people in {c.location_name || "the area"}.</li>}
              <li>{c.requires_approval ? "Joining needs an admin's approval." : c.visibility === "inviteOnly" ? "Joining needs an invite link." : "Anyone can join."}</li>
              <li>{c.posting_permission === "adminsOnly" ? "Only admins and moderators post." : c.posting_permission === "readOnly" ? "Read-only." : "Members can post."}</li>
              <li>{c.allow_anonymous === false ? "Anonymous posts are off." : "Anonymous posts are allowed."}</li>
            </ul>
          </div>
        </div>
      )}

      {sharing && <ShareSheet title={`Share ${c.name}`} url={shareUrl} onClose={() => setSharing(false)} />}
      {reporting && <ReportDialog onClose={() => setReporting(false)} target={{ type: "community", id: c.id, communityId: c.id, label: "community" }} />}
      {quick && <QuickFlashDialog community={c} onClose={() => setQuick(false)} />}
      {team && <TeamDialog community={c} onClose={() => setTeam(false)} />}
    </AppShell>
  );
}
