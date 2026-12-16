import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiX, FiMoreVertical } from "react-icons/fi";
import Avatar from "../Avatar";
import { Spinner } from "../Feed";
import { Menu } from "../PostCard";
import { RoleBadge } from "../Announcement";
import {
  approveJoinRequest, banFromCommunity, fetchCommunityMembers, fetchUsersByIds, rejectJoinRequest, unbanFromCommunity,
} from "../../lib/api";
import { changeRole, removeMember } from "../../lib/communities";
import { roleIn } from "../../lib/roles";
import { timeAgo } from "../../lib/format";
import { useAppSession } from "../../AppSession";
import { FiShield, FiSlash, FiUserMinus, FiArrowDown, FiArrowUp, FiUser } from "react-icons/fi";

function Person({ user, fallback, sub, role, children }) {
  const name = user?.display_name || fallback || "Starstreak user";
  const inner = (
    <>
      <Avatar size="sm" src={user?.avatar_url} name={name} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate font-semibold text-star">{name} <RoleBadge role={role} /></p>
        <p className="truncate text-xs text-dust">{user?.username ? `@${user.username}` : ""}{sub ? ` · ${sub}` : ""}</p>
      </div>
    </>
  );
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      {user?.username ? <Link to={`/profile/${user.username}`} className="flex min-w-0 flex-1 items-center gap-3">{inner}</Link>
        : <div className="flex min-w-0 flex-1 items-center gap-3">{inner}</div>}
      <div className="relative flex shrink-0 gap-1.5">{children}</div>
    </div>
  );
}

const btn = "flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50";

/**
 * Members of a community (the app's CommunityMembersTab): join requests for
 * the team, everyone with their role, and the team's actions. Owners and
 * admins change roles; moderators can remove or ban members but never an
 * admin, and nobody can remove the owner.
 */
