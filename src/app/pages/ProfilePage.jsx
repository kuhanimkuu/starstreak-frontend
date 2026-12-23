import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  FiBriefcase, FiBookOpen, FiCalendar, FiFlag, FiMoreHorizontal, FiShare2, FiSlash, FiVolumeX, FiVolume2, FiX, FiSettings,
} from "react-icons/fi";
import { MdVerified } from "react-icons/md";
import ReportDialog from "../components/ReportDialog";
import AppShell from "../AppShell";
import Avatar from "../components/Avatar";
import Feed, { Spinner } from "../components/Feed";
import FollowButton from "../components/FollowButton";
import RichText from "../components/RichText";
import BadgeShowcase, { NameBadge } from "../components/Badges";
import { Menu } from "../components/PostCard";
import { BackHeader } from "./PostPage";
import { blockStatus, blockUser, fetchUserByUsername, fetchUserPosts, unblockUser } from "../lib/api";
import { featuredBadges, followList, profileSpaces, updateMyProfile } from "../lib/people";
import { CommunityIcon } from "../components/CommunityIcon";
import { RoleBadge } from "../components/Announcement";
import { Toggle } from "../components/FormBits";
import { roleIn } from "../lib/roles";
import { useCountdown } from "../lib/countdown";
import { FiBookmark, FiBell, FiEdit2, FiFileText, FiZap, FiUsers, FiAlertTriangle, FiUserX, FiMail } from "react-icons/fi";
import { compact } from "../lib/format";
import { startConversation } from "../lib/messaging";
import { useAppSession } from "../AppSession";

const USERNAME = /^[A-Za-z0-9_.]{1,30}$/;

/** Opens your chat with them, starting one if needed (the app's profile Message button). */
function MessageButton({ user }) {
  const { me, notify, requireAccount } = useAppSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  async function open() {
    if (!requireAccount("send messages") || busy) return;
    setBusy(true);
    try {
      navigate(`/messages/${await startConversation(me, user)}`);
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }
  return (
    <button onClick={open} disabled={busy} aria-label="Message" title="Message"
            className="grid h-9 w-9 place-items-center rounded-full border border-night-600 text-mist hover:text-star disabled:opacity-50"><FiMail /></button>
  );
}

/** Followers or following (the app's FollowListScreen). */
function FollowListDialog({ user, which, onClose }) {
  const [list, setList] = useState(null);
  useEffect(() => { followList(user.firebase_uid, which).then(setList).catch(() => setList([])); }, [user.firebase_uid, which]);
  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/60 sm:items-center" onMouseDown={onClose} role="dialog" aria-modal aria-label={which}>
      <div onMouseDown={(e) => e.stopPropagation()} className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-night-850 p-4 sm:rounded-3xl">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-lg font-extrabold capitalize text-star">{which}</p>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
        </div>
        {!list && <Spinner />}
        {list?.length === 0 && <p className="py-8 text-center text-sm text-dust">Nobody yet.</p>}
        {list?.map((u) => (
          <Link key={u.firebase_uid} to={`/profile/${u.username}`} onClick={onClose} className="flex items-center gap-3 rounded-xl p-2 hover:bg-night-700">
            <Avatar size="sm" src={u.avatar_url} name={u.display_name} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 truncate font-semibold text-star">{u.display_name || u.username} {u.is_verified && <MdVerified className="text-sky-500" />}</span>
              <span className="block truncate text-xs text-dust">@{u.username}</span>
            </span>
            <FollowButton userId={u.firebase_uid} size="sm" />
          </Link>
        ))}
      </div>
    </div>
  );
}

