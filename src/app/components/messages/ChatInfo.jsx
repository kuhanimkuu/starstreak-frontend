import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FiBellOff, FiBell, FiCamera, FiCopy, FiEdit2, FiFileText, FiLink, FiLogOut, FiMoreVertical, FiShield, FiStar,
  FiTrash2, FiUserMinus, FiUserPlus, FiX,
} from "react-icons/fi";
import Avatar from "../Avatar";
import { Menu } from "../PostCard";
import { Dialog, PeoplePicker } from "./Bits";
import { useChatMedia } from "../../lib/chatMedia";
import { safeUrl } from "../../lib/media";
import { mainUrl } from "../../../lib/hosts";
import {
  addOrInviteMembers, cancelGroupInvite, createInviteLink, deleteConversationForEveryone, deleteConversationForMe,
  leaveGroup, mutualFollowIds, pendingInvites, removeGroupMember, revokeInviteLink, setConversationFlag, setGroupAdmin,
  setGroupPhoto, updateGroupInfo,
} from "../../lib/messaging";
import { useAppSession } from "../../AppSession";

function Thumb({ m }) {
  const src = useChatMedia(safeUrl(m.message_type === "video" ? m.thumbnail_url || m.media_url : m.media_url));
  const full = useChatMedia(safeUrl(m.media_url));
  return (
    <a href={full || undefined} target="_blank" rel="noopener noreferrer" className="relative block aspect-square overflow-hidden rounded-lg bg-night-700">
      {src && m.message_type === "image" && <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />}
      {src && m.message_type === "video" && (m.thumbnail_url ? <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" /> : <video src={src} preload="metadata" muted className="h-full w-full object-cover" />)}
      {m.message_type === "video" && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">▶ Video</span>}
    </a>
  );
}

function AddMembers({ conversation, onClose, onDone }) {
  const { me, notify } = useAppSession();
  const [picked, setPicked] = useState(new Map());
  const [mutuals, setMutuals] = useState(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => { mutualFollowIds(me.firebase_uid).then(setMutuals).catch(() => {}); }, [me]);
  const toggle = (u) => setPicked((cur) => {
    const next = new Map(cur);
    if (next.has(u.firebase_uid)) next.delete(u.firebase_uid); else next.set(u.firebase_uid, u);
    return next;
  });
  async function add() {
    setBusy(true);
    try {
      notify(await addOrInviteMembers({ me, conversation, userIds: [...picked.keys()] }));
      onDone();
      onClose();
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }
  return (
    <Dialog title="Add people" onClose={onClose}
            footer={<button onClick={add} disabled={busy || !picked.size} className="btn-flare w-full !py-2.5 text-sm disabled:opacity-50">{busy ? "Adding…" : `Add ${picked.size || ""}`}</button>}>
      <p className="px-4 pt-3 text-xs text-mist">People who follow each other with you are added straight away. Everyone else gets an invite they can accept.</p>
      <PeoplePicker selected={picked} onToggle={toggle} exclude={new Set(conversation.members.map((m) => m.user_id))} mutuals={mutuals} />
    </Dialog>
  );
}

/**
 * The chat's details (the app's ChatInfoScreen): people, shared media, mute,
 * pin, delete; for groups also the name, photo, members, admins, invites,
 * invite link and leaving.
 */
export default function ChatInfo({ conversation: c, messages, onClose, onChanged }) {
  const { me, myId, notify } = useAppSession();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(null);
  const [adding, setAdding] = useState(false);
  const [invites, setInvites] = useState([]);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.group_name || "");
  const [description, setDescription] = useState(c.group_description || "");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("media");
  const photoInput = useRef(null);
  const group = c.is_group_chat;
  const other = group ? null : c.others[0];
  const admins = new Set(c.group_admins || []);
  const isAdmin = (id) => admins.has(id) || c.group_creator_id === id;

  useEffect(() => {
    if (group && c.amAdmin) pendingInvites(c.id).then(setInvites).catch(() => {});
  }, [group, c.amAdmin, c.id]);

  async function act(fn, done) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (done) notify(done);
      onChanged();
    } catch (e) {
      notify(e.message || "Something went wrong. Try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  const flag = (f) => act(() => setConversationFlag(c.id, myId, f, !c.me?.[f]), null);

  async function saveDetails() {
    const n = name.trim();
    if (!n) { notify("Give the group a name", "error"); return; }
    if (n.length > 100) { notify("Group names are up to 100 characters", "error"); return; }
    await act(() => updateGroupInfo(c.id, { group_name: n, group_description: description.trim() }), "Group updated");
    setEditing(false);
  }

  async function copyInvite(code) {
    const link = mainUrl(`/invite/${code}`);
    try {
      await navigator.clipboard.writeText(link);
      notify("Invite link copied");
    } catch {
      window.prompt("Copy the invite link", link);
    }
  }

  const media = (messages || []).filter((m) => m.message_type === "image" || m.message_type === "video").slice().reverse();
  const files = (messages || []).filter((m) => m.message_type === "document" || m.message_type === "file").slice().reverse();
  const title = group ? c.group_name || "Group" : other?.display_name || "Chat";

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-line bg-night-900 lg:w-[340px] lg:border-l" aria-label="Chat details">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full hover:bg-night-700" aria-label="Close details"><FiX /></button>
        <h2 className="font-extrabold">{group ? "Group info" : "Chat info"}</h2>
      </div>

      <div className="flex flex-col items-center px-5 py-5 text-center">
        <div className="relative">
          <Avatar size="lg" src={group ? c.group_avatar : other?.avatar_url} name={title} />
          {group && c.amAdmin && (
            <>
              <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden
                     onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) act(() => setGroupPhoto(c.id, f), "Group photo updated"); }} />
              <button onClick={() => photoInput.current?.click()} disabled={busy} aria-label="Change group photo"
                      className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full border-2 border-night-900 bg-flare text-night-950"><FiCamera size={14} /></button>
            </>
          )}
        </div>
        {editing ? (
          <div className="mt-3 w-full space-y-2 text-left">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Group name"
                   className="w-full rounded-xl border border-night-600 bg-night-850 px-3 py-2 text-sm text-star focus:border-flare focus:outline-none" />
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} placeholder="Description (optional)"
                      className="w-full resize-none rounded-xl border border-night-600 bg-night-850 px-3 py-2 text-sm text-star focus:border-flare focus:outline-none" />
            <div className="flex gap-2">
              <button onClick={() => setEditing(false)} className="btn-ghost flex-1 !py-2 text-sm">Cancel</button>
              <button onClick={saveDetails} disabled={busy} className="btn-flare flex-1 !py-2 text-sm">Save</button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-3 flex items-center gap-2 text-xl font-extrabold">
              {title}
              {group && c.amAdmin && <button onClick={() => setEditing(true)} aria-label="Edit group" className="text-dust hover:text-star"><FiEdit2 size={15} /></button>}
            </p>
            {group ? <p className="text-sm text-dust">{c.members.length} members</p>
              : other?.username && <Link to={`/profile/${other.username}`} className="text-sm text-accent hover:underline">@{other.username}</Link>}
            {group && c.group_description && <p className="mt-2 whitespace-pre-wrap text-sm text-mist">{c.group_description}</p>}
          </>
        )}
      </div>

      <div className="border-y border-line py-1">
        <button onClick={() => flag("is_muted")} disabled={busy} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-night-850">
          {c.me?.is_muted ? <FiBell /> : <FiBellOff />} {c.me?.is_muted ? "Unmute notifications" : "Mute notifications"}
        </button>
        <button onClick={() => flag("is_pinned")} disabled={busy} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-night-850">
          <FiStar /> {c.me?.is_pinned ? "Unpin chat" : "Pin chat"}
        </button>
      </div>

      {group && (
        <section className="border-b border-line py-2">
          <div className="flex items-center justify-between px-5 py-1">
            <h3 className="text-sm font-bold text-mist">Members</h3>
            {c.amAdmin && <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 text-sm font-semibold text-flare"><FiUserPlus /> Add</button>}
          </div>
          {c.members.map((m) => {
            const mine = m.user_id === myId;
            const items = [];
            if (m.username) items.push({ icon: FiLink, label: "View profile", onClick: () => navigate(`/profile/${m.username}`) });
            if (c.amAdmin && !mine) {
              items.push(isAdmin(m.user_id)
                ? { icon: FiShield, label: "Remove as admin", onClick: () => act(() => setGroupAdmin(c, m.user_id, false), `${m.display_name || "They"} is no longer an admin`) }
                : { icon: FiShield, label: "Make admin", onClick: () => act(() => setGroupAdmin(c, m.user_id, true), `${m.display_name || "They"} is now an admin`) });
              items.push({
                icon: FiUserMinus, label: "Remove from group", danger: true,
                onClick: () => window.confirm(`Remove ${m.display_name || "them"} from the group?`) && act(() => removeGroupMember(c, m, me), `${m.display_name || "They"} has been removed`),
              });
            }
            return (
              <div key={m.user_id} className="relative flex items-center gap-3 px-5 py-2">
                <Avatar size="sm" src={m.avatar_url} name={m.display_name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-star">{mine ? "You" : m.display_name || "Starstreak user"}</p>
                  {m.username && <p className="truncate text-xs text-dust">@{m.username}</p>}
                </div>
                {isAdmin(m.user_id) && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold text-gold">Admin</span>}
                {items.length > 0 && !mine && (
                  <button onClick={() => setMenu(menu === m.user_id ? null : m.user_id)} aria-label="Member options" className="grid h-8 w-8 place-items-center rounded-full text-dust hover:bg-night-700 hover:text-star"><FiMoreVertical /></button>
                )}
                {menu === m.user_id && <div className="absolute right-4 top-2"><Menu items={items} onClose={() => setMenu(null)} /></div>}
              </div>
            );
          })}
          {c.amAdmin && invites.map((inv) => (
            <div key={inv.id} className="flex items-center gap-3 px-5 py-2 opacity-80">
              <Avatar size="sm" src={inv.avatar_url} name={inv.display_name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-star">{inv.display_name}</p>
                <p className="truncate text-xs text-dust">Invited · waiting for them to join</p>
              </div>
              <button onClick={() => act(async () => { await cancelGroupInvite(inv.id); setInvites((l) => l.filter((x) => x.id !== inv.id)); }, "Invite cancelled")}
                      className="rounded-full border border-line px-3 py-1 text-xs text-mist hover:text-star">Cancel</button>
            </div>
          ))}
          {c.amAdmin && (
            <div className="mx-5 mt-2 rounded-2xl border border-line bg-night-850 p-3">
              <p className="flex items-center gap-2 text-sm font-bold"><FiLink /> Invite link</p>
              {c.invite_link && (!c.invite_link_expires_at || new Date(c.invite_link_expires_at) > new Date()) ? (
                <>
                  <p className="mt-1 text-xs text-dust">Active{c.invite_link_expires_at ? ` until ${new Date(c.invite_link_expires_at).toLocaleDateString()}` : ""}</p>
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => copyInvite(c.invite_link)} className="btn-ghost flex-1 !py-1.5 text-xs"><FiCopy className="mr-1 inline" /> Copy link</button>
                    <button onClick={() => window.confirm("Revoke the invite link? Anyone with it will no longer be able to join.") && act(() => revokeInviteLink(c, myId), "Invite link revoked")}
                            className="rounded-full border border-red-500/40 px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10">Revoke</button>
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-1 text-xs text-dust">Make a link to invite new members (works for 7 days).</p>
                  <button onClick={() => act(async () => { const code = await createInviteLink(c, myId); await copyInvite(code); }, null)} disabled={busy}
                          className="btn-flare mt-2 w-full !py-1.5 text-xs">Make a link</button>
                </>
              )}
            </div>
          )}
        </section>
      )}

      <section className="border-b border-line py-2">
        <div className="flex gap-1 px-4 py-1">
          {[["media", `Media (${media.length})`], ["files", `Files (${files.length})`]].map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-full px-3 py-1 text-xs font-semibold ${tab === k ? "bg-flare text-night-950" : "text-mist hover:text-star"}`}>{label}</button>
          ))}
        </div>
        {tab === "media" ? (
          media.length ? <div className="grid grid-cols-3 gap-1 px-4 py-2">{media.slice(0, 30).map((m) => <Thumb key={m.id} m={m} />)}</div>
            : <p className="px-5 py-4 text-sm text-dust">No photos or videos in the loaded messages.</p>
        ) : (
          files.length ? files.slice(0, 30).map((m) => (
            <p key={m.id} className="flex items-center gap-2 truncate px-5 py-1.5 text-sm text-mist"><FiFileText className="shrink-0" /> {m.file_name || m.content || "File"}</p>
          )) : <p className="px-5 py-4 text-sm text-dust">No files in the loaded messages.</p>
        )}
      </section>

      <div className="py-2">
        {group ? (
          <button onClick={() => window.confirm("Leave the group? You will no longer receive messages and will need an invite to rejoin.")
                    && act(async () => { await leaveGroup(c, myId, me?.display_name); navigate("/messages"); }, "You have left the group")}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-red-400 hover:bg-night-850"><FiLogOut /> Leave group</button>
        ) : (
          <button onClick={() => window.confirm("Delete this chat for everyone? This can't be undone.")
                    && act(async () => { await deleteConversationForEveryone(c.id); navigate("/messages"); }, "Chat deleted")}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-red-400 hover:bg-night-850"><FiTrash2 /> Delete chat for everyone</button>
        )}
        <button onClick={() => window.confirm(group ? "Delete this chat for you? You stay in the group." : "Delete this chat for you? The other person keeps their copy.")
                  && act(async () => { await deleteConversationForMe(c.id); navigate("/messages"); }, "Chat deleted")}
                className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm text-red-400 hover:bg-night-850"><FiTrash2 /> Delete chat for me</button>
      </div>

      {adding && <AddMembers conversation={c} onClose={() => setAdding(false)} onDone={onChanged} />}
    </aside>
  );
}
