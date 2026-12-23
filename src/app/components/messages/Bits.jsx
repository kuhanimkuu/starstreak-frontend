import { useEffect, useState } from "react";
import { FiCheck, FiSearch, FiX } from "react-icons/fi";
import Avatar from "../Avatar";
import { Spinner } from "../Feed";
import { searchUsers } from "../../lib/api";
import { fetchConversations, sharedUnlock } from "../../lib/messaging";
import { useAppSession } from "../../AppSession";

/** A centred dialog (a sheet from the bottom on phones). Escape or a click outside closes it. */
export function Dialog({ title, onClose, children, footer, label }) {
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onMouseDown={onClose} role="dialog" aria-modal aria-label={label || title}>
      <div className="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-night-900 sm:max-w-md sm:rounded-3xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <h2 className="min-w-0 flex-1 truncate text-lg font-extrabold">{title}</h2>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-dust hover:bg-night-700 hover:text-star" aria-label="Close"><FiX /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="border-t border-line p-3">{footer}</div>}
      </div>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder, autoFocus = false }) {
  return (
    <label className="m-3 flex items-center gap-3 rounded-full border border-line bg-night-850 px-4 py-2.5 focus-within:border-flare">
      <FiSearch className="text-dust" />
      <input autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
             className="w-full bg-transparent text-sm text-star placeholder-dust focus:outline-none" />
    </label>
  );
}

export function PersonRow({ user, sub, right, onClick, selected = false }) {
  const name = user.display_name || user.username || "Starstreak user";
  return (
    <button onClick={onClick} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-night-800 ${selected ? "bg-flare/10" : ""}`}>
      <Avatar size="sm" src={user.avatar_url} name={name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold text-star">{name}</p>
        <p className="truncate text-sm text-dust">{sub ?? (user.username ? `@${user.username}` : "")}</p>
      </div>
      {right}
      {selected && <FiCheck className="shrink-0 text-flare" aria-label="Selected" />}
    </button>
  );
}

/** Search people and pick several (new group, add members). `mutuals` get "Added directly". */
export function PeoplePicker({ selected, onToggle, exclude = new Set(), mutuals = new Set() }) {
  const { myId } = useAppSession();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState([]);
  useEffect(() => {
    const t = setTimeout(() => searchUsers(q).then(setPeople).catch(() => setPeople([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  const shown = people.filter((u) => u.firebase_uid !== myId && !exclude.has(u.firebase_uid));
  return (
    <div>
      <SearchBox value={q} onChange={setQ} placeholder="Search people" autoFocus />
      {selected.size > 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-2">
          {[...selected.values()].map((u) => (
            <button key={u.firebase_uid} onClick={() => onToggle(u)} className="flex items-center gap-1 rounded-full bg-flare/15 px-2.5 py-1 text-xs font-semibold text-flare">
              {u.display_name || u.username} <FiX />
            </button>
          ))}
        </div>
      )}
      {shown.map((u) => (
        <PersonRow key={u.firebase_uid} user={u} selected={selected.has(u.firebase_uid)} onClick={() => onToggle(u)}
                   sub={`@${u.username}${mutuals.size ? (mutuals.has(u.firebase_uid) ? " · added directly" : " · gets an invite") : ""}`} />
      ))}
      {q && !shown.length && <p className="px-4 py-8 text-center text-sm text-dust">No one found.</p>}
      {!q && <p className="px-4 py-6 text-center text-sm text-dust">Search by name or @username.</p>}
    </div>
  );
}

/** Your chats, to pick one or more (forward a message, send a post). */
export function ChatPicker({ onPick, states = {} }) {
  const { myId } = useAppSession();
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let live = true;
    sharedUnlock(myId).then((keys) => fetchConversations(myId, keys)).then((l) => live && setList(l)).catch(() => live && setList([]));
    return () => { live = false; };
  }, [myId]);
  if (!list) return <Spinner />;
  const name = (c) => (c.is_group_chat ? c.group_name || "Group" : c.other_user_display_name || "Starstreak user");
  const shown = list.filter((c) => !q || name(c).toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div>
      <SearchBox value={q} onChange={setQ} placeholder="Search chats" autoFocus />
      {!list.length && <p className="px-4 py-8 text-center text-sm text-dust">No chats yet.</p>}
      {list.length > 0 && !shown.length && <p className="px-4 py-8 text-center text-sm text-dust">No chats match "{q.trim()}".</p>}
      {shown.map((c) => {
        const st = states[c.conversation_id];
        return (
          <div key={c.conversation_id} className="flex items-center gap-3 px-4 py-2.5">
            <Avatar size="sm" src={c.is_group_chat ? c.group_avatar : c.other_user_avatar_url} name={name(c)} />
            <p className="min-w-0 flex-1 truncate font-bold text-star">{name(c)}</p>
            <button disabled={st === "sending" || st === "sent"} onClick={() => onPick(c)}
                    className={`rounded-full px-4 py-1.5 text-sm font-semibold ${st === "sent" ? "bg-night-700 text-mist" : st === "failed" ? "bg-red-500/15 text-red-400" : "bg-flare text-night-950"} disabled:opacity-70`}>
              {st === "sending" ? "Sending…" : st === "sent" ? "Sent" : st === "failed" ? "Retry" : "Send"}
            </button>
          </div>
        );
      })}
    </div>
  );
}