export default function MembersTab({ community: c, onChanged }) {
  const { myId, notify } = useAppSession();
  const [members, setMembers] = useState(null);
  const [requesters, setRequesters] = useState({});
  const [busy, setBusy] = useState(null);
  const [menu, setMenu] = useState(null);

  const myRole = roleIn(c, myId);
  const isAdmin = myRole === "owner" || myRole === "admin";
  const isStaff = isAdmin || myRole === "moderator";
  const requests = (c.pending_join_requests || []).filter((r) => r?.userId || r?.user_id);

  const load = useCallback(async () => {
    try {
      setMembers(await fetchCommunityMembers(c.id));
      if (requests.length) setRequesters(await fetchUsersByIds(requests.map((r) => r.userId || r.user_id)));
    } catch (e) {
      setMembers([]);
      notify(e.message, "error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id, notify, c.pending_join_requests]);

  useEffect(() => { load(); }, [load]);

  async function run(key, fn, done) {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
      notify(done);
      await onChanged?.();
      await load();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(null);
    }
  }

  if (!members) return <Spinner />;
  const active = members.filter((m) => !m.is_banned);
  const banned = members.filter((m) => m.is_banned);
  const order = { owner: 0, admin: 1, moderator: 2 };
  active.sort((a, b) => (order[roleIn(c, a.user_id)] ?? 3) - (order[roleIn(c, b.user_id)] ?? 3));

  function actionsFor(m) {
    const role = roleIn(c, m.user_id);
    const name = m.user?.display_name || "this member";
    if (m.user_id === myId || role === "owner" || !isStaff) return [];
    const items = [];
    if (m.user?.username) items.push({ icon: FiUser, label: "View profile", onClick: () => window.location.assign(`/profile/${m.user.username}`) });
    if (isAdmin) {
      if (!role) {
        items.push({ icon: FiArrowUp, label: "Promote to Moderator", onClick: () => run(`m${m.user_id}`, () => changeRole(c.id, m.user_id, "add_moderator"), `${name} is now a moderator`) });
        items.push({ icon: FiShield, label: "Promote to Admin", onClick: () => run(`a${m.user_id}`, () => changeRole(c.id, m.user_id, "promote_to_admin"), `${name} is now an admin`) });
      }
      if (role === "moderator") {
        items.push({ icon: FiShield, label: "Promote to Admin", onClick: () => run(`a${m.user_id}`, () => changeRole(c.id, m.user_id, "promote_to_admin"), `${name} is now an admin`) });
        items.push({ icon: FiArrowDown, label: "Demote from Moderator", onClick: () => run(`d${m.user_id}`, () => changeRole(c.id, m.user_id, "remove_moderator"), `${name} is no longer a moderator`) });
      }
      if (role === "admin") {
        items.push({ icon: FiArrowDown, label: "Demote from Admin", onClick: () => run(`d${m.user_id}`, () => changeRole(c.id, m.user_id, "remove_admin"), `${name} is no longer an admin`) });
      }
    }
    // Moderators can't act on admins.
    if (role !== "admin" || isAdmin) {
      items.push({
        icon: FiUserMinus, label: "Remove Member", danger: true,
        onClick: () => window.confirm(`Remove ${name} from ${c.name}? They can join again later.`) && run(`r${m.user_id}`, () => removeMember(c.id, m.user_id), `${name} was removed`),
      });
      items.push({
        icon: FiSlash, label: "Ban Member", danger: true,
        onClick: () => window.confirm(`Ban ${name}? They'll be removed and can't rejoin.`) && run(`b${m.user_id}`, () => banFromCommunity(c.id, m.user_id), `${name} was banned`),
      });
    }
    return items;
  }

  return (
    <div className="pb-8">
      {isStaff && (
        <>
          <h3 className="px-4 pb-1 pt-4 text-sm font-bold uppercase tracking-wide text-dust">Join requests ({requests.length})</h3>
          {!requests.length && <p className="px-4 py-2 text-sm text-dust">No pending join requests.</p>}
          {requests.map((r) => {
            const uid = r.userId || r.user_id;
            return (
              <Person key={uid} user={requesters[uid]} fallback={r.displayName || r.display_name} sub={r.requestedAt ? `asked ${timeAgo(r.requestedAt)}` : null}>
                <button disabled={!!busy} onClick={() => run(`a${uid}`, () => approveJoinRequest(c, uid), "Approved")} className={`${btn} border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10`}><FiCheck /> Approve</button>
                <button disabled={!!busy} onClick={() => run(`r${uid}`, () => rejectJoinRequest(c, uid), "Declined")} className={`${btn} border-line text-mist hover:text-star`}><FiX /> Reject</button>
              </Person>
            );
          })}
        </>
      )}

      <h3 className="px-4 pb-1 pt-5 text-sm font-bold uppercase tracking-wide text-dust">Members ({active.length})</h3>
      {active.map((m) => {
        const items = actionsFor(m);
        return (
          <Person key={m.user_id} user={m.user} role={roleIn(c, m.user_id)} sub={`joined ${timeAgo(m.joined_at)}`}>
            {items.length > 0 && (
              <>
                <button disabled={!!busy} onClick={() => setMenu(menu === m.user_id ? null : m.user_id)} aria-label="Member actions"
                        className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700"><FiMoreVertical /></button>
                {menu === m.user_id && <Menu items={items} onClose={() => setMenu(null)} />}
              </>
            )}
          </Person>
        );
      })}

      {isStaff && banned.length > 0 && (
        <>
          <h3 className="px-4 pb-1 pt-6 text-sm font-bold uppercase tracking-wide text-dust">Banned ({banned.length})</h3>
          {banned.map((m) => (
            <Person key={m.user_id} user={m.user}>
              <button disabled={!!busy} onClick={() => run(`u${m.user_id}`, () => unbanFromCommunity(c.id, m.user_id), "Unbanned")} className={`${btn} border-line text-mist hover:text-star`}>Unban</button>
            </Person>
          ))}
        </>
      )}
    </div>
  );
}
