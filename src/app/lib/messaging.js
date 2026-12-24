import { supabase } from "../../lib/supabase";
import {
  DECRYPT_FAILED, decryptBackup, decryptMessageRow, encryptBackup, encryptForBoth, generatePrivatePem, importPrivateKey, publicPemFor,
} from "./e2e";
import { chatMediaPath } from "./chatMedia";
import { uploadCommunityImage } from "./communities";
import { usableStickerPacks } from "./creators";

/**
 * Direct messages, matching the phone app (supabase_messages_repository.dart,
 * dm_outbox.dart, group_invite_service.dart, supabase_dm_request_repository.dart):
 * 1-to-1 text is encrypted for every device of both people; group chats and
 * media are not (same as the app). Push notifications for new messages come
 * from the database (notify_new_message), so nothing here sends them.
 */

const MESSAGE_COLUMNS =
  "id, conversation_id, sender_id, sender_name, sender_avatar_url, receiver_id, content, message_type, " +
  "media_url, thumbnail_url, file_name, file_size, duration, mime_type, is_read, is_delivered, is_encrypted, " +
  "is_edited, encrypted_key, sender_encrypted_key, device_encrypted_keys, reply_to_message_id, " +
  "reply_to_sender_name, reply_to_content, reply_to_type, shared_post_id, shared_post_data, " +
  "external_content_type, external_content_url, external_content_metadata, gif_url, sticker_url, deleted_for, created_at";

const TECHNICAL = /violates|permission denied|row-level|relation |column |duplicate key|syntax|jwt|schema|function .*does not exist|failed to fetch|networkerror|load failed/i;

async function fail(error, fallback) {
  let msg = error?.message || "";
  try {
    const body = await error?.context?.json?.();
    if (body?.error) msg = body.error;
  } catch { /* not JSON */ }
  if (/failed to fetch|networkerror|load failed/i.test(msg)) msg = "No connection. Check your internet and try again.";
  else if (!msg || TECHNICAL.test(msg) || msg.length > 160) msg = fallback;
  return new Error(msg || fallback);
}

async function rpc(fn, params, fallback) {
  const { data, error } = await supabase.rpc(fn, params);
  if (error) throw await fail(error, fallback);
  return data;
}

const nowIso = () => new Date().toISOString();

// ── Your encryption key on this browser ──────────────────────────────────────

const DEVICE_KEY = "ss_e2e_web_device";