function FlashChip({ f, userId }) {
  const { label, tone } = useCountdown(f.expires_at, f.starts_at);
  return (
    <Link to={`/flashes/${f.id}`} className="flex w-56 shrink-0 items-center gap-2.5 rounded-2xl border border-line bg-night-800 p-2.5 hover:bg-night-700">
      <CommunityIcon src={f.image_url} name={f.name} className="h-10 w-10" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate text-sm font-bold text-star">{f.name} <RoleBadge role={roleIn(f, userId, true)} /></span>
        <span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${tone}`}>{label === "Ended" ? "Expired" : label}</span>
      </span>
    </Link>
  );
}

/** Their communities and Flashes (the app's profile sections, with Admin / Mod roles). */
function Spaces({ userId, spaces, isMe }) {
  if (!spaces) return null;
  const { communities, flashes } = spaces;
  return (
    <>
      {communities.length > 0 && (
        <section className="mt-4">
          <h3 className="flex items-center gap-2 px-4 font-bold text-star"><FiUsers className="text-flare" /> {isMe ? "My Communities" : "Communities"} <span className="text-sm font-normal text-dust">{communities.length}</span></h3>
          <div className="mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
            {communities.map((c) => (
              <Link key={c.id} to={`/communities/${c.id}`} className="flex w-52 shrink-0 items-center gap-2.5 rounded-2xl border border-line bg-night-800 p-2.5 hover:bg-night-700">
                <CommunityIcon src={c.image_url} name={c.name} className="h-10 w-10" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-sm font-bold text-star">{c.name} <RoleBadge role={roleIn(c, userId)} /></span>
                  <span className="text-xs text-dust">{compact(c.member_count)} members</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {flashes.length > 0 && (
        <section className="mt-4">
          <h3 className="flex items-center gap-2 px-4 font-bold text-star"><FiZap className="text-flare" /> {isMe ? "My Flashes" : "Flashes"} <span className="text-sm font-normal text-dust">{flashes.length}</span></h3>
          <div className="mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
            {flashes.map((f) => <FlashChip key={f.id} f={f} userId={userId} />)}
          </div>
        </section>
      )}
    </>
  );
}

function Stat({ label, value, onClick }) {
  const inner = (
    <>
      <b className="block text-lg font-extrabold text-star">{compact(value || 0)}</b>
      <span className="text-xs text-dust">{label}</span>
    </>
  );
  return onClick
    ? <button onClick={onClick} className="flex-1 rounded-2xl border border-line bg-night-800 py-2.5 text-center hover:bg-night-700">{inner}</button>
    : <div className="flex-1 rounded-2xl border border-line bg-night-800 py-2.5 text-center">{inner}</div>;
}

/** Your own profile's extras (the app's ProfileScreen): anonymous mode and quick links. */
function OwnExtras() {
  const { me, myId, setMe, notify } = useAppSession();
  const on = !!me?.default_anonymous_mode;
  return (
    <div className="mx-4 mt-4 space-y-2">
      <Toggle label="Anonymous Mode" hint={on ? `Posts will show as ${me?.anonymous_name || "Anonymous"}` : "Posts will show your name"} checked={on}
              onChange={(v) => {
                setMe((m) => ({ ...m, default_anonymous_mode: v }));
                updateMyProfile(myId, { default_anonymous_mode: v }).catch((e) => {
                  setMe((m) => ({ ...m, default_anonymous_mode: !v }));
                  notify(e.message, "error");
                });
              }} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["/account/edit", FiEdit2, "Edit Profile"], ["/saved", FiBookmark, "Saved Posts"], ["/account/notifications", FiBell, "Notifications"], ["/account/blocked", FiFileText, "Privacy"]].map(([to, Icon, label]) => (
          <Link key={to} to={to} className="flex items-center gap-2 rounded-2xl border border-line bg-night-800 px-3 py-2.5 text-sm font-semibold text-star hover:bg-night-700">
            <Icon className="text-flare" /> {label}
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Someone's profile (the app's UserProfileScreen): posts, badges, followers, and what you can do. */
export default function ProfilePage() {
  const { username } = useParams();
  const { myId, notify, reload, mutedUserIds, toggleMutedUser } = useAppSession();
  const [loaded, setLoaded] = useState({ key: null, user: undefined, block: "none" });
  const [followers, setFollowers] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [menu, setMenu] = useState(false);
  const [list, setList] = useState(null);
  const [badge, setBadge] = useState(null);
  const [spaces, setSpaces] = useState(null);
  const user = loaded.key === username ? loaded.user : undefined;
  const block = loaded.block;

  useEffect(() => {
    let live = true;
    if (!USERNAME.test(username || "")) {
      setLoaded({ key: username, user: null, block: "none" });
      return undefined;
    }
    fetchUserByUsername(username)
      .then(async (u) => {
        const ok = u && !u.is_deleted ? u : null;
        const b = ok && ok.firebase_uid !== myId ? await blockStatus(ok.firebase_uid) : "none";
        if (!live) return;
        setLoaded({ key: username, user: ok, block: b });
        setFollowers(ok?.follower_count || 0);
        if (ok) {
          featuredBadges([ok.firebase_uid]).then((m) => live && setBadge(m[ok.firebase_uid])).catch(() => {});
          setSpaces(null);
          profileSpaces(ok.firebase_uid).then((sp) => live && setSpaces(sp)).catch(() => live && setSpaces({ communities: [], flashes: [] }));
        }
      })
      .catch(() => live && setLoaded({ key: username, user: null, block: "none" }));
    return () => { live = false; };
  }, [username, myId]);

  const uid = user?.firebase_uid;
  const load = useCallback((before) => fetchUserPosts(uid, before), [uid]);
  const isMe = !!uid && uid === myId;

  async function toggleBlock() {
    const name = user.display_name || user.username;
    try {
      if (block === "blocked_by_me") {
        await unblockUser(uid);
        setLoaded((l) => ({ ...l, block: "none" }));
        notify(`${name} unblocked`);
      } else {
        if (!window.confirm(`Block ${name}? They won't be able to message you, and you won't see each other's posts.`)) return;
        await blockUser(uid);
        setLoaded((l) => ({ ...l, block: "blocked_by_me" }));
        notify(`@${user.username} blocked.`);
      }
      reload();
    } catch (e) {
      notify(e.message, "error");
    }
  }

  if (user === undefined) {
    return <AppShell title="Profile"><BackHeader title="Profile" /><Spinner /></AppShell>;
  }
  if (user === null) {
    return (
      <AppShell title="Profile">
        <BackHeader title="Profile" />
        <div className="px-8 py-16 text-center">
          <p className="text-2xl font-extrabold">This account doesn't exist</p>
          <p className="mt-2 text-mist">Try searching for someone else.</p>
        </div>
      </AppShell>
    );
  }

  if (user.is_deleted || user.deactivated_at) {
    return (
      <AppShell title="Profile">
        <BackHeader title="Profile" />
        <div className="px-8 py-16 text-center">
          <FiUserX className="mx-auto text-4xl text-dust" />
          <p className="mt-3 text-2xl font-extrabold">Deleted User</p>
          <p className="mt-2 text-mist">This account has been deleted. Posts and comments from this account remain visible but can't be linked back to it.</p>
        </div>
      </AppShell>
    );
  }

  const name = user.display_name || user.username;
  const work = [user.job_title, user.company].filter(Boolean).join(" at ");
  const study = [user.course, user.year ? `Year ${user.year}` : null].filter(Boolean).join(" · ");
  const blocked = block !== "none";
  const muted = mutedUserIds.has(uid);
  const profileUrl = `${window.location.origin}/u/${user.username}`;

  const items = [
    { icon: FiShare2, label: "Share profile", onClick: () => (navigator.share ? navigator.share({ title: name, url: profileUrl }).catch(() => {}) : navigator.clipboard.writeText(profileUrl).then(() => notify("Link copied"))) },
  ];
  if (!isMe) {
    items.push({
      icon: muted ? FiVolume2 : FiVolumeX, label: muted ? `Unmute @${user.username}` : `Mute @${user.username}`,
      sub: muted ? "See their posts again" : "Hide their posts without unfollowing",
      onClick: () => toggleMutedUser(uid).then((on) => notify(on ? `@${user.username} muted` : `@${user.username} unmuted`)).catch((e) => notify(e.message, "error")),
    });
    if (block !== "blocked_me") items.push({ icon: FiSlash, label: block === "blocked_by_me" ? `Unblock @${user.username}` : `Block @${user.username}`, danger: block !== "blocked_by_me", onClick: toggleBlock });
    items.push({ icon: FiFlag, label: "Report User", danger: true, onClick: () => setReporting(true) });
  }

  return (
    <AppShell title={`${name} (@${user.username})`}>
      {reporting && <ReportDialog onClose={() => setReporting(false)} target={{ type: "user", id: uid, label: `@${user.username}` }} />}
      {list && <FollowListDialog user={user} which={list} onClose={() => setList(null)} />}
      <BackHeader title={name} subtitle={`${compact(user.total_post_count ?? user.post_count)} posts`} />
      <div className="h-36 bg-night-gradient sm:h-48" style={{ backgroundImage: "linear-gradient(135deg,#1A1D3D,#343868 60%,#E8590C33)" }} />
      <div className="px-4">
        <div className="-mt-12 flex items-end justify-between sm:-mt-16">
          <Avatar size="xl" src={user.avatar_url} name={name} className="border-4 border-night-900 max-sm:!h-24 max-sm:!w-24" />
          <div className="relative mb-2 flex items-center gap-2">
            <button onClick={() => setMenu((v) => !v)} aria-label="More" className="grid h-9 w-9 place-items-center rounded-full border border-night-600 text-mist hover:text-star"><FiMoreHorizontal /></button>
            {menu && <Menu items={items} onClose={() => setMenu(false)} />}
            {isMe ? (
              <>
                <Link to="/account" aria-label="Settings" className="grid h-9 w-9 place-items-center rounded-full border border-night-600 text-mist hover:text-star"><FiSettings /></Link>
                <Link to="/account/edit" className="btn-ghost !px-5 !py-2 text-sm">Edit profile</Link>
              </>
            ) : (
              block === "blocked_by_me" ? (
                <button onClick={toggleBlock} className="rounded-full border border-red-500/60 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-400">Unblock</button>
              ) : !blocked && (
                <>
                  <MessageButton user={user} />
                  <FollowButton userId={uid} onChange={(d) => setFollowers((f) => Math.max(0, f + d))} />
                </>
              )
            )}
          </div>
        </div>

        <div className="mt-3">
          <h2 className="flex items-center gap-1.5 text-xl font-extrabold">
            {name} {user.is_verified && <MdVerified className="text-accent" aria-label="Verified" />} <NameBadge badge={badge} />
          </h2>
          <p className="text-dust">@{user.username}{muted ? " · muted" : ""}</p>
        </div>

        {!blocked && user.bio && <RichText text={user.bio} className="mt-3 text-[15px] text-star" />}

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-dust">
          {work && <span className="flex items-center gap-1.5"><FiBriefcase /> {work}</span>}
          {study && <span className="flex items-center gap-1.5"><FiBookOpen /> {study}</span>}
          {user.created_at && (
            <span className="flex items-center gap-1.5">
              <FiCalendar /> Joined {new Date(user.created_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </span>
          )}
        </div>

        {user.is_suspended && (
          <p className="mt-3 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-300">
            <FiAlertTriangle /> This account has been suspended.
          </p>
        )}
        {user.is_verified && <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-sky-400"><MdVerified /> Verified Account</p>}

        {!blocked && (
          <div className="mt-4 flex gap-2">
            <Stat label="Posts" value={user.total_post_count ?? user.post_count} />
            <Stat label="Followers" value={followers} onClick={() => setList("followers")} />
            <Stat label="Following" value={user.following_count} onClick={() => setList("following")} />
            <Stat label="Communities" value={spaces ? spaces.communities.length : null} />
          </div>
        )}
      </div>

      {isMe && <OwnExtras />}
      {!blocked && <BadgeShowcase userId={uid} isOwn={isMe} />}
      {!blocked && <Spaces userId={uid} spaces={spaces} isMe={isMe} />}

      <div className="mt-4 border-b border-line">
        <span className="ml-4 inline-block border-b-4 border-flare px-2 pb-3 font-bold">Posts</span>
      </div>

      {block === "blocked_by_me" ? (
        <p className="px-8 py-16 text-center text-mist">You blocked @{user.username}. Unblock them to see their posts.</p>
      ) : block === "blocked_me" ? (
        <p className="px-8 py-16 text-center text-mist">You can't see @{user.username}'s posts.</p>
      ) : user.account_privacy === "private" && !isMe ? (
        <p className="px-8 py-16 text-center text-mist">This account is private.</p>
      ) : (
        <Feed key={uid} load={load}
              empty={<p className="px-8 py-16 text-center text-mist">{isMe ? "You haven't posted yet." : `@${user.username} hasn't posted yet.`}</p>} />
      )}
    </AppShell>
  );
}
