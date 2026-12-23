import { useEffect, useState } from "react";
import { FiCopy, FiEdit3, FiRepeat, FiSend, FiShare, FiUsers, FiX, FiZap } from "react-icons/fi";
import { CommunityIcon } from "./CommunityIcon";
import { createPost, fetchMyCommunities, fetchMyFlashes } from "../lib/api";
import { useAppSession } from "../AppSession";
import { openComposer, repostSource } from "../lib/compose";
import { pickedConversation, sendLink, sendSharedPost } from "../lib/messaging";
import { ChatPicker, Dialog } from "./messages/Bits";

function Row({ icon: Icon, title, subtitle, onClick, disabled }) {
  return (
    <button onClick={onClick} disabled={disabled} className="flex w-full items-center gap-3.5 px-5 py-2.5 text-left hover:bg-night-700 disabled:opacity-50">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-flare/10 text-flare"><Icon size={20} /></span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-star">{title}</span>
        {subtitle && <span className="block text-xs text-mist">{subtitle}</span>}
      </span>
    </button>
  );
}

/**
 * The app's share drawer (nexora_share_sheet.dart): repost, quote, send in a
 * chat, post in one of your communities or Flashes, copy the link, or share
 * it elsewhere. `post` + `media` share a post (`feedPost`: a main-feed post,
 * sent into chats as a post card; others go as their link); `url` (+ title)
 * shares a community or Flash.
 */
export default function ShareSheet({ post, media, url, title = "Share", canRepost = false, feedPost = false, onShared, onClose }) {
  const { me, myId, notify, isGuest } = useAppSession();
  const [chats, setChats] = useState(false);
  const [sent, setSent] = useState({});
  const [spaces, setSpaces] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!myId || !post) return;
    Promise.all([fetchMyCommunities(myId).catch(() => []), fetchMyFlashes(myId).catch(() => [])]).then(([c, f]) => {
      const live = f.filter((x) => !x.expires_at || new Date(x.expires_at) > new Date());
      setSpaces([...c.map((x) => ({ ...x, kind: "community" })), ...live.map((x) => ({ ...x, kind: "flash" }))]);
    });
  }, [myId, post]);

  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const src = post ? repostSource(post, media) : null;

  async function repostNow() {
    setBusy(true);
    try {
      await createPost({ myId, content: "", repost: src, anonymous: false });
      notify("Reposted to your feed");
      onShared?.();
      onClose();
    } catch (e) {
      notify(e.message || "Couldn't repost. Try again.", "error");
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(await url());
      notify("Link copied");
      onShared?.();
    } catch {
      notify("Couldn't copy the link", "error");
    }
    onClose();
  }

  async function shareOut() {
    const link = await url();
    try {
      if (navigator.share) await navigator.share({ title: "Starstreak", url: link });
      else {
        await navigator.clipboard.writeText(link);
        notify("Link copied");
      }
      onShared?.();
      onClose();
    } catch (e) {
      if (e?.name === "NotAllowedError") navigator.clipboard.writeText(link).then(() => notify("Link copied")).catch(() => {});
    }
  }

  async function sendToChat(c) {
    setSent((st) => ({ ...st, [c.conversation_id]: "sending" }));
    try {
      const args = { conversation: pickedConversation(c), me, myId };
      if (post && feedPost) await sendSharedPost(args, post);
      else await sendLink(args, await url(), post ? (post.content || "").slice(0, 120) : title.replace(/^Share /, ""));
      if (!Object.values(sent).includes("sent")) onShared?.();
      setSent((st) => ({ ...st, [c.conversation_id]: "sent" }));
    } catch (e) {
      notify(e.message || "Couldn't send it. Try again.", "error");
      setSent((st) => ({ ...st, [c.conversation_id]: "failed" }));
    }
  }

  if (chats) {
    return (
      <Dialog title="Send in a chat" onClose={onClose}
              footer={<button onClick={onClose} className="btn-ghost w-full !py-2 text-sm">{Object.values(sent).includes("sent") ? "Done" : "Cancel"}</button>}>
        <ChatPicker onPick={sendToChat} states={sent} />
      </Dialog>
    );
  }

  function postIn(space) {
    onClose();
    openComposer({ space: { kind: space.kind, id: space.id, name: space.name }, repost: src });
  }

  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/60 sm:items-center" onMouseDown={onClose}
         onClick={(e) => e.stopPropagation()} role="dialog" aria-modal aria-label={title}>
      <div onMouseDown={(e) => e.stopPropagation()}
           className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-night-850 pb-4 shadow-night sm:rounded-3xl">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <p className="text-lg font-extrabold text-star">{title}</p>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
        </div>
        {post && canRepost && !isGuest && (
          <>
            <Row icon={FiRepeat} title="Repost" subtitle="Share it to your followers' feeds" onClick={repostNow} disabled={busy} />
            <Row icon={FiEdit3} title="Quote" subtitle="Repost with your own words" onClick={() => { onClose(); openComposer({ repost: src }); }} />
          </>
        )}
        {post && !isGuest && spaces && spaces.length > 0 && (
          <div className="mt-1 border-t border-line pt-2">
            {[["community", "Communities", FiUsers], ["flash", "Flashes", FiZap]].map(([kind, label, Icon]) => {
              const list = spaces.filter((s) => s.kind === kind);
              if (!list.length) return null;
              return (
                <div key={kind} className="px-5 py-2">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-dust"><Icon /> {label}</p>
                  <div className="flex gap-3 overflow-x-auto pb-1">
                    {list.map((s) => (
                      <button key={s.id} onClick={() => postIn(s)} className="flex w-16 shrink-0 flex-col items-center gap-1 text-center">
                        <CommunityIcon src={s.image_url} name={s.name} className="h-12 w-12" />
                        <span className="line-clamp-2 text-[11px] leading-tight text-mist">{s.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-1 border-t border-line pt-2">
          {!isGuest && <Row icon={FiSend} title="Send in a chat" subtitle="To a person or a group" onClick={() => setChats(true)} />}
          <Row icon={FiCopy} title="Copy link" onClick={copy} />
          <Row icon={FiShare} title="Share via…" subtitle="Other apps, email and more" onClick={shareOut} />
        </div>
      </div>
    </div>
  );
}