/** A stable id for this browser, registered as one of your devices. */
export function webDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      id = `web-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return "web-session"; // storage blocked: still works, just not remembered
  }
}

/**
 * Before signing out: take this browser off your devices, so new messages
 * stop being locked for it, and forget its id. Best effort.
 */
export async function forgetWebDevice(myId) {
  if (!myId) return;
  let id = null;
  try { id = localStorage.getItem(DEVICE_KEY); } catch { /* storage blocked */ }
  if (id) {
    await supabase.from("user_device_keys").delete().eq("user_id", myId).eq("device_id", id).then(() => {}, () => {});
  }
  try { localStorage.removeItem(DEVICE_KEY); } catch { /* storage blocked */ }
  unlockCache = { id: null, promise: null };
}

const readBackup = async (myId) => {
  const { data, error } = await supabase
    .from("user_key_backups")
    .select("encrypted_private_key, encrypted_private_key_salt")
    .eq("user_id", myId)
    .maybeSingle();
  if (error) throw error;
  return data;
};

/**
 * First key for an account that has only ever used the web. Does nothing when
 * the account has any trace of a key (public key, device key or backup row).
 * The backup is INSERTED, never overwritten: if the phone or another tab got
 * there first, the insert is refused and their key is the one we go on to use.
 */
async function createFirstKey(myId) {
  const [user, devices] = await Promise.all([
    supabase.from("users").select("firebase_uid, public_key").eq("firebase_uid", myId).maybeSingle(),
    supabase.from("user_device_keys").select("device_id").eq("user_id", myId).limit(1),
  ]);
  if (user.error || devices.error) throw user.error || devices.error; // unknown is not "none"
  if (!user.data || user.data.public_key || devices.data.length) return;
  const { error } = await supabase
    .from("user_key_backups")
    .insert({ user_id: myId, ...(await encryptBackup(myId, await generatePrivatePem())), updated_at: nowIso() });
  if (error && error.code !== "23505") throw error;
}

/**
 * Unlock encrypted messages in this browser: restore the private key from
 * your owner-only backup (the same one the phone app restores from) and
 * register this browser so new messages are encrypted for it too. An account
 * with no key yet gets its first one here.
 * Returns { state: "ready", privateKey, deviceId } | { state: "no-backup" } | { state: "error", message }.
 */
export async function unlockMessages(myId) {
  try {
    let row = await readBackup(myId);
    if (!row) {
      await createFirstKey(myId);
      row = await readBackup(myId);
    }
    if (!row?.encrypted_private_key) return { state: "no-backup" };

    const pem = await decryptBackup(myId, row.encrypted_private_key, row.encrypted_private_key_salt);
    const { key, modulus } = await importPrivateKey(pem);

    // Register this browser with the matching public key (never replace the
    // account's main key — that belongs to the phone).
    const { data: u, error: userError } = await supabase.from("users").select("public_key").eq("firebase_uid", myId).maybeSingle();
    let publicPem = publicPemFor(modulus);
    try {
      if (u?.public_key && JSON.parse(atob(u.public_key)).modulus === String(modulus)) publicPem = u.public_key;
    } catch { /* keep the derived one */ }
    // A key made on the web: publish its public half (the phone needs it to
    // restore the backup). Only ever fills an empty column.
    if (!userError && u && !u.public_key) {
      const { error } = await supabase
        .from("users")
        .update({ public_key: publicPem, public_key_updated_at: nowIso() })
        .eq("firebase_uid", myId)
        .is("public_key", null);
      if (error) throw error;
    }
    const deviceId = webDeviceId();
    await supabase.from("user_device_keys").upsert(
      { user_id: myId, device_id: deviceId, public_key: publicPem, last_seen_at: nowIso() },
      { onConflict: "user_id,device_id" },
    );
    return { state: "ready", privateKey: key, deviceId };
  } catch {
    return { state: "error", message: "Couldn't unlock encrypted messages here" };
  }
}

// One unlock per page load, shared by every screen that shows messages.
let unlockCache = { id: null, promise: null };
export function sharedUnlock(myId) {
  if (unlockCache.id !== myId) {
    const promise = unlockMessages(myId);
    unlockCache = { id: myId, promise };
    // Don't remember a failure (a dropped connection): the next screen tries again.
    promise.then((k) => {
      if (k.state === "error" && unlockCache.promise === promise) unlockCache = { id: null, promise: null };
    });
  }
  return unlockCache.promise;
}

/**
 * Soon after sign-in: make sure people can message you, even if you never open
 * Messages here. One small check; accounts that have a key are left alone.
 */
export async function ensureMessageKey(myId) {
  const { data, error } = await supabase.from("users").select("firebase_uid, public_key").eq("firebase_uid", myId).maybeSingle();
  if (!error && data && !data.public_key) await sharedUnlock(myId);
}

async function deviceKeysFor(userId) {
  const { data, error } = await supabase.from("user_device_keys").select("device_id, public_key").eq("user_id", userId);
  if (error) throw await fail(error, "Couldn't send. Check your connection and try again.");
  const keys = Object.fromEntries((data || []).filter((r) => r.public_key).map((r) => [r.device_id, r.public_key]));
  if (Object.keys(keys).length) return keys;
  const { data: u } = await supabase.from("users").select("public_key").eq("firebase_uid", userId).maybeSingle();
  return u?.public_key ? { legacy: u.public_key } : {};
}

// ── Labels (the app's message_preview.dart / reply_message_preview.dart) ─────

const BARE_URL = /^https?:\/\/\S+$/i;

/** The kind of media a message that is only an address points at, or null. */
export function mediaTypeOfBareUrl(content) {
  const text = (content || "").trim();
  if (!BARE_URL.test(text)) return null;
  const url = text.toLowerCase();
  const path = url.split("?")[0];
  if (url.includes("sticker")) return "sticker";
  if (url.includes("giphy.") || url.includes("tenor.") || path.endsWith(".gif")) return "gif";
  if (/\.(jpe?g|png|webp|heic|heif)$/.test(path)) return "image";
  if (/\.(mp4|mov|webm|3gp|mkv)$/.test(path)) return "video";
  return null;
}

const withCaption = (icon, label, caption) => (!caption || BARE_URL.test(caption) ? `${icon} ${label}` : `${icon} ${caption}`);

/** One-line preview of a message ("🎬 GIF", "📷 Photo"…), never a media address. */
export function previewText(type, content = "") {
  const text = (content || "").trim();
  switch (type) {
    case "image": return withCaption("📷", "Photo", text === "Photo" ? "" : text);
    case "video": return withCaption("🎥", "Video", "");
    case "audio": return "🎵 Audio";
    case "voice": return "🎤 Voice message";
    case "document": return "📄 Document";
    case "file": return "📎 File";
    case "sharedPost": return "📤 Shared a post";
    case "externalContent": return "🔗 Shared a link";
    case "gif": return "🎬 GIF";
    case "sticker": return "🎨 Sticker";
    default: {
      const media = mediaTypeOfBareUrl(text);
      return media ? previewText(media, "") : content || "";
    }
  }
}

/** What a reply quote shows for a message type (the app's replyQuoteLabel). */
export function quoteLabel(type, content = "") {
  const labels = {
    image: "📷 Photo", gif: "🎬 GIF", sticker: "🎨 Sticker", video: "🎥 Video", audio: "🎵 Audio",
    voice: "🎤 Voice message", document: "📄 Document", file: "📎 File", sharedPost: "📤 Post", externalContent: "🔗 Link",
  };
  if (labels[type]) return labels[type];
  const media = mediaTypeOfBareUrl(content);
  return media ? labels[media] : content;
}

/** "12 KB", "3.4 MB". */
export function formatSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Stickers and GIFs show without a coloured bubble around them, as in the app. */
export function isBare(m) {
  const t = m.message_type === "text" && !m.is_encrypted ? mediaTypeOfBareUrl(m.text ?? m.content) || "text" : m.message_type;
  return t === "sticker" || t === "gif";
}

/** The chat a ChatPicker row stands for, as sendRaw needs it. */
export function pickedConversation(c) {
  return {
    id: c.conversation_id,
    is_group_chat: !!c.is_group_chat,
    group_name: c.group_name,
    others: c.is_group_chat ? [] : [{ user_id: c.other_user_id }],
  };
}

// ── Conversations ────────────────────────────────────────────────────────────

export async function fetchConversations(myId, keys) {
  const data = await rpc("get_user_conversations", { p_user_id: myId, p_limit: 100, p_offset: 0 }, "Couldn't load your chats");
  return Promise.all((data || []).map(async (c) => {
    let preview = c.last_message_content || "";
    if (c.last_message_is_encrypted) {
      preview = await decryptMessageRow({
        is_encrypted: true, content: preview, sender_id: c.last_message_sender_id,
        encrypted_key: c.last_message_encrypted_key, sender_encrypted_key: c.last_message_sender_encrypted_key,
        device_encrypted_keys: c.last_message_device_encrypted_keys,
      }, { ...keys, myId }).catch(() => "🔒 Encrypted message");
    } else {
      preview = previewText(c.last_message_type, preview);
    }
    return { ...c, preview };
  }));
}

/** The 1-to-1 chat with someone, if there is one already (else null). */
export async function existingConversationId(myId, otherId) {
  const sorted = [myId, otherId].sort();
  const { data } = await supabase
    .from("conversations")
    .select("id")
    .eq("is_group_chat", false)
    .filter("participant_ids", "cs", `{${sorted[0]},${sorted[1]}}`)
    .limit(1)
    .maybeSingle();
  return data?.id ? String(data.id) : null;
}

export async function startConversation(me, other) {
  const data = await rpc("create_or_get_conversation", {
    p_current_user_id: me.firebase_uid,
    p_other_user_id: other.firebase_uid,
    p_current_display_name: me.display_name || "User",
    p_current_avatar_url: me.avatar_url || null,
    p_other_display_name: other.display_name || "User",
    p_other_avatar_url: other.avatar_url || null,
  }, "Couldn't start the chat");
  if (!data) throw new Error("Couldn't start the chat");
  return String(data);
}

export async function fetchConversationInfo(conversationId, myId) {
  const [{ data: conv }, { data: parts }] = await Promise.all([
    supabase.from("conversations")
      .select("id, is_group_chat, group_name, group_avatar, group_description, group_admins, group_creator_id, invite_link, invite_link_expires_at, created_at")
      .eq("id", conversationId).maybeSingle(),
    supabase.from("conversation_participants")
      .select("user_id, display_name, avatar_url, is_muted, is_pinned, joined_at")
      .eq("conversation_id", conversationId),
  ]);
  if (!conv || !(parts || []).some((p) => p.user_id === myId)) return null;
  const others = (parts || []).filter((p) => p.user_id !== myId);
  const ids = (parts || []).map((p) => p.user_id);
  const { data: users } = ids.length
    ? await supabase.from("users").select("firebase_uid, username, display_name, avatar_url, is_verified, last_active").in("firebase_uid", ids)
    : { data: [] };
  const byId = Object.fromEntries((users || []).map((u) => [u.firebase_uid, u]));
  const withUser = (p) => ({ ...p, ...(byId[p.user_id] || {}), display_name: byId[p.user_id]?.display_name || p.display_name });
  const admins = conv.group_admins || [];
  return {
    ...conv,
    me: (parts || []).find((p) => p.user_id === myId),
    others: others.map(withUser),
    members: (parts || []).map(withUser).sort((a, b) => String(a.joined_at || "").localeCompare(String(b.joined_at || ""))),
    amAdmin: conv.group_creator_id === myId || admins.includes(myId),
  };
}

export const deleteConversationForMe = (id) =>
  rpc("delete_conversation_for_me", { p_conversation_id: id }, "Couldn't delete the chat");
export const deleteConversationForEveryone = (id) =>
  rpc("delete_conversation_for_everyone", { p_conversation_id: id }, "Couldn't delete the chat");

export async function setConversationFlag(conversationId, myId, flag, value) {
  const { error } = await supabase
    .from("conversation_participants")
    .update({ [flag]: value })
    .eq("conversation_id", conversationId)
    .eq("user_id", myId);
  if (error) throw await fail(error, "Couldn't update the chat");
}

// ── Messages ─────────────────────────────────────────────────────────────────

export async function decryptRows(rows, keys, myId) {
  return Promise.all(rows.map(async (r) => ({ ...r, text: await decryptMessageRow(r, { ...keys, myId }) })));
}

export async function fetchMessages(conversationId, myId, keys, before) {
  let q = supabase.from("messages").select(MESSAGE_COLUMNS).eq("conversation_id", conversationId);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(50);
  if (error) throw await fail(error, "Couldn't load messages");
  const visible = (data || []).filter((m) => !(m.deleted_for || []).includes(myId)).reverse();
  return { list: await decryptRows(visible, keys, myId), full: (data || []).length === 50 };
}

export async function fetchMessage(id, myId, keys) {
  const { data } = await supabase.from("messages").select(MESSAGE_COLUMNS).eq("id", id).maybeSingle();
  if (!data || (data.deleted_for || []).includes(myId)) return null;
  return (await decryptRows([data], keys, myId))[0];
}

export async function fetchReactions(messageIds) {
  if (!messageIds.length) return {};
  const { data } = await supabase.from("message_reactions").select("message_id, user_id, emoji").in("message_id", messageIds);
  const out = {};
  for (const r of data || []) ((out[r.message_id] ||= {})[r.emoji] ||= []).push(r.user_id);
  return out;
}

/** One reaction per person per message (as in the app); same emoji again removes it. */
export async function react(messageId, myId, emoji, current) {
  const { error: delError } = await supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", myId);
  if (delError) throw await fail(delError, "Couldn't react");
  if (current !== emoji) {
    const { error } = await supabase.from("message_reactions").insert({ message_id: messageId, user_id: myId, emoji });
    if (error) throw await fail(error, "Couldn't react");
  }
}

export async function deleteMessageForMe(message, myId) {
  const deletedFor = [...new Set([...(message.deleted_for || []), myId])];
  const { error } = await supabase.from("messages").update({ deleted_for: deletedFor }).eq("id", message.id);
  if (error) throw await fail(error, "Couldn't delete the message");
}

export async function deleteMessageForEveryone(message) {
  await supabase.from("message_reactions").delete().eq("message_id", message.id);
  await supabase.from("message_edit_history").delete().eq("message_id", message.id);
  const { error } = await supabase.from("messages").delete().eq("id", message.id);
  if (error) throw await fail(error, "Couldn't delete the message");
}

export async function markRead(conversationId, myId) {
  await supabase.rpc("mark_messages_read", { conv_id: conversationId, reader_id: myId });
  await supabase.from("conversations").update({ last_message_is_read: true }).eq("id", conversationId).neq("last_message_sender_id", myId);
  await supabase.from("messages").update({ is_delivered: true }).eq("conversation_id", conversationId).neq("sender_id", myId).eq("is_delivered", false);
}

/** Text messages in a chat that contain `q` (decrypted ones are searched in the browser). */
export function searchLoaded(messages, q) {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  return messages.filter((m) => m.sender_id !== "system" && (m.message_type === "text" || m.message_type === "link")
    && !mediaTypeOfBareUrl(m.text) && (m.text || "").toLowerCase().includes(needle));
}

// ── Chat media (private "messages" bucket, the app's paths) ─────────────────

const MEDIA_LIMIT = 50 * 1024 * 1024;
const MIME_EXT = {
  "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/heic": ".heic", "image/heif": ".heif",
  "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "video/3gpp": ".3gp",
  "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/aac": ".aac", "audio/ogg": ".ogg", "audio/wav": ".wav", "audio/webm": ".webm", "audio/x-m4a": ".m4a",
  "application/pdf": ".pdf", "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-powerpoint": ".ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "text/plain": ".txt", "application/zip": ".zip",
};
const DOC_MIMES = new Set(["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation", "text/plain"]);

/** The message type a picked file is sent as (as the app picks it). */
export function typeOfFile(file) {
  const t = (file.type || "").split(";")[0];
  if (t.startsWith("image/")) return "image";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  if (DOC_MIMES.has(t)) return "document";
  return "file";
}

/** Upload chat media to <me>/<chat>/<id>.<ext>, like the app's MediaUploadService. */
async function uploadChatFile(file, myId, conversationId, id) {
  let mime = (file.type || "").split(";")[0];
  // Kinds the bucket doesn't list go as plain files (the bucket allows those).
  if (!MIME_EXT[mime]) mime = "application/octet-stream";
  if (file.size > MEDIA_LIMIT) throw new Error("Files must be under 50 MB.");
  if (!file.size) throw new Error("That file is empty.");
  const fromName = /\.[a-z0-9]{1,5}$/i.exec(file.name || "")?.[0]?.toLowerCase();
  const ext = MIME_EXT[mime] || fromName || "";
  const path = `${myId}/${conversationId}/${id}${ext}`;
  const { error } = await supabase.storage.from("messages").upload(path, file, { contentType: mime, upsert: false });
  if (error && !/exists|duplicate|409/i.test(error.message || "")) throw await fail(error, "Couldn't upload the file");
  return supabase.storage.from("messages").getPublicUrl(path).data.publicUrl;
}

/** A frame of a video as a PNG, for its thumbnail (null if the browser can't). */
function videoThumbnail(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (blob) => { URL.revokeObjectURL(url); resolve(blob); };
    const timer = setTimeout(() => done(null), 8000);
    video.muted = true;
    video.preload = "metadata";
    video.src = url;
    video.onloadeddata = () => { video.currentTime = Math.min(0.5, (video.duration || 1) / 2); };
    video.onseeked = () => {
      try {
        const scale = Math.min(1, 480 / (video.videoWidth || 480));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round((video.videoWidth || 480) * scale);
        canvas.height = Math.round((video.videoHeight || 270) * scale);
        canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((b) => { clearTimeout(timer); done(b); }, "image/png");
      } catch {
        clearTimeout(timer);
        done(null);
      }
    };
    video.onerror = () => { clearTimeout(timer); done(null); };
  });
}

/** Copy chat media from another chat into this one (forwarding), as the app does. */
async function forwardedMedia(url, conversationId, myId, itemId) {
  const path = chatMediaPath(url);
  if (!path) return url;
  const parts = path.split("/");
  if (parts.length >= 2 && parts[1] === conversationId) return url;
  const kind = parts.length >= 4 ? parts[2] : "files";
  const dest = `${myId}/${conversationId}/${kind}/fwd_${itemId}_${parts[parts.length - 1]}`;
  const { error } = await supabase.storage.from("messages").copy(path, dest);
  if (error && !/exists|duplicate|409/i.test(error.message || "")) throw await fail(error, "Couldn't forward the file");
  return supabase.storage.from("messages").getPublicUrl(dest).data.publicUrl;
}

// ── Sending ──────────────────────────────────────────────────────────────────

/**
 * Send one message: the app's sendMessage. 1-to-1 text is encrypted (and
 * refused if the other person has no key yet — never sent in the clear).
 * `m` holds message columns: content, message_type, media_url, file_name…
 */
export async function sendRaw({ conversation, me, myId, m, replyTo = null, id = crypto.randomUUID() }) {
  const other = conversation.is_group_chat ? null : conversation.others[0];
  if (other) {
    const { data: status } = await supabase.rpc("users_block_status", { other_id: other.user_id });
    if (status && status !== "none") throw new Error("Messaging is unavailable between you and this person.");
  }
  const type = m.message_type || "text";
  const content = m.content ?? "";
  if (type === "text" && content.length > 10000) throw new Error("Messages can be up to 10,000 characters.");

  let sealed = null;
  if (type === "text" && other) {
    const [theirs, mine] = await Promise.all([deviceKeysFor(other.user_id), deviceKeysFor(myId)]);
    sealed = await encryptForBoth(content, theirs, mine);
    if (!sealed) throw new Error("You can't message this person yet: they need to open Starstreak once first.");
  }

  const row = {
    id,
    conversation_id: conversation.id,
    sender_id: myId,
    sender_name: me?.display_name || "User",
    sender_avatar_url: me?.avatar_url || null,
    receiver_id: other?.user_id || "",
    ...m,
    message_type: type,
    content: sealed ? sealed.encryptedMessage : content,
    is_encrypted: !!sealed,
    encrypted_key: sealed?.encryptedKey || null,
    sender_encrypted_key: sealed?.senderEncryptedKey || null,
    ...(sealed ? { device_encrypted_keys: sealed.deviceEncryptedKeys } : {}),
    is_read: false,
    is_delivered: false,
    reply_to_message_id: replyTo?.id || null,
    reply_to_sender_name: replyTo ? replyTo.sender_name : null,
    // Never copy the plaintext of an encrypted message into the reply preview.
    reply_to_content: replyTo ? (replyTo.is_encrypted ? "🔒 Encrypted message" : (replyTo.text ?? replyTo.content ?? "").slice(0, 200)) : null,
    reply_to_type: replyTo?.message_type || null,
  };
  const { error } = await supabase.from("messages").insert(row);
  if (error) {
    // A retry whose first try was saved after all counts as sent.
    const { data: saved } = error.code === "23505"
      ? await supabase.from("messages").select("id").eq("id", id).eq("sender_id", myId).maybeSingle()
      : { data: null };
    if (!saved) throw await fail(error, "Couldn't send. Try again.");
  }

  // The message is saved: a failure from here on mustn't report it as unsent.
  const preview = type === "text" ? (sealed ? "🔒 New message" : content) : previewText(type, content);
  const now = nowIso();
  await supabase.from("conversations").update({
    last_message: preview, last_message_sender_id: myId, last_message_time: now,
    last_message_is_read: false, last_message_is_delivered: false, updated_at: now,
  }).eq("id", conversation.id).then(() => {}, () => {});
  await supabase.rpc("increment_unread_count", { p_conversation_id: conversation.id, p_exclude_user_id: myId }).then(() => {}, () => {});
  return id;
}

export const sendText = (args, text) => sendRaw({ ...args, m: { content: text.trim(), message_type: "text" } });
export const sendGif = (args, url) => sendRaw({ ...args, m: { content: url, message_type: "gif" } });
export const sendSticker = (args, url) => sendRaw({ ...args, m: { content: url, message_type: "sticker" } });

/** Upload and send a photo, video, audio clip, voice note or file. */
export async function sendFile(args, file, { type = typeOfFile(file), duration = null, waveform = null } = {}) {
  const id = crypto.randomUUID();
  const url = await uploadChatFile(file, args.myId, args.conversation.id, id);
  let thumbnailUrl = null;
  if (type === "video") {
    const thumb = await videoThumbnail(file);
    if (thumb) {
      const path = `${args.myId}/${args.conversation.id}/${id}_thumb.png`;
      const { error } = await supabase.storage.from("messages").upload(path, thumb, { contentType: "image/png", upsert: false });
      if (!error) thumbnailUrl = supabase.storage.from("messages").getPublicUrl(path).data.publicUrl;
    }
  }
  const name = file.name || (type === "voice" ? "voice-note.webm" : "file");
  return sendRaw({
    ...args,
    id,
    m: {
      content: type === "image" ? "Photo" : type === "voice" ? "Voice message" : name,
      message_type: type,
      media_url: url,
      thumbnail_url: thumbnailUrl,
      file_name: name,
      file_size: file.size,
      duration,
      mime_type: (file.type || "").split(";")[0] || null,
      external_content_metadata: waveform?.length ? { waveform } : null,
    },
  });
}

/** Forward a message to another chat (media is copied into that chat). */
export async function forwardMessage({ conversation, me, myId }, m) {
  const id = crypto.randomUUID();
  const media = await forwardedMedia(m.media_url, conversation.id, myId, id);
  const thumb = await forwardedMedia(m.thumbnail_url, conversation.id, myId, `${id}_thumb`);
  const content = m.text ?? m.content;
  if (content === DECRYPT_FAILED) throw new Error("This message can't be read here, so it can't be forwarded.");
  return sendRaw({
    conversation, me, myId, id,
    m: {
      content: content ?? "",
      message_type: m.message_type,
      media_url: media,
      thumbnail_url: thumb,
      file_name: m.file_name,
      file_size: m.file_size,
      duration: m.duration,
      mime_type: m.mime_type,
      shared_post_id: m.shared_post_id,
      shared_post_data: m.shared_post_data,
      external_content_type: m.external_content_type,
      external_content_url: m.external_content_url,
      external_content_metadata: m.external_content_metadata,
    },
  });
}

/** Share a feed post into a chat (the app's sharePostToDM). */
export function sendSharedPost(args, post) {
  const created = post.created_at ? Math.floor(new Date(post.created_at).getTime() / 1000) : Math.floor(Date.now() / 1000);
  return sendRaw({
    ...args,
    m: {
      content: "Shared a post",
      message_type: "sharedPost",
      shared_post_id: post.id,
      shared_post_data: {
        id: post.id,
        content: post.content || "",
        authorId: post.is_anonymous ? null : post.author_id,
        authorName: post.is_anonymous ? "Anonymous" : post.author_name || "",
        authorAvatarUrl: post.is_anonymous ? null : post.author_avatar_url || null,
        isAnonymous: !!post.is_anonymous,
        isVerified: !!post.is_verified,
        postType: post.post_type || "text",
        mediaUrls: post.media_urls || [],
        likes: [],
        commentCount: post.comment_count || 0,
        createdAt: { _seconds: created },
      },
    },
  });
}

/** Share a link (a community, a Flash…) into a chat. */
export const sendLink = (args, url, title) =>
  sendRaw({ ...args, m: { content: "Shared a link", message_type: "externalContent", external_content_type: "link", external_content_url: url, external_content_metadata: { title: title || "" } } });

// ── GIFs and stickers ────────────────────────────────────────────────────────

/** Trending GIFs, or search results (gif-search holds the GIPHY key). */
export async function searchGifs(q) {
  const { data, error } = await supabase.functions.invoke("gif-search", { body: { q: q.trim(), limit: 30 } });
  if (error) throw await fail(error, "Couldn't load GIFs");
  return (data?.gifs || []).filter((g) => typeof g?.url === "string" && g.url).map((g) => ({ id: String(g.id ?? g.url), url: g.url, preview: g.preview || g.url }));
}

const BASIC_EMOJI = ["👍", "❤️", "😂", "😮", "🔥", "🎉", "😢", "😠", "🤔", "😴", "👏", "🙌"];

/** The app's sticker tabs: its built-in emoji pack, then packs you can use. */
export async function stickerPacks() {
  const basic = { id: "nexora_emoji_basic", name: "Basic Emoji", stickers: BASIC_EMOJI.map((e, i) => ({ id: `e${i + 1}`, url: `emoji:${e}` })) };
  const packs = await usableStickerPacks().catch(() => []);
  return [basic, ...packs.filter((p) => (p.stickers || []).length)];
}

// ── Groups (group_invite_service.dart + the repository's group methods) ──────

async function namesOf(ids) {
  if (!ids.length) return [];
  const { data } = await supabase.from("users").select("firebase_uid, display_name, username").in("firebase_uid", ids);
  const byId = Object.fromEntries((data || []).map((u) => [u.firebase_uid, u.display_name?.trim() || u.username || "Someone"]));
  return ids.map((id) => byId[id] || "Someone");
}

async function systemMessage(conversationId, content) {
  const now = nowIso();
  const { error } = await supabase.from("messages").insert({
    conversation_id: conversationId, sender_id: "system", sender_name: "System", receiver_id: "",
    content, message_type: "text", is_read: true, is_delivered: true, created_at: now,
  });
  if (error) return;
  await supabase.from("conversations").update({
    last_message: content, last_message_sender_id: "system", last_message_time: now, updated_at: now,
  }).eq("id", conversationId).then(() => {}, () => {});
}

function notifyUser(userId, title, body, type, data) {
  return supabase.rpc("create_notification", {
    p_user_id: userId, p_type: type, p_title: title, p_body: body, p_data: data || {},
    p_action_url: null, p_from_user_id: null, p_from_user_name: null, p_from_user_avatar: null,
  }).then(() => {}, () => {});
}

const OUTCOME_LABEL = { added: "added", invited: "invited", already_invited: "already invited" };

/** "2 added · 3 invited · 1 can't be added (their privacy settings)". */
export function addSummary(results) {
  const count = (o) => results.filter((r) => r.outcome === o).length;
  const parts = ["added", "invited", "already_invited"].filter((o) => count(o)).map((o) => `${count(o)} ${OUTCOME_LABEL[o]}`);
  const blocked = results.filter((r) => !["added", "invited", "already_invited", "already_member"].includes(r.outcome)).length;
  if (blocked) parts.push(`${blocked} can't be added (their privacy settings)`);
  return parts.length ? parts.join(" · ") : "No changes";
}

