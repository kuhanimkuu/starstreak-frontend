import { supabase } from "../../lib/supabase";
import { shrinkImage } from "../../lib/image";

/**
 * People and your own account, as the app (features/profile, features/badges):
 * following, follow lists, profile editing, badges, notification preferences,
 * email / password, your data and deleting your account.
 */

async function fail(error, fallback) {
  let msg = error?.message || fallback;
  try {
    const body = await error?.context?.json?.();
    if (body?.error) msg = body.error;
  } catch { /* not JSON */ }
  return new Error(msg || fallback);
}
async function invoke(fn, body, fallback) {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) throw await fail(error, fallback);
  return data;
}

const PERSON = "firebase_uid, username, display_name, avatar_url, is_verified, follower_count";

// ── Following ────────────────────────────────────────────────────────────────

/** user-follow / user-unfollow (the database notifies the person followed). */
export const followUser = (userId) => invoke("user-follow", { userId }, "Couldn't follow");
export const unfollowUser = (userId) => invoke("user-unfollow", { userId }, "Couldn't unfollow");

/** "followers" | "following" of a person, newest first. */
export async function followList(userId, which, offset = 0) {
  const mine = which === "followers" ? "following_id" : "follower_id";
  const theirs = which === "followers" ? "follower_id" : "following_id";
  const { data, error } = await supabase.from("follows").select(`${theirs}, created_at`).eq(mine, userId)
    .order("created_at", { ascending: false }).range(offset, offset + 49);
  if (error) throw await fail(error, "Couldn't load the list");
  const ids = (data || []).map((r) => r[theirs]);
  if (!ids.length) return [];
  const { data: rows } = await supabase.from("users").select(PERSON).in("firebase_uid", ids).eq("is_deleted", false);
  const byId = new Map((rows || []).map((u) => [u.firebase_uid, u]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

// ── Your profile ─────────────────────────────────────────────────────────────

const MY_COLUMNS =
  "firebase_uid, email, display_name, username, avatar_url, anonymous_name, bio, course, year, company, job_title, " +
  "default_anonymous_mode, notification_preferences, account_privacy, blocked_users, muted_users, created_at";

export async function fetchMyAccount() {
  const { data, error } = await supabase.from("me").select(MY_COLUMNS).maybeSingle();
  if (error) throw await fail(error, "Couldn't load your account");
  return data;
}

/** Your own row (the app's ProfileProvider.updateProfile): name, username, bio, photo… */
export async function updateMyProfile(myId, fields) {
  const { error } = await supabase.from("users").update(fields).eq("firebase_uid", myId);
  if (error) {
    const s = `${error.message} ${error.code}`;
    if (/username/i.test(s) && /unique|duplicate|23505/i.test(s)) throw new Error("That username is taken.");
    throw await fail(error, "Failed to update profile");
  }
}

/** A new profile photo: 512 px, avatars/<you>/<id>.jpg (same as profile set-up). */
export async function uploadAvatar(myId, file) {
  if (!file.type.startsWith("image/")) throw new Error("Pick a photo.");
  if (file.size > 15 * 1024 * 1024) throw new Error("That photo is too big.");
  const small = await shrinkImage(file, { max: 512 });
  if (small.size > 5 * 1024 * 1024) throw new Error("That photo is too big (5 MB max).");
  const ext = small.type === "image/gif" ? "gif" : small.type === "image/png" ? "png" : "jpg";
  const path = `${myId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("avatars").upload(path, small, { contentType: small.type, upsert: false });
  if (error) throw await fail(error, "Couldn't upload the photo");
  return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}

export async function checkUsername(name) {
  const { data } = await supabase.rpc("check_username", { p_username: name });
  return typeof data === "string" ? data : "ok";
}

// ── Notification preferences (users.notification_preferences) ──────────────

export const NOTIFICATION_GROUPS = [
  { title: "For You", items: { picks: "A few posts picked for you, up to 3 times a day" } },
  { title: "Social Interactions", items: { like: "Likes on your posts", comment: "Comments on your posts", reply: "Replies to your comments", mention: "When someone mentions you", follow: "New followers", followBack: "When someone follows you back" } },
  { title: "Communities", items: { communityInvite: "Community invitations", communityJoined: "When you join a community", communityNotice: "Community notices", communityMembershipApproved: "Membership approvals", flashCommunityAboutToExpire: "Flash about to end", flashCommunityExpired: "Flash community expired", trendingCommunityNearby: "Trending communities nearby", recommendedCommunity: "Community recommendations" } },
  { title: "Messages", items: { dmRequest: "Message requests", dmRequestAccepted: "Request accepted" } },
  { title: "Posts", items: { postShared: "When your post is shared", postSaved: "When your post is saved" } },
  { title: "Security", items: { newDeviceLogin: "Login from new device", suspiciousLogin: "Suspicious login activity", passwordChanged: "Password changed" } },
  { title: "System", items: { systemNotice: "System announcements", universityNotice: "University notices", dailyDigest: "Daily activity digest" } },
];
// On unless switched off, except these (as the app's defaults).
const OFF_BY_DEFAULT = new Set(["postSaved"]);
export const prefOn = (prefs, key) => (prefs && typeof prefs[key] === "boolean" ? prefs[key] : !OFF_BY_DEFAULT.has(key));

// ── Email and password ───────────────────────────────────────────────────────

/** Step 1: emails a code to the new address (and the current one if "secure email change" is on). */
export async function requestEmailChange(email) {
  const { error } = await supabase.auth.updateUser({ email: email.trim().toLowerCase() });
  if (error) {
    const m = (error.message || "").toLowerCase();
    if (m.includes("already") || m.includes("registered")) throw new Error("That email is already used by another account.");
    if (m.includes("rate") || m.includes("seconds")) throw new Error("Please wait a minute before asking for another code.");
    throw new Error("Couldn't send the code. Please try again.");
  }
}

/** Step 2: returns "done" or "needs_current_code". */
export async function confirmEmailChange(email, newCode, currentCode = null) {
  const auth = supabase.auth;
  const { data: { user } } = await auth.getUser();
  const target = email.trim().toLowerCase();
  const { error } = await auth.verifyOtp({ email: target, token: newCode.trim(), type: "email_change" });
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? "That code is wrong or has expired." : "Couldn't change the email. Please try again.");
  if (currentCode && user?.email) {
    const { error: e2 } = await auth.verifyOtp({ email: user.email, token: currentCode.trim(), type: "email_change" });
    if (e2) throw new Error("The code from your current email is wrong or has expired.");
  }
  const { data: { user: after } } = await auth.getUser();
  return after?.email?.toLowerCase() === target ? "done" : "needs_current_code";
}

export async function setPassword(password) {
  if (password.length < 8) throw new Error("Use at least 8 characters.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.message || "Couldn't save the password.");
}

// ── Your data ────────────────────────────────────────────────────────────────

/** Download my data (user-export-data) as a JSON file. */
export async function downloadMyData() {
  const data = await invoke("user-export-data", {}, "Couldn't prepare your data. Please try again.");
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `starstreak-data-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Deletes everything (user-delete-account), then signs out. */
export async function deleteMyAccount() {
  await supabase.auth.refreshSession().catch(() => {});
  await invoke("user-delete-account", {}, "Failed to delete account. Please try again.");
  await supabase.auth.signOut();
}

// ── Badges ───────────────────────────────────────────────────────────────────

export async function profileBadges(userId, limit = 60) {
  const { data } = await supabase.rpc("profile_badges", { p_user_id: userId, p_limit: limit });
  return data || [];
}
export async function badgeCatalog() {
  const { data } = await supabase.rpc("badge_catalog");
  return data || [];
}
/** Up to 3 badges on show. */
export async function setShowcase(ids) {
  const { error } = await supabase.rpc("set_badge_showcase", { p_ids: ids });
  if (error) throw await fail(error, "Couldn't save your showcase");
}
/** The one badge shown next to your name (null to clear). */
export async function setFeatured(userBadgeId) {
  const { error } = await supabase.rpc("set_featured_badge", { p_user_badge_id: userBadgeId });
  if (error) throw await fail(error, "Couldn't change your badge");
}

const featuredCache = new Map();
/** The badge each person chose to show next to their name. */
export async function featuredBadges(userIds) {
  const need = [...new Set(userIds.filter((id) => id && !featuredCache.has(id)))];
  if (need.length) {
    const { data } = await supabase.rpc("featured_badges", { p_user_ids: need });
    for (const id of need) featuredCache.set(id, null);
    for (const r of data || []) featuredCache.set(r.user_id, r);
  }
  return Object.fromEntries(userIds.map((id) => [id, featuredCache.get(id) || null]));
}

/** New badges you haven't seen yet (the app's BadgeCelebrator). */
export async function unseenBadges() {
  const { data } = await supabase.rpc("my_unseen_badges");
  return data || [];
}
export async function markBadgesSeen(ids) {
  if (ids.length) await supabase.rpc("mark_badges_seen", { p_ids: ids });
}

// ── A person's communities and Flashes (the app's profile sections) ─────────

/** Communities and Flashes someone is in, as far as you're allowed to see them. */
export async function profileSpaces(userId) {
  const [{ data: cm }, { data: fm }] = await Promise.all([
    supabase.from("community_members").select("community_id").eq("user_id", userId).eq("is_banned", false).limit(500),
    supabase.from("flash_community_members").select("community_id").eq("user_id", userId).eq("is_banned", false).limit(500),
  ]);
  const cIds = [...new Set((cm || []).map((r) => r.community_id))];
  const fIds = [...new Set((fm || []).map((r) => r.community_id))];
  const [{ data: communities }, { data: flashes }] = await Promise.all([
    cIds.length
      ? supabase.from("communities").select("id, name, image_url, member_count, creator_id, admins, moderators, type, visibility, is_flash")
        .in("id", cIds).eq("is_archived", false)
      : Promise.resolve({ data: [] }),
    fIds.length
      ? supabase.from("flash_communities").select("id, name, image_url, member_count, creator_id, admins, moderators, expires_at, starts_at, flash_trigger, is_archived")
        .in("id", fIds).order("expires_at", { ascending: false }).limit(50)
      : Promise.resolve({ data: [] }),
  ]);
  return {
    communities: (communities || []).filter((c) => !c.is_flash).sort((a, b) => (b.member_count || 0) - (a.member_count || 0)),
    flashes: flashes || [],
  };
}
