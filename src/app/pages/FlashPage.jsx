import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FiUsers, FiMapPin, FiLock, FiMoreHorizontal, FiShare2, FiFlag, FiLogOut } from "react-icons/fi";
import AppShell from "../AppShell";
import { Spinner } from "../components/Feed";
import ThreadView from "../components/ThreadView";
import ShareSheet from "../components/ShareSheet";
import ReportDialog from "../components/ReportDialog";
import Avatar from "../components/Avatar";
import { Menu } from "../components/PostCard";
import { CommunityIcon } from "../components/CommunityIcon";
import NoticesTab from "../components/community/NoticesTab";
import MomentBar from "../components/flash/MomentBar";
import CrowdCard from "../components/flash/CrowdCard";
import UpcomingBar from "../components/flash/UpcomingBar";
import EndSummary from "../components/flash/EndSummary";
import FlashSettings, { FlashMembers, SubFlashes } from "../components/flash/FlashManage";
import { BackHeader, UUID } from "./PostPage";
import { fetchCommunity, fetchUsersByIds, flashStatus, joinFlash, leaveFlash } from "../lib/api";
import { fetchFlashFull, flashType, listenFlash } from "../lib/flashes";
import { ensureCanJoin } from "../lib/location";
import { useCountdown } from "../lib/countdown";
import { flashAdapter } from "../lib/adapters";
import { roleIn } from "../lib/roles";
import { safeUrl } from "../lib/media";
import { compact } from "../lib/format";
import { useAppSession } from "../AppSession";

/** "Hosted by …" and the host's community, when there is one. */
function HostedBy({ flash }) {
  const [host, setHost] = useState(null);
  const [community, setCommunity] = useState(null);
  const { isGuest } = useAppSession();
  useEffect(() => {
    if (isGuest) return; // people's details need an account (as the app)
    fetchUsersByIds([flash.creator_id]).then((m) => setHost(m[flash.creator_id] || null)).catch(() => {});
    if (flash.host_community_id) fetchCommunity(flash.host_community_id).then(setCommunity).catch(() => {});
  }, [flash.creator_id, flash.host_community_id, isGuest]);
  if (!host && !community) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-mist">
      {host && <><Avatar size="xs" src={host.avatar_url} name={host.display_name} /> Hosted by <Link to={`/profile/${host.username}`} className="font-semibold text-star hover:underline">{host.display_name}</Link></>}
      {community && <> · <Link to={`/communities/${community.id}`} className="font-semibold text-accent hover:underline">{community.name}</Link></>}
    </p>
  );
}