async function afterGroupChanges(conversationId, groupName, results, myName, created) {
  const added = results.filter((r) => r.outcome === "added").map((r) => r.user_id);
  const invited = results.filter((r) => r.outcome === "invited").map((r) => r.user_id);
  if (!created && added.length) {
    const names = await namesOf(added);
    await systemMessage(conversationId, `${names.join(", ")} ${added.length === 1 ? "was" : "were"} added by ${myName}`);
  }
  // "Added to a group" comes from the database (notify_group_membership).
  for (const id of invited) {
    notifyUser(id, "Group invite", `${myName} invited you to join "${groupName}"`, "group_invite", { screen: "message_requests" });
  }
}

/** People you follow who follow you back: they're added, everyone else is invited. */
export async function mutualFollowIds(myId) {
  const [a, b] = await Promise.all([
    supabase.from("follows").select("following_id").eq("follower_id", myId),
    supabase.from("follows").select("follower_id").eq("following_id", myId),
  ]);
  const following = new Set((a.data || []).map((r) => r.following_id));
  return new Set((b.data || []).map((r) => r.follower_id).filter((id) => following.has(id)));
}

export async function createGroup({ me, userIds, name, description }) {
  const res = await rpc("create_group_with_invites", {
    p_user_ids: userIds, p_group_name: name.trim(), p_group_description: description?.trim() || null, p_group_avatar: null,
  }, "Couldn't create the group");
  const results = res?.results || [];
  if (res?.conversation_id) await afterGroupChanges(res.conversation_id, name.trim(), results, me?.display_name || "Someone", true);
  return { conversationId: res?.conversation_id ? String(res.conversation_id) : null, summary: addSummary(results) };
}

