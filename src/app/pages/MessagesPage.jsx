import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  FiArrowLeft, FiCheck, FiChevronDown, FiChevronUp, FiCopy, FiCornerUpLeft, FiCornerUpRight, FiEdit, FiFile, FiImage,
  FiInbox, FiInfo, FiLock, FiMic, FiMoreHorizontal, FiPaperclip, FiSearch, FiSend, FiSmile, FiTrash2, FiUsers, FiX,
  FiBellOff, FiStar,
} from "react-icons/fi";
import { BsCheckAll } from "react-icons/bs";
import AppShell from "../AppShell";
import Avatar from "../components/Avatar";
import EmojiPicker from "../components/EmojiPicker";
import { Spinner } from "../components/Feed";
import MessageBody from "../components/messages/Bubble";
import { ChatPicker, Dialog, PeoplePicker, PersonRow, SearchBox } from "../components/messages/Bits";
import { GifPanel, StickerPanel, VoiceRecorder } from "../components/messages/Pickers";
import ChatInfo from "../components/messages/ChatInfo";
import Requests from "../components/messages/Requests";
import { supabase } from "../../lib/supabase";
import { searchUsers } from "../lib/api";
import { timeAgo } from "../lib/format";
import { DECRYPT_FAILED } from "../lib/e2e";
import {
  createGroup, decryptRows, deleteMessageForEveryone, deleteMessageForMe, fetchConversationInfo, fetchConversations,
  fetchMessage, fetchMessages, fetchReactions, forwardMessage, isBare, markRead, pickedConversation, mediaTypeOfBareUrl, mutualFollowIds, quoteLabel,
  react, requestCount, searchLoaded, sendFile, sendGif, sendSticker, sendText, sharedUnlock, startConversation, typeOfFile,
} from "../lib/messaging";
import { useAppSession } from "../AppSession";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUICK_REACTIONS = ["❤️", "😂", "👍", "😮", "😢", "🙏"];

function useKeys(myId) {
  const [keys, setKeys] = useState({ state: "loading" });
  useEffect(() => {
    if (!myId) return;
    let live = true;
    sharedUnlock(myId).then((k) => live && setKeys(k));
    return () => { live = false; };
  }, [myId]);
  return keys;
}

const isOnline = (u) => u?.last_active && Date.now() - new Date(u.last_active).getTime() < 3 * 60000;

function KeyBanner({ keys }) {
  if (keys.state === "ready" || keys.state === "loading") return null;
  return (
    <div className="flex gap-3 border-b border-line bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
      <FiLock className="mt-0.5 shrink-0" />
      <p>
        {keys.state === "no-backup"
          ? "Open Starstreak on your phone once to read your encrypted messages here. You can still send messages."
          : `${keys.message}. You can still send messages.`}
      </p>
    </div>
  );
}

