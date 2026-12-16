import { supabase } from "../../lib/supabase";

/**
 * Creator items, as the app (features/creators): people and hosts upload
 * sticker packs and avatar pictures into their own storage folder. New items
 * work at once in the creator's own space; going public needs a team review;
 * reports hide them. ownerKind: "user" | "community" | "flash".
 */

async function rpc(fn, params, fallback) {
  const { data, error } = await supabase.rpc(fn, params);
  if (error) throw new Error(error.message || fallback);
  return data;
}

const TYPES = { "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/jpeg": "jpeg" };

/** Upload into your own folder of "stickers" or "avatars" (…/<you>/creator/<time>.<ext>). */
export async function uploadCreatorFile(bucket, file) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in first");
  const ext = TYPES[file.type];
  if (!ext) throw new Error(bucket === "stickers" ? "Stickers are PNG, WebP or GIF images." : "Pick a JPEG, PNG, WebP or GIF image.");
  if (bucket === "stickers" && file.type === "image/jpeg") throw new Error("Stickers are PNG, WebP or GIF images.");
  if (bucket === "stickers" && file.size > 1024 * 1024) throw new Error("Each sticker must be under 1 MB.");
  if (bucket === "avatars" && file.size > 5 * 1024 * 1024) throw new Error("Avatars must be under 5 MB.");
  const path = `${user.id}/creator/${Date.now()}${Math.floor(Math.random() * 1000)}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message || "Couldn't upload that");
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

export const createStickerPack = (ownerKind, ownerId, name, urls) =>
  rpc("create_sticker_pack", { p_owner_kind: ownerKind, p_owner_id: ownerId, p_name: name, p_urls: urls }, "Couldn't make the pack");
export const createAvatarItem = (ownerKind, ownerId, name, url) =>
  rpc("create_avatar_item", { p_owner_kind: ownerKind, p_owner_id: ownerId, p_name: name, p_url: url }, "Couldn't add the avatar");

/** Packs I can use (official, mine, my spaces', public approved). */
export async function usableStickerPacks() {
  const { data } = await supabase.rpc("usable_sticker_packs");
  return Array.isArray(data) ? data : [];
}
export async function usableAvatarItems() {
  const { data } = await supabase.rpc("usable_avatar_items");
  return Array.isArray(data) ? data : [];
}

/** type: "sticker_pack" | "avatar" */
export const deleteCreatorItem = (type, id) => rpc("delete_creator_item", { p_type: type, p_id: id }, "Couldn't delete it");
export const requestPublic = (type, id) => rpc("request_creator_public", { p_type: type, p_id: id }, "Couldn't send it for review");
export const reportCreatorItem = (type, id, reason) => rpc("report_creator_item", { p_type: type, p_id: id, p_reason: reason }, "Couldn't send the report");
/** A host badge's own picture (null to go back to the template). */
export const setBadgeArt = (badgeId, url) => rpc("host_set_badge_art", { p_id: badgeId, p_art_url: url }, "Couldn't save the picture");