export async function addOrInviteMembers({ me, conversation, userIds }) {
  const rows = await rpc("add_or_invite_group_members", { p_conversation_id: conversation.id, p_user_ids: userIds }, "Couldn't add them");
  await afterGroupChanges(conversation.id, conversation.group_name || "Group chat", rows || [], me?.display_name || "Someone", false);
  return addSummary(rows || []);
}

export async function updateGroupInfo(conversationId, changes) {
  const { error } = await supabase.from("conversations").update({ ...changes, updated_at: nowIso() }).eq("id", conversationId);
  if (error) throw await fail(error, "Couldn't update the group");
}

export async function setGroupPhoto(conversationId, file) {
  const url = await uploadCommunityImage(file, conversationId, "icon");
  await updateGroupInfo(conversationId, { group_avatar: url });
  return url;
}

async function groupRow(conversationId) {
  const { data, error } = await supabase.from("conversations").select("group_admins, group_creator_id, group_name, invite_link").eq("id", conversationId).single();
  if (error) throw await fail(error, "Couldn't load the group");
  return data;
}

export async function setGroupAdmin(conversation, userId, on) {
  const conv = await groupRow(conversation.id);
  const admins = new Set(conv.group_admins || []);
  if (on) admins.add(userId); else admins.delete(userId);
  // The database tells them (notify_group_admins_changed).
  await updateGroupInfo(conversation.id, { group_admins: [...admins] });
}