// ── New chat / new group ─────────────────────────────────────────────────────
function NewChat({ onClose }) {
  const { me, notify } = useAppSession();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState([]);
  const [group, setGroup] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => searchUsers(q).then(setPeople).catch(() => setPeople([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  async function open(u) {
    if (busy) return;
    setBusy(true);
    try {
      const id = await startConversation(me, u);
      onClose();
      navigate(`/messages/${id}`);
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }
  if (group) return <NewGroup onClose={onClose} />;
  return (
    <Dialog title="New message" onClose={onClose}>
      <SearchBox value={q} onChange={setQ} placeholder="Search people" autoFocus />
      <button onClick={() => setGroup(true)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-night-800">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-flare/15 text-flare"><FiUsers /></span>
        <span className="font-bold text-star">New group</span>
      </button>
      {people.filter((u) => u.firebase_uid !== me?.firebase_uid).map((u) => (
        <PersonRow key={u.firebase_uid} user={u} onClick={() => open(u)} />
      ))}
      {q && !people.length && <p className="px-4 py-8 text-center text-sm text-dust">No one found.</p>}
    </Dialog>
  );
}

function NewGroup({ onClose }) {
  const { me, notify } = useAppSession();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState(new Map());
  const [mutuals, setMutuals] = useState(new Set());
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { mutualFollowIds(me.firebase_uid).then(setMutuals).catch(() => {}); }, [me]);
  const toggle = (u) => setPicked((cur) => {
    const next = new Map(cur);
    if (next.has(u.firebase_uid)) next.delete(u.firebase_uid); else next.set(u.firebase_uid, u);
    return next;
  });
  async function create() {
    if (!name.trim()) { notify("Please enter a group name", "error"); return; }
    setBusy(true);
    try {
      const r = await createGroup({ me, userIds: [...picked.keys()], name, description });
      notify(`Group created: ${r.summary}`);
      onClose();
      if (r.conversationId) navigate(`/messages/${r.conversationId}`);
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }
  return step === 0 ? (
    <Dialog title="New group" onClose={onClose}
            footer={<button onClick={() => setStep(1)} disabled={!picked.size} className="btn-flare w-full !py-2.5 text-sm disabled:opacity-50">Next{picked.size ? ` (${picked.size})` : ""}</button>}>
      <p className="px-4 pt-3 text-xs text-mist">People who follow each other with you are added straight away. Everyone else gets an invite they can accept.</p>
      <PeoplePicker selected={picked} onToggle={toggle} mutuals={mutuals} />
    </Dialog>
  ) : (
    <Dialog title="Name your group" onClose={onClose}
            footer={(
              <div className="flex gap-2">
                <button onClick={() => setStep(0)} className="btn-ghost flex-1 !py-2.5 text-sm">Back</button>
                <button onClick={create} disabled={busy || !name.trim()} className="btn-flare flex-1 !py-2.5 text-sm disabled:opacity-50">{busy ? "Creating…" : "Create group"}</button>
              </div>
            )}>
      <div className="space-y-3 p-4">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Group name"
               className="w-full rounded-xl border border-night-600 bg-night-850 px-4 py-2.5 text-star focus:border-flare focus:outline-none" />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} placeholder="Description (optional)"
                  className="w-full resize-none rounded-xl border border-night-600 bg-night-850 px-4 py-2.5 text-star focus:border-flare focus:outline-none" />
        <p className="text-sm text-mist">{picked.size} {picked.size === 1 ? "person" : "people"}: {[...picked.values()].map((u) => u.display_name || u.username).join(", ")}</p>
      </div>
    </Dialog>
  );
}

// ── Conversation list ────────────────────────────────────────────────────────
function ConversationList({ keys, activeId, onNew, requests }) {
  const { myId, notify } = useAppSession();
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");

  const load = useCallback(() => {
    if (keys.state === "loading") return;
    fetchConversations(myId, keys).then(setList).catch((e) => { setList((l) => l || []); notify(e.message, "error"); });
  }, [myId, keys, notify]);

  useEffect(() => { load(); }, [load, activeId]);

  // Any message you can see arriving (RLS limits Realtime to your chats) → refresh.
  useEffect(() => {
    let t;
    const later = () => { clearTimeout(t); t = setTimeout(load, 400); };
    const channel = supabase
      .channel(`web-dm-list:${myId}:${Date.now()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversation_participants", filter: `user_id=eq.${myId}` }, later)
      .subscribe();
    const poll = setInterval(load, 30000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearTimeout(t); clearInterval(poll); supabase.removeChannel(channel); document.removeEventListener("visibilitychange", onVisible); };
  }, [myId, load]);

  const name = (c) => (c.is_group_chat ? c.group_name || "Group" : c.other_user_display_name || "Starstreak user");
  const shown = (list || [])
    .filter((c) => !q || name(c).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (b.is_pinned - a.is_pinned) || new Date(b.last_message_created_at || b.updated_at) - new Date(a.last_message_created_at || a.updated_at));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-3">
        <h1 className="text-xl font-extrabold">Messages</h1>
        <div className="flex items-center gap-1">
          <Link to="/messages/requests" className="relative grid h-9 w-9 place-items-center rounded-full text-star hover:bg-night-700" aria-label="Requests" title="Requests">
            <FiInbox />
            {requests > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-flare px-1 text-[10px] font-bold text-night-950">{requests}</span>}
          </Link>
          <button onClick={onNew} className="grid h-9 w-9 place-items-center rounded-full text-star hover:bg-night-700" aria-label="New message" title="New message">
            <FiEdit />
          </button>
        </div>
      </div>
      <label className="mx-4 mb-2 flex items-center gap-3 rounded-full border border-line bg-night-850 px-4 py-2 focus-within:border-flare">
        <FiSearch className="text-dust" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" className="w-full bg-transparent text-sm text-star placeholder-dust focus:outline-none" />
      </label>
      <KeyBanner keys={keys} />
      <div className="flex-1 overflow-y-auto">
        {!list && <Spinner />}
        {list?.length === 0 && (
          <div className="px-8 py-14 text-center">
            <p className="text-xl font-extrabold">No chats yet</p>
            <p className="mt-2 text-sm text-mist">Messages between two people are encrypted.</p>
            <button onClick={onNew} className="btn-flare mt-5 !py-2.5 text-sm">Start a chat</button>
          </div>
        )}
        {list?.length > 0 && !shown.length && <p className="px-4 py-8 text-center text-sm text-dust">No chats match "{q.trim()}".</p>}
        {shown.map((c) => {
          const avatar = c.is_group_chat ? c.group_avatar : c.other_user_avatar_url;
          const mine = c.last_message_sender_id === myId;
          const preview = c.preview === DECRYPT_FAILED ? "🔒 Encrypted message" : c.preview || "";
          return (
            <Link key={c.conversation_id} to={`/messages/${c.conversation_id}`}
                  className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-night-850 ${activeId === c.conversation_id ? "bg-night-800" : ""}`}>
              <Avatar src={avatar} name={name(c)} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="min-w-0 flex-1 truncate font-bold text-star">{name(c)}</p>
                  {c.is_pinned && <FiStar className="shrink-0 text-xs text-gold" aria-label="Pinned" />}
                  {c.is_muted && <FiBellOff className="shrink-0 text-xs text-dust" aria-label="Muted" />}
                  <span className="shrink-0 text-xs text-dust">{timeAgo(c.last_message_created_at || c.updated_at)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <p className={`min-w-0 flex-1 truncate text-sm ${c.unread_count > 0 ? "font-semibold text-star" : "text-dust"}`}>
                    {mine && preview && "You: "}{preview}
                  </p>
                  {c.unread_count > 0 && (
                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-flare px-1.5 text-[11px] font-bold text-night-950">{c.unread_count}</span>
                  )}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

// ── Chat ─────────────────────────────────────────────────────────────────────
function Ticks({ m }) {
  if (m.is_read) return <BsCheckAll className="text-[15px] text-sky-300" aria-label="Read" />;
  if (m.is_delivered) return <BsCheckAll className="text-[15px] text-white/70" aria-label="Delivered" />;
  return <FiCheck className="text-[13px] text-white/70" aria-label="Sent" />;
}

function DeleteDialog({ m, mine, onClose, onDelete }) {
  return (
    <Dialog title="Delete message?" onClose={onClose}>
      <p className="px-5 pt-4 text-sm text-mist">{mine ? "Delete it just for you, or for everyone in this chat?" : "This removes it from your chat only."}</p>
      <div className="flex flex-col gap-2 p-4">
        <button onClick={() => onDelete(m, false)} className="rounded-full border border-red-500/40 py-2.5 text-sm font-semibold text-red-400 hover:bg-red-500/10">Delete for me</button>
        {mine && <button onClick={() => onDelete(m, true)} className="rounded-full bg-red-500/90 py-2.5 text-sm font-semibold text-white hover:bg-red-500">Delete for everyone</button>}
        <button onClick={onClose} className="py-2 text-sm text-mist hover:text-star">Cancel</button>
      </div>
    </Dialog>
  );
}

function ForwardDialog({ m, onClose }) {
  const { me, myId } = useAppSession();
  const [states, setStates] = useState({});
  async function pick(c) {
    setStates((s) => ({ ...s, [c.conversation_id]: "sending" }));
    try {
      await forwardMessage({ conversation: pickedConversation(c), me, myId }, m);
      setStates((s) => ({ ...s, [c.conversation_id]: "sent" }));
    } catch {
      setStates((s) => ({ ...s, [c.conversation_id]: "failed" }));
    }
  }
  const anySent = Object.values(states).includes("sent");
  return (
    <Dialog title="Forward to" onClose={onClose}
            footer={<button onClick={onClose} className="btn-ghost w-full !py-2 text-sm">{anySent ? "Done" : "Cancel"}</button>}>
      <ChatPicker onPick={pick} states={states} />
    </Dialog>
  );
}

/** A message's actions, opening beside it (`left`: px from its buttons, kept inside the chat). */
function MessageMenu({ items, left, down, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const away = (e) => !ref.current?.contains(e.target) && onClose();
    const esc = (e) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  return (
    <div ref={ref} role="menu" style={{ left }} className={`absolute ${down ? "top-8" : "bottom-8"} z-30 w-56 overflow-hidden rounded-2xl border border-line bg-night-800 py-1 shadow-night`}>
      {items.map(({ icon: Icon, label, onClick, danger }) => (
        <button key={label} role="menuitem" onClick={() => { onClose(); onClick(); }}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-night-700 ${danger ? "text-red-400" : "text-star"}`}>
          <Icon className="shrink-0" /> {label}
        </button>
      ))}
    </div>
  );
}

/** What "Copy" puts on the clipboard (text, or a shared link's address). */
function copyable(m) {
  if (m.message_type === "externalContent") return m.external_content_url || null;
  if ((m.message_type === "text" || m.message_type === "link") && m.text !== DECRYPT_FAILED && !mediaTypeOfBareUrl(m.text)) return m.text?.trim() ? m.text : null;
  return null;
}

function Chat({ conversationId, keys }) {
  const { myId, me, notify } = useAppSession();
  const [info, setInfo] = useState(undefined);
  const [messages, setMessages] = useState(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [reactions, setReactions] = useState({});
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [pending, setPending] = useState([]); // { key, label }
  const [typing, setTyping] = useState(false);
  const [picker, setPicker] = useState(null); // { id, down }
  const [menu, setMenu] = useState(null); // { id, down }
  const [panel, setPanel] = useState(null); // "gif" | "sticker" | "emoji" | "attach"
  const [recording, setRecording] = useState(false);
  const [blocked, setBlocked] = useState("none");
  const [showInfo, setShowInfo] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [forwarding, setForwarding] = useState(null);
  const [search, setSearch] = useState(null); // null = closed
  const [hit, setHit] = useState(0);
  const [flash, setFlash] = useState(null);
  const scroller = useRef(null);
  const typingChannel = useRef(null);
  const typingSent = useRef(0);
  const mediaInput = useRef(null);
  const fileInput = useRef(null);
  const textBox = useRef(null);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  // What you typed, for your own encrypted messages this browser can't open.
  const sentText = useRef(new Map());

  const other = info?.is_group_chat ? null : info?.others?.[0];
  const title = info ? (info.is_group_chat ? info.group_name || "Group" : other?.display_name || "Chat") : "Chat";
  const sendArgs = { conversation: info, me, myId };

  const scrollDown = useCallback((smooth) => {
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: smooth ? "smooth" : "auto" }));
  }, []);

  const withSent = useCallback((m) => (m.text === DECRYPT_FAILED && sentText.current.has(m.id) ? { ...m, text: sentText.current.get(m.id) } : m), []);

  const loadInfo = useCallback(async () => {
    const i = await fetchConversationInfo(conversationId, myId);
    setInfo(i);
    return i;
  }, [conversationId, myId]);

  // Load the chat once the key state is known.
  useEffect(() => {
    if (keys.state === "loading") return;
    let live = true;
    setInfo(undefined);
    setMessages(null);
    (async () => {
      const i = await fetchConversationInfo(conversationId, myId);
      if (!live) return;
      setInfo(i);
      if (!i) return;
      const { list, full } = await fetchMessages(conversationId, myId, keys);
      if (!live) return;
      setMessages(list);
      setHasOlder(full);
      setReactions(await fetchReactions(list.map((m) => m.id)));
      scrollDown(false);
      markRead(conversationId, myId).catch(() => {});
      if (!i.is_group_chat && i.others[0]) {
        supabase.rpc("users_block_status", { other_id: i.others[0].user_id }).then(({ data }) => live && setBlocked(data || "none"));
      }
    })().catch((e) => { if (live) { setInfo(null); notify(e.message, "error"); } });
    return () => { live = false; };
  }, [conversationId, myId, keys, notify, scrollDown]);

  const addMessage = useCallback((m) => {
    setMessages((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, m] : cur));
  }, []);

  // Live: new / changed messages, reactions, typing.
  const infoLoaded = !!info;
  useEffect(() => {
    if (!infoLoaded) return;
    const stamp = Date.now();
    const msgs = supabase
      .channel(`web-dm:${conversationId}:${stamp}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, async ({ new: row }) => {
        const [m] = await decryptRows([row], keysRef.current, myId);
        if ((m.deleted_for || []).includes(myId)) return;
        addMessage(withSent(m));
        scrollDown(true);
        if (m.sender_id !== myId) {
          setTyping(false);
          if (document.visibilityState === "visible") markRead(conversationId, myId).catch(() => {});
        }
        if (m.sender_id === "system") loadInfo().catch(() => {});
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, ({ new: row }) => {
        if ((row.deleted_for || []).includes(myId)) {
          setMessages((cur) => cur?.filter((x) => x.id !== row.id));
          return;
        }
        setMessages((cur) => cur?.map((x) => (x.id === row.id ? { ...x, is_read: row.is_read, is_delivered: row.is_delivered } : x)));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, ({ old }) => {
        setMessages((cur) => cur?.filter((x) => x.id !== old.id));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, () => {
        setMessages((cur) => {
          if (cur) fetchReactions(cur.map((m) => m.id)).then(setReactions);
          return cur;
        });
      })
      .subscribe();

    const t = supabase
      .channel(`typing:${conversationId}`)
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.user_id && payload.user_id !== myId) setTyping(!!payload.is_typing);
      })
      .subscribe();
    typingChannel.current = t;

    // Back to the tab: catch up on anything missed, and mark it read.
    const onVisible = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { list } = await fetchMessages(conversationId, myId, keysRef.current);
        setMessages((cur) => {
          if (!cur) return cur;
          const known = new Set(cur.map((m) => m.id));
          const fresh = list.filter((m) => !known.has(m.id)).map(withSent);
          return fresh.length ? [...cur, ...fresh].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) : cur;
        });
        markRead(conversationId, myId).catch(() => {});
      } catch { /* offline: try again next time */ }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      supabase.removeChannel(msgs);
      supabase.removeChannel(t);
      typingChannel.current = null;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [infoLoaded, conversationId, myId, scrollDown, addMessage, withSent, loadInfo]);

  // Typing indicator auto-clears 4s after the last event (as in the app).
  useEffect(() => {
    if (!typing) return;
    const t = setTimeout(() => setTyping(false), 4000);
    return () => clearTimeout(t);
  }, [typing]);

  function onType(v) {
    setText(v);
    const now = Date.now();
    if (typingChannel.current && v && now - typingSent.current > 2000) {
      typingSent.current = now;
      typingChannel.current.send({ type: "broadcast", event: "typing", payload: { user_id: myId, is_typing: true } });
    }
  }

  /** Send something; shows "Sending…" until it's saved, then the real message. */
  async function deliver(label, fn, { restoreText } = {}) {
    const key = crypto.randomUUID();
    setPending((p) => [...p, { key, label }]);
    scrollDown(true);
    try {
      const id = await fn();
      if (id) {
        const m = await fetchMessage(id, myId, keysRef.current);
        if (m) {
          const shown = withSent(m);
          setMessages((cur) => (!cur ? cur : cur.some((x) => x.id === id) ? cur.map((x) => (x.id === id ? shown : x)) : [...cur, shown]));
          scrollDown(true);
        }
      }
      return true;
    } catch (e) {
      notify(e.message || "Couldn't send. Try again.", "error");
      if (restoreText) setText((cur) => cur || restoreText);
      return false;
    } finally {
      setPending((p) => p.filter((x) => x.key !== key));
    }
  }

  function sendTyped() {
    const body = text.trim();
    if (!body) return;
    const reply = replyTo;
    setText("");
    setReplyTo(null);
    setPanel(null);
    typingChannel.current?.send({ type: "broadcast", event: "typing", payload: { user_id: myId, is_typing: false } });
    deliver(body.length > 60 ? `${body.slice(0, 60)}…` : body, async () => {
      const id = await sendText({ ...sendArgs, replyTo: reply }, body);
      sentText.current.set(id, body);
      return id;
    }, { restoreText: body });
    textBox.current?.focus();
  }

  function sendFiles(files) {
    const reply = replyTo;
    setReplyTo(null);
    setPanel(null);
    [...files].forEach((f, i) => {
      const type = typeOfFile(f);
      const label = { image: "📷 Photo", video: "🎥 Video", audio: "🎵 Audio", document: "📄 Document" }[type] || `📎 ${f.name}`;
      deliver(label, () => sendFile({ ...sendArgs, replyTo: i === 0 ? reply : null }, f, { type }));
    });
  }

  function sendVoice(file, seconds, waveform) {
    setRecording(false);
    const reply = replyTo;
    setReplyTo(null);
    deliver("🎤 Voice message", () => sendFile({ ...sendArgs, replyTo: reply }, file, { type: "voice", duration: seconds, waveform }));
  }

  function sendPicked(kind, url) {
    const reply = replyTo;
    setReplyTo(null);
    setPanel(null);
    deliver(kind === "gif" ? "🎬 GIF" : "🎨 Sticker", () => (kind === "gif" ? sendGif : sendSticker)({ ...sendArgs, replyTo: reply }, url));
  }

  async function loadOlder() {
    if (!messages?.length) return [];
    const box = scroller.current;
    const before = box ? box.scrollHeight - box.scrollTop : 0;
    const { list, full } = await fetchMessages(conversationId, myId, keys, messages[0].created_at);
    setHasOlder(full);
    setMessages((cur) => [...list.map(withSent), ...cur]);
    fetchReactions(list.map((m) => m.id)).then((r) => setReactions((cur) => ({ ...cur, ...r })));
    requestAnimationFrame(() => { if (box) box.scrollTop = box.scrollHeight - before; });
    return list;
  }

  /** Scroll to a message (loading older pages if needed) and highlight it. */
  async function jumpTo(id) {
    let found = messages?.some((m) => m.id === id);
    let loaded = messages || [];
    for (let i = 0; !found && i < 10 && loaded.length; i++) {
      const { list, full } = await fetchMessages(conversationId, myId, keys, loaded[0].created_at);
      if (!list.length) break;
      loaded = [...list.map(withSent), ...loaded];
      found = list.some((m) => m.id === id);
      if (!full) break;
    }
    if (loaded !== messages) {
      setMessages(loaded);
      fetchReactions(loaded.map((m) => m.id)).then(setReactions);
    }
    if (!found) { notify("That message isn't available any more."); return; }
    setTimeout(() => {
      document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlash(id);
      setTimeout(() => setFlash((f) => (f === id ? null : f)), 1200);
    }, 50);
  }

  async function onReact(m, emoji) {
    setPicker(null);
    const mineNow = Object.entries(reactions[m.id] || {}).find(([, users]) => users.includes(myId))?.[0];
    try {
      await react(m.id, myId, emoji, mineNow);
      setReactions(await fetchReactions(messages.map((x) => x.id)));
    } catch (e) {
      notify(e.message, "error");
    }
  }

  async function onDelete(m, everyone) {
    setDeleting(null);
    const before = messages;
    setMessages((cur) => cur.filter((x) => x.id !== m.id));
    try {
      await (everyone ? deleteMessageForEveryone(m) : deleteMessageForMe(m, myId));
    } catch {
      setMessages(before);
      notify("Couldn't delete the message. Try again.", "error");
    }
  }

  async function copy(m) {
    try {
      await navigator.clipboard.writeText(copyable(m));
      notify("Copied");
    } catch {
      notify("Couldn't copy", "error");
    }
  }

  // Menus open downwards when there isn't room above (messages near the top).
  const opensDown = (e) => e.currentTarget.getBoundingClientRect().top - (scroller.current?.getBoundingClientRect().top ?? 0) < 300;
  // Both popups are about 14rem wide; the chat area cuts off anything past its
  // edges, so start from the wanted side and shift until it fits.
  const popupLeft = (e, alignRight) => {
    const width = 14.25 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const buttons = e.currentTarget.parentElement.getBoundingClientRect();
    const area = scroller.current.getBoundingClientRect();
    const wanted = alignRight ? buttons.right - width : buttons.left;
    return Math.max(area.left + 8, Math.min(wanted, area.left + scroller.current.clientWidth - width - 8)) - buttons.left;
  };

  const matches = search ? searchLoaded(messages || [], search) : [];
  useEffect(() => { setHit(0); }, [search]);
  useEffect(() => {
    const m = matches[matches.length - 1 - hit];
    if (m) document.getElementById(`msg-${m.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hit, search, matches.length]);

  if (info === undefined || (info && !messages)) return <div className="flex flex-1 items-center justify-center"><Spinner /></div>;
  if (info === null) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
        <p className="text-xl font-extrabold">Chat not available</p>
        <p className="mt-1 text-sm text-mist">It may have been deleted, or you're no longer in it.</p>
        <Link to="/messages" className="btn-ghost mt-5 !py-2 text-sm">Back to messages</Link>
      </div>
    );
  }

  const byId = Object.fromEntries(messages.map((m) => [m.id, m]));
  const quoteOf = (m) => {
    const original = byId[m.reply_to_message_id];
    if (original && original.text && original.text !== DECRYPT_FAILED) return quoteLabel(original.message_type, original.text);
    return quoteLabel(m.reply_to_type, m.reply_to_content || "");
  };
  const matchIds = new Set(matches.map((m) => m.id));
  const current = matches[matches.length - 1 - hit]?.id;

  let lastDay = "";
  return (
    <div className="flex min-h-0 flex-1">
      <div className={`min-h-0 min-w-0 flex-1 flex-col ${showInfo ? "hidden lg:flex" : "flex"}`}>
        {/* Header */}
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Link to="/messages" className="grid h-9 w-9 place-items-center rounded-full hover:bg-night-700 md:hidden" aria-label="Back"><FiArrowLeft size={20} /></Link>
          <button onClick={() => setShowInfo(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <Avatar size="sm" src={info.is_group_chat ? info.group_avatar : other?.avatar_url} name={title} className={typing ? "ring-2 ring-purple-400/70" : ""} />
            <div className="min-w-0">
              <p className="truncate font-bold text-star">{title}</p>
              <p className={`truncate text-xs ${typing ? "italic text-purple-300" : !info.is_group_chat && isOnline(other) ? "text-emerald-400" : "text-dust"}`}>
                {info.is_group_chat
                  ? (typing ? "someone is typing…" : `${info.members.length} members`)
                  : typing ? "typing…" : isOnline(other) ? "online" : other?.username ? `@${other.username}` : "🔒 Encrypted"}
              </p>
            </div>
          </button>
          <button onClick={() => setSearch(search === null ? "" : null)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-night-700" aria-label="Search in chat" title="Search"><FiSearch /></button>
          <button onClick={() => setShowInfo((v) => !v)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-night-700" aria-label="Chat details" title="Details"><FiInfo /></button>
        </div>
        {search !== null && (
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search this chat"
                   onKeyDown={(e) => { if (e.key === "Enter") setHit((h) => (matches.length ? (h + 1) % matches.length : 0)); if (e.key === "Escape") setSearch(null); }}
                   className="min-w-0 flex-1 rounded-full border border-line bg-night-850 px-4 py-1.5 text-sm text-star placeholder-dust focus:border-flare focus:outline-none" />
            <span className="shrink-0 text-xs text-dust">{search.trim() ? (matches.length ? `${hit + 1} of ${matches.length}` : "No results") : ""}</span>
            <button disabled={!matches.length} onClick={() => setHit((h) => (h + 1) % matches.length)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-night-700 disabled:opacity-40" aria-label="Older match"><FiChevronUp /></button>
            <button disabled={!matches.length} onClick={() => setHit((h) => (h - 1 + matches.length) % matches.length)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-night-700 disabled:opacity-40" aria-label="Newer match"><FiChevronDown /></button>
            <button onClick={() => setSearch(null)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-night-700" aria-label="Close search"><FiX /></button>
          </div>
        )}
        <KeyBanner keys={keys} />

        {/* Messages */}
        <div ref={scroller} className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          {hasOlder && (
            <button onClick={() => loadOlder().catch((e) => notify(e.message, "error"))} className="mx-auto block rounded-full px-4 py-1.5 text-xs font-semibold text-accent hover:bg-night-800">Load older messages</button>
          )}
          {!messages.length && !pending.length && (
            <p className="py-10 text-center text-sm text-dust">
              {info.is_group_chat ? "Say hi to the group 👋" : "🔒 Messages between the two of you are encrypted. Say hi 👋"}
            </p>
          )}
          {messages.map((m) => {
            const day = new Date(m.created_at).toDateString();
            const showDay = day !== lastDay;
            lastDay = day;
            const dayLine = showDay && (
              <p className="my-3 text-center text-xs font-semibold text-dust">
                {new Date(m.created_at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
              </p>
            );
            if (m.sender_id === "system") {
              return (
                <div key={m.id} id={`msg-${m.id}`}>
                  {dayLine}
                  <p className="mx-auto my-2 w-fit max-w-[85%] rounded-full bg-night-800 px-3 py-1 text-center text-xs text-mist">{m.content}</p>
                </div>
              );
            }
            const mine = m.sender_id === myId;
            const rx = reactions[m.id] || {};
            const myReaction = Object.entries(rx).find(([, users]) => users.includes(myId))?.[0];
            const bare = isBare(m) && !m.reply_to_message_id;
            const items = [
              { icon: FiCornerUpLeft, label: "Reply", onClick: () => { setReplyTo(m); textBox.current?.focus(); } },
              ...(copyable(m) ? [{ icon: FiCopy, label: m.message_type === "externalContent" ? "Copy link" : "Copy", onClick: () => copy(m) }] : []),
              { icon: FiCornerUpRight, label: "Forward", onClick: () => setForwarding(m) },
              ...(myReaction ? [{ icon: FiX, label: `Remove reaction ${myReaction}`, onClick: () => onReact(m, myReaction) }] : []),
              { icon: FiTrash2, label: "Delete message", danger: true, onClick: () => setDeleting(m) },
            ];
            return (
              <div key={m.id} id={`msg-${m.id}`}>
                {dayLine}
                <div className={`group flex items-end gap-2 rounded-xl transition-colors ${mine ? "justify-end" : "justify-start"} ${flash === m.id ? "bg-flare/15" : ""} ${current === m.id ? "bg-amber-500/15" : matchIds.has(m.id) ? "bg-amber-500/5" : ""}`}>
                  {!mine && info.is_group_chat && <Avatar size="xs" src={m.sender_avatar_url} name={m.sender_name} />}
                  <div className={`relative max-w-[78%] ${mine ? "order-2" : ""}`}>
                    <div className={bare ? "" : `rounded-2xl px-3.5 py-2 text-[15px] ${mine ? "bg-flare-deep text-white" : "bg-night-700 text-star"}`}>
                      {!mine && info.is_group_chat && <p className="mb-0.5 text-xs font-bold text-accent">{m.sender_name}</p>}
                      {m.reply_to_message_id && (
                        <button onClick={() => jumpTo(m.reply_to_message_id)}
                                className={`mb-1.5 block w-full rounded-lg border-l-2 px-2 py-1 text-left text-xs ${mine ? "border-white/60 bg-white/10" : "border-flare bg-night-800"}`}>
                          <span className="block font-bold">{m.reply_to_sender_name || "Message"}</span>
                          <span className="line-clamp-2 opacity-80">{quoteOf(m)}</span>
                        </button>
                      )}
                      <MessageBody m={m} mine={mine} />
                      <div className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${bare ? "text-dust" : mine ? "text-white/70" : "text-dust"}`}>
                        {m.is_edited && <span>edited ·</span>}
                        {new Date(m.created_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                        {mine && !bare && <Ticks m={m} />}
                      </div>
                    </div>
                    {Object.keys(rx).length > 0 && (
                      <div className={`-mt-1.5 flex gap-1 ${mine ? "justify-end" : "justify-start"}`}>
                        {Object.entries(rx).map(([emoji, users]) => (
                          <button key={emoji} onClick={() => onReact(m, emoji)}
                                  className={`rounded-full border px-1.5 text-xs ${users.includes(myId) ? "border-flare/60 bg-flare/15" : "border-line bg-night-800"}`}>
                            {emoji}{users.length > 1 ? ` ${users.length}` : ""}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* Hover actions */}
                  <div className={`relative flex opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100 ${mine ? "order-1" : ""}`}>
                    <button onClick={(e) => setPicker(picker?.id === m.id ? null : { id: m.id, down: opensDown(e), left: popupLeft(e, mine) })} className="grid h-7 w-7 place-items-center rounded-full text-dust hover:bg-night-700 hover:text-star" aria-label="React"><FiSmile /></button>
                    <button onClick={() => { setReplyTo(m); textBox.current?.focus(); }} className="grid h-7 w-7 place-items-center rounded-full text-dust hover:bg-night-700 hover:text-star max-sm:hidden" aria-label="Reply"><FiCornerUpLeft /></button>
                    <button onClick={(e) => setMenu(menu?.id === m.id ? null : { id: m.id, down: opensDown(e), left: popupLeft(e, false) })} className="grid h-7 w-7 place-items-center rounded-full text-dust hover:bg-night-700 hover:text-star" aria-label="More"><FiMoreHorizontal /></button>
                    {picker?.id === m.id && (
                      <div style={{ left: picker.left }} className={`absolute ${picker.down ? "top-8" : "bottom-8"} z-20 flex gap-1 rounded-full border border-line bg-night-800 p-1.5 shadow-night`}>
                        {QUICK_REACTIONS.map((e) => (
                          <button key={e} onClick={() => onReact(m, e)} className={`grid h-8 w-8 place-items-center rounded-full text-lg hover:bg-night-700 ${myReaction === e ? "bg-flare/20" : ""}`}>{e}</button>
                        ))}
                      </div>
                    )}
                    {menu?.id === m.id && <MessageMenu items={items} left={menu.left} down={menu.down} onClose={() => setMenu(null)} />}
                  </div>
                </div>
              </div>
            );
          })}
          {pending.map((p) => (
            <div key={p.key} className="flex justify-end">
              <div className="max-w-[78%] rounded-2xl bg-flare-deep/60 px-3.5 py-2 text-[15px] text-white/90">
                <p className="truncate">{p.label}</p>
                <p className="mt-0.5 text-right text-[11px] text-white/70">Sending…</p>
              </div>
            </div>
          ))}
        </div>

        {/* Composer */}
        {blocked !== "none" ? (
          <p className="border-t border-line px-4 py-4 text-center text-sm text-dust">
            {blocked === "blocked_by_me" ? "You blocked this person. Unblock them from their profile to message them." : "You can't reply to this conversation."}
          </p>
        ) : (
          <div className="border-t border-line p-2.5"
               onDragOver={(e) => e.preventDefault()}
               onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files?.length) sendFiles(e.dataTransfer.files); }}>
            {replyTo && (
              <div className="mb-2 flex items-center gap-2 rounded-xl border-l-2 border-flare bg-night-800 px-3 py-1.5 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-star">Replying to {replyTo.sender_id === myId ? "yourself" : replyTo.sender_name}</p>
                  <p className="truncate text-mist">{quoteLabel(replyTo.message_type, replyTo.text === DECRYPT_FAILED ? "🔒 Encrypted message" : replyTo.text || "")}</p>
                </div>
                <button onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="text-dust hover:text-star"><FiX /></button>
              </div>
            )}
            {panel === "gif" && <div className="mb-2 rounded-2xl border border-line bg-night-850 py-2"><GifPanel onPick={(url) => sendPicked("gif", url)} /></div>}
            {panel === "sticker" && <div className="mb-2 rounded-2xl border border-line bg-night-850 py-2"><StickerPanel onPick={(url) => sendPicked("sticker", url)} /></div>}
            {panel === "attach" && (
              <div className="mb-2 flex gap-2">
                <button onClick={() => mediaInput.current?.click()} className="flex items-center gap-2 rounded-full border border-line bg-night-850 px-4 py-2 text-sm text-star hover:border-flare"><FiImage className="text-flare" /> Photo or video</button>
                <button onClick={() => fileInput.current?.click()} className="flex items-center gap-2 rounded-full border border-line bg-night-850 px-4 py-2 text-sm text-star hover:border-flare"><FiFile className="text-flare" /> File</button>
                <button onClick={() => setPanel("sticker")} className="flex items-center gap-2 rounded-full border border-line bg-night-850 px-4 py-2 text-sm text-star hover:border-flare sm:hidden">🎨 Sticker</button>
              </div>
            )}
            {panel === "emoji" && <EmojiPicker title="Add an emoji" onClose={() => setPanel(null)} onPick={(e) => { setText((t) => t + e); setPanel(null); textBox.current?.focus(); }} />}
            <input ref={mediaInput} type="file" multiple accept="image/*,video/*" hidden onChange={(e) => { const f = e.target.files; if (f?.length) sendFiles(f); e.target.value = ""; }} />
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => { const f = e.target.files; if (f?.length) sendFiles(f); e.target.value = ""; }} />
            {recording ? (
              <VoiceRecorder onDone={sendVoice} onCancel={() => setRecording(false)} onError={(msg) => { setRecording(false); notify(msg, "error"); }} />
            ) : (
              <div className="flex items-end gap-1">
                <button onClick={() => setPanel(panel === "attach" ? null : "attach")} className={`grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-flare/10 ${panel === "attach" ? "text-star" : "text-flare"}`} aria-label="Attach" title="Photo, video or file"><FiPaperclip /></button>
                <button onClick={() => setPanel(panel === "gif" ? null : "gif")} className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-extrabold hover:bg-flare/10 ${panel === "gif" ? "text-star" : "text-flare"}`} aria-label="GIF" title="GIF">GIF</button>
                <button onClick={() => setPanel(panel === "sticker" ? null : "sticker")} className={`grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-flare/10 max-sm:hidden ${panel === "sticker" ? "text-star" : "text-flare"}`} aria-label="Stickers" title="Stickers">🎨</button>
                <div className="relative flex min-w-0 flex-1 items-end">
                  <textarea ref={textBox} value={text} onChange={(e) => onType(e.target.value)} rows={1} maxLength={10000}
                            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendTyped(); } }}
                            onPaste={(e) => { const f = e.clipboardData?.files; if (f?.length) { e.preventDefault(); sendFiles(f); } }}
                            placeholder={info.is_group_chat ? "Message the group" : "Message"}
                            className="max-h-36 min-h-[40px] w-full resize-none rounded-2xl border border-night-600 bg-night-850 py-2.5 pl-4 pr-10 text-[15px] text-star placeholder-dust focus:border-flare focus:outline-none" />
                  <button onClick={() => setPanel(panel === "emoji" ? null : "emoji")} className="absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-full text-dust hover:text-star" aria-label="Emoji"><FiSmile /></button>
                </div>
                {text.trim() ? (
                  <button onClick={sendTyped} aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-flare-gradient text-night-950"><FiSend /></button>
                ) : (
                  <button onClick={() => { setPanel(null); setRecording(true); }} aria-label="Record a voice message" title="Voice message" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-flare-gradient text-night-950"><FiMic /></button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {showInfo && (
        <ChatInfo conversation={info} messages={messages} onClose={() => setShowInfo(false)}
                  onChanged={() => loadInfo().catch(() => {})} />
      )}
      {deleting && <DeleteDialog m={deleting} mine={deleting.sender_id === myId} onClose={() => setDeleting(null)} onDelete={onDelete} />}
      {forwarding && <ForwardDialog m={forwarding} onClose={() => setForwarding(null)} />}
    </div>
  );
}

export default function MessagesPage({ requests: requestsView = false }) {
  const { conversationId } = useParams();
  const { myId } = useAppSession();
  const keys = useKeys(myId);
  const [newChat, setNewChat] = useState(false);
  const [requests, setRequests] = useState(0);
  const valid = !requestsView && conversationId && UUID.test(conversationId);
  const right = requestsView || valid;

  useEffect(() => {
    if (!myId) return;
    requestCount(myId).then(setRequests).catch(() => {});
    const t = setInterval(() => requestCount(myId).then(setRequests).catch(() => {}), 60000);
    return () => clearInterval(t);
  }, [myId, requestsView]);

  return (
    <AppShell title="Messages" wide fit bare={right}>
      <div className={`flex sm:h-screen ${right ? "h-[100dvh]" : "h-[calc(100dvh-53px-56px-env(safe-area-inset-bottom))]"}`}>
        <aside className={`w-full shrink-0 border-line md:w-[340px] md:border-r ${right ? "hidden md:block" : ""}`}>
          <ConversationList keys={keys} activeId={valid ? conversationId : null} onNew={() => setNewChat(true)} requests={requests} />
        </aside>
        <section className={`min-w-0 flex-1 flex-col ${right ? "flex" : "hidden md:flex"}`}>
          {requestsView ? (
            <Requests onCount={setRequests} />
          ) : valid ? (
            <Chat key={conversationId} conversationId={conversationId} keys={keys} />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
              <FiLock className="text-3xl text-flare" />
              <p className="mt-3 text-xl font-extrabold">Your messages</p>
              <p className="mt-1 max-w-xs text-sm text-mist">Pick a chat, or start a new one. Chats between two people are encrypted.</p>
              <button onClick={() => setNewChat(true)} className="btn-flare mt-5 !py-2.5 text-sm">New message</button>
            </div>
          )}
        </section>
      </div>
      {newChat && <NewChat onClose={() => setNewChat(false)} />}
    </AppShell>
  );
}