/** A Flash (the app's FlashCommunityScreen): the live thread, moments, crowd cards, and the end. */
export default function FlashPage() {
  const { flashId } = useParams();
  const { myId, notify, requireAccount } = useAppSession();
  const [f, setF] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("live");
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [pulse, setPulse] = useState(0);

  const reload = useCallback(async () => {
    if (!UUID.test(flashId || "")) return setF(null);
    try {
      setF((await fetchFlashFull(flashId)) || null);
    } catch {
      setF(null);
    }
  }, [flashId]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Live: posts, reactions, moments and cards ping the Flash's topic.
  useEffect(() => {
    if (!UUID.test(flashId || "")) return undefined;
    return listenFlash(flashId, () => setPulse((n) => n + 1));
  }, [flashId]);

  const adapter = useMemo(() => (f ? flashAdapter(f) : null), [f]);
  const status = flashStatus(f, myId);
  const countdown = useCountdown(f?.expires_at, f?.starts_at);

  async function act(kind) {
    if (busy || !requireAccount("join Flashes")) return;
    if (kind === "leave" && !window.confirm(`Leave ${f.name}?`)) return;
    if (kind === "join") {
      const ok = await ensureCanJoin({
        kind: "flash", id: f.id, type: f.type,
        confirm: async (title, body) => window.confirm(`${title}\n\n${body}`),
        say: (text) => notify(text, "error"),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await (kind === "join" ? joinFlash(f.id) : leaveFlash(f.id));
      notify(kind === "join" ? `You're in ${f.name} ⚡` : `You left ${f.name}`);
      await reload();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (f === undefined) return <AppShell title="Flash"><BackHeader title="Flash" /><Spinner /></AppShell>;
  if (f === null) {
    return (
      <AppShell title="Flash">
        <BackHeader title="Flash" />
        <div className="px-8 py-16 text-center">
          <p className="text-2xl font-extrabold">This Flash isn't available</p>
          <p className="mt-2 text-mist">It may be private or no longer exist.</p>
          <Link to="/flashes" className="btn-ghost mt-6 !py-2.5 text-sm">See live Flashes</Link>
        </div>
      </AppShell>
    );
  }

  const t = flashType(f.flash_trigger);
  const cover = safeUrl(f.cover_image_url);
  const upcoming = countdown.upcoming;
  const ended = countdown.over || f.is_archived;
  const locked = f.visibility === "inviteOnly";
  const role = roleIn(f, myId, true);
  const isHost = role === "host" || role === "cohost";
  const staff = !!role;

  let action = null;
  if (status.role === "banned") action = <span className="rounded-full bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-400">Banned</span>;
  else if (status.member) action = role === "host" ? <span className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-mist">Host</span> : null;
  else if (!ended && !locked) action = <button onClick={() => act("join")} disabled={busy} className="rounded-full px-5 py-2 text-sm font-bold text-night-950" style={{ backgroundImage: `linear-gradient(135deg, ${t.from}, ${t.to})` }}>Join Flash</button>;
  else if (locked && !ended) action = <span className="rounded-full border border-line px-4 py-2 text-sm text-mist">Invite only</span>;

  const menuItems = [
    { icon: FiShare2, label: "Share", onClick: () => setSharing(true) },
    { icon: FiFlag, label: "Report Flash", onClick: () => requireAccount("report content") && setReporting(true) },
  ];
  if (status.member && role !== "host") menuItems.push({ icon: FiLogOut, label: "Leave Flash", danger: true, onClick: () => act("leave") });

  const tabs = [["live", ended ? "Thread" : "Live"], ["notices", "Notices"], ...(!f.parent_community_id ? [["subs", "Sub-Flashes"]] : []), ["people", "People"], ...(isHost ? [["settings", "Settings"]] : [])];
  const blocked = () => {
    if (!requireAccount("join the conversation")) return;
    notify(ended ? "This Flash has ended — posts are read-only." : "Join the Flash to post.", "error");
  };
  const shareUrl = async () => `${window.location.origin}${f.short_id ? `/flash/${f.short_id}` : `/flashes/${f.id}`}`;

  return (
    <AppShell title={f.name}>
      <BackHeader title={f.name} subtitle={`${compact(f.member_count)} here`}>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${countdown.tone}`}>{countdown.label}</span>
        <div className="relative">
          <button onClick={() => setMenu((v) => !v)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-night-700" aria-label="More"><FiMoreHorizontal size={20} /></button>
          {menu && <Menu items={menuItems} onClose={() => setMenu(false)} />}
        </div>
      </BackHeader>
      <div className="h-28 sm:h-36" style={cover ? { backgroundImage: `url("${cover}")`, backgroundSize: "cover", backgroundPosition: "center" } : { backgroundImage: `linear-gradient(135deg, ${t.from}88, #1A1D3D 60%, ${t.to}55)` }} />
      <div className="px-4">
        <div className="-mt-10 flex items-end justify-between gap-3">
          <CommunityIcon src={f.image_url} name={f.name} className="h-20 w-20 border-4 border-night-900" />
          <div className="mb-1">{action}</div>
        </div>
        <h2 className="mt-3 flex items-center gap-2 text-xl font-extrabold">{f.name} {locked && <FiLock className="text-base text-dust" />}</h2>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-dust">
          <span className="font-semibold" style={{ color: t.from }}>⚡ {t.label}</span>
          <span className="flex items-center gap-1.5"><FiUsers /> {compact(f.member_count)} here</span>
          {f.location_name && <span className="flex items-center gap-1.5"><FiMapPin /> {f.location_name}</span>}
          {f.type === "local" && <span>Local</span>}
          {f.type === "regional" && <span>Regional</span>}
        </p>
        <HostedBy flash={f} />
        {f.description && <p className="mt-3 whitespace-pre-wrap text-[15px] text-star">{f.description}</p>}
      </div>

      {upcoming && <UpcomingBar flash={f} isHost={isHost} onStarted={reload} />}
      {ended && <EndSummary flash={f} isOwner={f.creator_id === myId} onChanged={reload} />}
      {!ended && !upcoming && <MomentBar flashId={f.id} isHost={isHost} live={!ended} started={!upcoming} refreshKey={pulse} />}
      {!ended && <CrowdCard flashId={f.id} isHost={isHost} member={status.member} live={!ended} refreshKey={pulse} onBlocked={blocked} />}

      <div className="mt-2 flex overflow-x-auto border-b border-line">
        {tabs.map(([id, label]) => (
          <button key={id} onClick={() => (id === "people" && !requireAccount("see who's here") ? null : setTab(id))} aria-pressed={tab === id}
                  className="flex shrink-0 grow justify-center px-4 py-3.5 text-[15px] hover:bg-night-800">
            <span className={`relative whitespace-nowrap ${tab === id ? "font-bold text-star" : "text-dust"}`}>
              {label}
              {tab === id && <span className="absolute -bottom-3.5 left-0 right-0 h-1 rounded-full" style={{ backgroundImage: `linear-gradient(90deg, ${t.from}, ${t.to})` }} />}
            </span>
          </button>
        ))}
      </div>

      {tab === "live" && (
        <ThreadView key={f.id} adapter={adapter} live={!ended} refreshKey={pulse} canInteract={status.member && !ended && status.role !== "banned"} onBlocked={blocked}
                    placeholder={ended ? "This Flash has ended" : `Say something in ${f.name}`} />
      )}
      {tab === "notices" && <NoticesTab community={f} canPost={staff} isFlash />}
      {tab === "subs" && <SubFlashes flash={f} canCreate={status.member && !ended} />}
      {tab === "people" && <FlashMembers flash={f} onChanged={reload} />}
      {tab === "settings" && isHost && <FlashSettings flash={f} onChanged={reload} />}

      {sharing && <ShareSheet title={`Share ${f.name}`} url={shareUrl} onClose={() => setSharing(false)} />}
      {reporting && <ReportDialog onClose={() => setReporting(false)} target={{ type: "community", id: f.id, communityId: f.id, label: "Flash" }} />}
    </AppShell>
  );
}