export async function removeGroupMember(conversation, member, me) {
  const { error } = await supabase.from("conversation_participants").delete().eq("conversation_id", conversation.id).eq("user_id", member.user_id);
  if (error) throw await fail(error, "Couldn't remove them");
  await updateGroupInfo(conversation.id, {}).catch(() => {});
  const name = member.display_name || "Someone";
  const by = me?.display_name || "Someone";
  // The database tells them (notify_group_membership).
  await systemMessage(conversation.id, `${name} was removed by ${by}`);
}

/** Leave a group, handing over admin and creator roles first (the app's leaveGroupChat). */
export async function leaveGroup(conversation, myId, myName) {
  const conv = await groupRow(conversation.id);
  const { data: parts } = await supabase.from("conversation_participants").select("user_id, joined_at").eq("conversation_id", conversation.id);
  if ((parts || []).length <= 1) {
    await deleteConversationForEveryone(conversation.id);
    return;
  }
  const others = (parts || []).filter((p) => p.user_id !== myId).sort((a, b) => String(a.joined_at || "").localeCompare(String(b.joined_at || "")));
  const admins = (conv.group_admins || []).filter((id) => id !== myId);
  const wasCreator = conv.group_creator_id === myId;
  const wasAdmin = (conv.group_admins || []).includes(myId);
  if ((wasAdmin || wasCreator) && !admins.length && others.length) admins.push(others[0].user_id);
  if (wasAdmin || wasCreator) {
    await updateGroupInfo(conversation.id, { group_admins: admins, ...(wasCreator && admins.length ? { group_creator_id: admins[0] } : {}) });
  }
  await systemMessage(conversation.id, `${myName || "Someone"} left`);
  const { error } = await supabase.from("conversation_participants").delete().eq("conversation_id", conversation.id).eq("user_id", myId);
  if (error) throw await fail(error, "Couldn't leave the group");
}

/** 12 characters from a secure random source, like the app's secureInviteCode. */
function inviteCode() {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => abc[b % abc.length]).join("");
}

export async function createInviteLink(conversation, myId) {
  const conv = await groupRow(conversation.id);
  if (!(conv.group_admins || []).includes(myId) && conv.group_creator_id !== myId) throw new Error("Only admins can make invite links.");
  const code = inviteCode();
  const expires = new Date(Date.now() + 7 * 86400000).toISOString();
  const { error } = await supabase.from("group_invites").insert({
    code, conversation_id: conversation.id, group_name: conv.group_name || "Group Chat", created_by: myId,
    expires_at: expires, is_active: true, used_count: 0,
  });
  if (error) throw await fail(error, "Couldn't make the invite link");
  await updateGroupInfo(conversation.id, { invite_link: code, invite_link_expires_at: expires });
  return code;
}

export async function revokeInviteLink(conversation, myId) {
  const conv = await groupRow(conversation.id);
  if (!conv.invite_link) return;
  await supabase.from("group_invites").update({ is_active: false, revoked_at: nowIso(), revoked_by: myId }).eq("code", conv.invite_link);
  await updateGroupInfo(conversation.id, { invite_link: null, invite_link_expires_at: null });
}

/** Pending invites of a group (admins see these), with names. */
export async function pendingInvites(conversationId) {
  const { data } = await supabase.from("group_member_invites")
    .select("id, invitee_id, created_at, expires_at")
    .eq("conversation_id", conversationId).eq("status", "pending").gt("expires_at", nowIso());
  const list = data || [];
  if (!list.length) return [];
  const { data: users } = await supabase.from("users").select("firebase_uid, display_name, username, avatar_url").in("firebase_uid", list.map((r) => r.invitee_id));
  const byId = Object.fromEntries((users || []).map((u) => [u.firebase_uid, u]));
  return list.map((r) => ({ ...r, display_name: byId[r.invitee_id]?.display_name || byId[r.invitee_id]?.username || "User", avatar_url: byId[r.invitee_id]?.avatar_url }));
}

/** What an invite link opens (group_invite_preview), or null when it isn't valid. */
export async function previewGroupInvite(code) {
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(code || "")) return null;
  const data = await rpc("group_invite_preview", { p_code: code }, "Couldn't open this invite");
  return (Array.isArray(data) ? data[0] : data) || null;
}

/** Join a group with its invite link; returns the chat's id. The server adds you (redeem_group_invite_slot). */
export async function joinGroupByLink(code) {
  const res = await rpc("redeem_group_invite_slot", { p_code: code }, "Couldn't join the group");
  if (!res?.success) throw new Error(res?.reason || "This invite link isn't valid anymore.");
  return String(res.conversationId);
}

export const cancelGroupInvite = (inviteId) => rpc("cancel_group_invite", { p_invite_id: inviteId }, "Couldn't cancel the invite");

// ── Requests: message requests and group invites ─────────────────────────────

export async function fetchRequests(myId) {
  const [{ data: dms }, invites] = await Promise.all([
    supabase.from("dm_requests").select("*").eq("to_user_id", myId).eq("status", "pending").order("created_at", { ascending: false }),
    rpc("my_group_invites", {}, "Couldn't load group invites").catch(() => []),
  ]);
  const monthAgo = Date.now() - 30 * 86400000;
  const active = (dms || []).filter((r) => !r.expires_at ? new Date(r.created_at).getTime() > monthAgo : new Date(r.expires_at) > new Date());
  return { dms: active, groups: invites || [] };
}

export async function requestCount(myId) {
  const r = await fetchRequests(myId).catch(() => ({ dms: [], groups: [] }));
  return r.dms.length + r.groups.length;
}

export async function acceptDmRequest(request) {
  const id = await rpc("accept_dm_request", { p_request_id: request.id }, "Couldn't accept the request");
  notifyUser(request.from_user_id, `${request.to_user_name || "Someone"} accepted your message request`,
    `You can now chat with ${request.to_user_name || "them"}`, "dm_request_accepted",
    { conversationId: String(id), screen: "chat", otherUserId: request.to_user_id, otherUserName: request.to_user_name || "", otherUserAvatar: request.to_user_avatar || "" });
  return String(id);
}

export async function declineDmRequest(request) {
  const { error } = await supabase.from("dm_requests").update({ status: "declined", responded_at: nowIso() }).eq("id", request.id);
  if (error) throw await fail(error, "Couldn't decline the request");
}

export async function respondGroupInvite(invite, accept, myName) {
  const id = await rpc("respond_group_invite", { p_invite_id: invite.invite_id, p_accept: accept }, accept ? "Couldn't join the group" : "Couldn't decline the invite");
  if (accept) await systemMessage(invite.conversation_id, `${myName || "Someone"} joined`);
  return id ? String(id) : invite.conversation_id;
}

/** A pending request either way between two people, or null. */
export async function pendingRequestBetween(myId, otherId) {
  const [a, b] = await Promise.all([
    supabase.from("dm_requests").select("id, from_user_id").eq("from_user_id", myId).eq("to_user_id", otherId).eq("status", "pending").limit(1),
    supabase.from("dm_requests").select("id, from_user_id").eq("from_user_id", otherId).eq("to_user_id", myId).eq("status", "pending").limit(1),
  ]);
  return a.data?.[0] || b.data?.[0] || null;
}

/** Send a message request (the app's sendDmRequest, used from community members). */
export async function sendDmRequest({ me, to, text }) {
  const message = text.trim();
  if (!message) throw new Error("Write a message first.");
  if (message.length > 500) throw new Error("Requests can be up to 500 characters.");
  const blocked = await supabase.rpc("users_blocked_either", { user_a: me.firebase_uid, user_b: to.firebase_uid });
  if (blocked.data === true) throw new Error("Messaging is unavailable between you and this person.");
  if (await pendingRequestBetween(me.firebase_uid, to.firebase_uid)) throw new Error("There's already a request between you two.");
  if (await existingConversationId(me.firebase_uid, to.firebase_uid)) throw new Error("You already have a chat with them.");
  const { data, error } = await supabase.from("dm_requests").insert({
    from_user_id: me.firebase_uid, from_user_name: me.display_name || "User", from_username: me.username || null,
    from_user_avatar: me.avatar_url || null, from_user_verified: !!me.is_verified,
    to_user_id: to.firebase_uid, to_user_name: to.display_name || to.username || "User", to_username: to.username || null,
    to_user_avatar: to.avatar_url || null, to_user_verified: !!to.is_verified,
    initial_message: message, status: "pending",
    mutual_communities: [], mutual_friends: [], mutual_communities_count: 0, mutual_friends_count: 0,
  }).select("id").single();
  if (error) throw await fail(error, "Couldn't send the request");
  notifyUser(to.firebase_uid, `Message Request from ${me.display_name || "someone"}`, message.slice(0, 200), "dm_request", { requestId: data.id, screen: "dm_requests" });
  return data.id;
}
