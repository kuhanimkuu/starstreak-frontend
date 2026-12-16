import { supabase } from "../../lib/supabase";
import { notifyUser } from "./adapters";
import { setSpaceLocation, isLocationBased, loadMyLocation, refreshFromIp } from "./location";

/**
 * Communities, as the app (features/communities): discovery, creating every
 * kind, settings, members and roles, invites, subcommunities, notices, polls,
 * Quick Flashes, moderation and analytics. Same tables, functions and edge
 * functions as the phone app.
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
async function rpc(fn, params, fallback) {
  const { data, error } = await supabase.rpc(fn, params);
  if (error) throw await fail(error, fallback);
  return data;
}

export const COMMUNITY_COLUMNS =
  "id, name, description, type, category, tags, image_url, cover_image_url, member_count, members, admins, " +
  "moderators, banned_users, pending_join_requests, visibility, requires_approval, posting_permission, " +
  "allow_anonymous, allow_comments, allow_poll_voting, allow_reactions, allow_sharing, allow_subcommunities, " +
  "subcommunity_creation_permission, is_archived, parent_community_id, is_pending, is_approved, created_at, creator_id, " +
  "max_member_limit, discussion_layout, quick_reactions, verification_tier, region_scope, country_code, region_code, " +
  "latitude, longitude, location_name, location_radius, short_id";

export const COMMUNITY_TYPES = [
  { id: "public", label: "Public", body: "Anyone can find and join it." },
  { id: "private", label: "Private", body: "Invite only. People join with an invite link." },
  { id: "local", label: "Local", body: "For people nearby: a circle of 1, 5, 10 or 25 km." },
  { id: "regional", label: "Regional", body: "For people who live in a county or country." },
];

export const POSTING_PERMISSIONS = [
  { id: "everyone", label: "Everyone", body: "All members can post" },
  { id: "membersOnly", label: "Members Only", body: "Only verified members" },
  { id: "adminsOnly", label: "Admins & moderators only", body: "Only the team posts" },
  { id: "readOnly", label: "Read Only", body: "Locked - no new posts" },
];

export const SUBCOMMUNITY_PERMISSIONS = [
  { id: "anyone", label: "Anyone", body: "All members can create" },
  { id: "restricted", label: "Requires Approval", body: "Must be approved by moderator" },
  { id: "adminsOnly", label: "Admins Only", body: "Only admins can create" },
];

const byOrder = (ids) => (a, b) => ids.indexOf(a.id) - ids.indexOf(b.id);

// ── Discovery ────────────────────────────────────────────────────────────────

/** The app's ranking (rank_communities) with a reason per community; null when unavailable. */
export async function rankedCommunities({ category = null, limit = 40 } = {}) {
  const { data, error } = await supabase.rpc("rank_communities", { p_limit: limit, p_category: category, p_include_joined: false, p_exclude: [] });
  if (error || !data?.length) return null;
  const ids = data.map((r) => r.community_id);
  const reasons = new Map(data.map((r) => [r.community_id, r.reason]));
  const { data: rows } = await supabase.from("communities").select(COMMUNITY_COLUMNS).in("id", ids).eq("is_archived", false);
  return (rows || []).sort(byOrder(ids)).map((c) => ({ ...c, rank_reason: reasons.get(c.id) || null }));
}

/** Local communities near your area (from your connection), as the app's Nearby section. */
export async function nearbyCommunities(radiusKm = 25) {
  const loc = (await loadMyLocation().catch(() => null)) || (await refreshFromIp().catch(() => null));
  const lat = loc?.current_lat ?? null;
  const lng = loc?.current_lng ?? null;
  if (lat == null || lng == null) return [];
  const { data } = await supabase.rpc("get_nearby_communities", { lat, lng, radius_meters: radiusKm * 1000, result_limit: 20 });
  return (data || []).filter((c) => !c.is_archived);
}

/** Search by name, with optional type and category filters. */
export async function searchCommunities({ q = "", type = null, category = null } = {}) {
  let query = supabase.from("communities").select(COMMUNITY_COLUMNS).eq("is_archived", false).is("parent_community_id", null);
  if (category) query = query.eq("category", category);
  if (type) query = query.eq("type", type);
  if (q.trim()) query = query.ilike("name", `%${q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  const { data, error } = await query.order("member_count", { ascending: false }).limit(40);
  if (error) throw await fail(error, "Couldn't load communities");
  return data || [];
}

// ── Creating and editing ─────────────────────────────────────────────────────

const IMAGE_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** A community picture, in the app's folders: <community>/icon|cover/<id>.ext. */
export async function uploadCommunityImage(file, communityId, kind = "icon") {
  if (!IMAGE_EXT[file.type]) throw new Error("Only JPEG, PNG, WebP or GIF images.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Images must be under 10 MB.");
  const path = `${communityId}/${kind}/${crypto.randomUUID()}.${IMAGE_EXT[file.type]}`;
  const { error } = await supabase.storage.from("communities").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw await fail(error, "Couldn't upload the image");
  return supabase.storage.from("communities").getPublicUrl(path).data.publicUrl;
}

/**
 * Create a community (community-create, same body as the app), then its
 * picture and, for Local / Regional, its location. Returns { id, warning }.
 */
export async function createCommunity(f) {
  const name = f.name.trim();
  if (name.length < 3 || name.length > 100) throw new Error("Names are 3–100 characters.");
  if ((f.description || "").length > 2000) throw new Error("Descriptions are up to 2,000 characters.");
  const visibility = f.type === "private" ? "inviteOnly" : f.limited ? "limited" : "public";
  const data = await invoke("community-create", {
    name,
    description: f.description?.trim() || "",
    type: f.type,
    visibility,
    category: f.category || "",
    tags: f.tags || [],
    settings: {
      requiresApproval: !!f.requiresApproval,
      postingPermission: "everyone",
      allowAnonymous: f.allowAnonymous !== false,
      allowSubcommunities: true,
      allowComments: true,
      allowPollVoting: true,
      allowReactions: true,
      allowSharing: true,
    },
  }, "Couldn't create the community");
  const id = data?.community?.id;
  if (!id) throw new Error("Couldn't create the community");
  const warnings = [];
  if (f.icon) {
    try {
      const iconUrl = await uploadCommunityImage(f.icon, id, "icon");
      await invoke("community-update", { communityId: id, iconUrl }, "Couldn't save the picture");
    } catch (e) {
      warnings.push(`The picture wasn't saved: ${e.message}`);
    }
  }
  if (isLocationBased(f.type) && f.location) {
    try {
      await setSpaceLocation("community", id, f.type, f.location);
    } catch (e) {
      warnings.push(`The location was not saved. ${e.message} You can set it in Settings.`);
    }
  }
  if (f.limited && f.maxMembers) {
    await supabase.from("communities").update({ max_member_limit: Number(f.maxMembers) }).eq("id", id);
  }
  return { id, warning: warnings.join(" ") || null };
}

/** Name, description, pictures, category, tags and the on/off settings (community-update). */
export function updateCommunity(communityId, body) {
  return invoke("community-update", { communityId, ...body }, "Failed to update.");
}

/** Settings the app writes straight to the row (admins only, checked by the database). */
export async function updateCommunityFields(communityId, fields) {
  const { error } = await supabase.from("communities").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", communityId);
  if (error) throw await fail(error, "Failed to update setting.");
}

export const deleteCommunity = (communityId) => invoke("community-delete", { communityId }, "Failed to delete community.");

// ── Members and roles ────────────────────────────────────────────────────────

/** action: add_moderator | remove_moderator | promote_to_admin | remove_admin */
export const changeRole = (communityId, userId, action) =>
  invoke("community-update-role", { communityId, userId, action }, "Couldn't change the role");
export const removeMember = (communityId, userId) =>
  invoke("community-remove-member", { communityId, userId }, "Failed to remove member.");

// ── Invite links ─────────────────────────────────────────────────────────────

export async function createInviteLink(communityId, expiryHours = 168, maxUses = 100) {
  const code = await rpc("create_community_invite", { p_community_id: communityId, p_expiry_hours: expiryHours, p_max_uses: maxUses }, "Error generating link");
  return `${window.location.origin}/join/${code}`;
}
export const previewInvite = (code) => rpc("community_invite_preview", { p_code: code }, "This invite link isn't valid");
export const redeemInvite = (code) => rpc("redeem_community_invite", { p_code: code }, "Couldn't join with this invite");

// ── Subcommunities ───────────────────────────────────────────────────────────

const SUB_COLUMNS = "id, name, description, image_url, member_count, members, creator_id, is_pending, is_approved, type, visibility, created_at";

export async function fetchSubcommunities(parentId) {
  const { data } = await supabase.from("communities").select(SUB_COLUMNS)
    .eq("parent_community_id", parentId).eq("is_archived", false).eq("is_approved", true)
    .order("member_count", { ascending: false }).limit(50);
  return data || [];
}
export async function fetchPendingSubcommunities(parentId) {
  const { data } = await supabase.from("communities").select(SUB_COLUMNS)
    .eq("parent_community_id", parentId).eq("is_pending", true).order("created_at", { ascending: false }).limit(50);
  return data || [];
}
export function createSubcommunity(parent, f) {
  return invoke("community-create-subcommunity", {
    parentId: parent.id,
    name: f.name.trim(),
    description: f.description?.trim() || "",
    type: parent.type || "public",
    visibility: parent.visibility || "public",
    category: parent.category || "",
    tags: [],
  }, "Couldn't create the subcommunity");
}
export const approveSubcommunity = (communityId, subcommunityId) =>
  invoke("community-approve-subcommunity", { communityId, subcommunityId }, "Failed to approve subcommunity.");
export const rejectSubcommunity = (communityId, subcommunityId) =>
  invoke("community-reject-subcommunity", { communityId, subcommunityId }, "Failed to reject subcommunity.");
export const deleteSubcommunity = (parentId, subcommunityId) =>
  invoke("community-delete-subcommunity", { parentId, subcommunityId }, "Couldn't delete the subcommunity");

// ── Notices ──────────────────────────────────────────────────────────────────

export const NOTICE_PRIORITIES = [
  { id: "normal", label: "Normal" },
  { id: "important", label: "Important" },
  { id: "emergency", label: "Emergency" },
];

const noticeTable = (isFlash) => (isFlash ? ["flash_community_notices", "flash_community_id"] : ["community_notices", "community_id"]);

/** A community's notices (or a Flash's, from flash_community_notices). */
export async function fetchNotices(communityId, isFlash = false) {
  const [table, col] = noticeTable(isFlash);
  const { data, error } = await supabase.from(table).select("*")
    .eq(col, communityId).eq("is_active", true).eq("is_archived", false)
    .order("created_at", { ascending: false }).limit(30);
  if (error) throw await fail(error, "Couldn't load notices");
  const now = Date.now();
  return (data || [])
    .filter((n) => !n.expires_at || new Date(n.expires_at).getTime() > now)
    .sort((a, b) => Number(!!b.is_pinned) - Number(!!a.is_pinned));
}

/** Starstreak's own notices and verified communities' (the app's notice inbox). */
export async function fetchFeedNotices() {
  const { data } = await supabase.from("community_notices").select("*")
    .in("notice_type", ["system", "verifiedCommunity"]).eq("is_active", true).eq("is_archived", false)
    .order("created_at", { ascending: false }).limit(30);
  return data || [];
}

export function markNoticeViewed(noticeId, myId) {
  if (myId) supabase.rpc("notice_mark_viewed", { p_notice_id: noticeId, p_user_id: myId }).then(() => {});
}

export async function createNotice(community, me, myId, f, isFlash = false) {
  const id = crypto.randomUUID();
  const [table, col] = noticeTable(isFlash);
  const { error } = await supabase.from(table).insert({
    id,
    title: f.title.trim(),
    content: f.content.trim(),
    image_url: f.imageUrl?.trim() || null,
    author_id: myId,
    author_name: me?.display_name || "Unknown",
    author_avatar_url: me?.avatar_url || null,
    notice_type: !isFlash && f.showInFeed && community.verification_tier && community.verification_tier !== "unverified" ? "verifiedCommunity" : "internal",
    priority: f.priority || "normal",
    [col]: community.id,
    community_name: community.name,
    is_active: true,
    is_archived: false,
    is_pinned: !!f.isPinned,
    expires_at: f.expiresAt ? new Date(f.expiresAt).toISOString() : null,
  });
  if (error) throw await fail(error, "Couldn't post the notice");
  if (isFlash) return;
  notifyMembersOf(community.id, myId, {
    type: "notice",
    title: `New Notice in ${community.name}`,
    body: f.title.trim(),
    data: { noticeId: id, communityId: community.id, screen: "notice" },
  });
}

export async function deleteNotice(id, isFlash = false) {
  const { error } = await supabase.from(noticeTable(isFlash)[0]).delete().eq("id", id);
  if (error) throw await fail(error, "Couldn't delete the notice");
}

async function notifyMembersOf(communityId, myId, n) {
  try {
    const { data } = await supabase.from("community_members").select("user_id").eq("community_id", communityId).eq("is_banned", false).limit(2000);
    const ids = [...new Set((data || []).map((r) => r.user_id).filter((u) => u && u !== myId))];
    for (let i = 0; i < ids.length; i += 25) {
      await Promise.all(ids.slice(i, i + 25).map((u) => notifyUser(u, n)));
    }
  } catch {
    /* best effort */
  }
}

// ── Polls (standalone, community_polls) ──────────────────────────────────────

export async function fetchCommunityPolls(communityId) {
  const { data, error } = await supabase.from("community_polls").select("*")
    .eq("community_id", communityId).eq("is_standalone", true).order("created_at", { ascending: false }).limit(50);
  if (error) throw await fail(error, "Couldn't load polls");
  return data || [];
}

export async function createCommunityPoll(community, myId, { question, options, expiresAt }) {
  const ts = Date.now();
  const id = crypto.randomUUID();
  const { error } = await supabase.from("community_polls").insert({
    id,
    community_id: community.id,
    question: question.trim(),
    options: options.map((t, i) => ({ id: `${ts}_${i}`, text: t.trim(), votes: 0, voters: [] })),
    votes: {},
    created_by: myId,
    is_standalone: true,
    ...(expiresAt ? { expires_at: new Date(expiresAt).toISOString() } : {}),
  });
  if (error) throw await fail(error, "Failed to create poll");
  notifyMembersOf(community.id, myId, {
    type: "communityPoll",
    title: `New poll in ${community.name}`,
    body: question.trim(),
    data: { action_id: community.id, from_user_id: myId },
  });
  return id;
}

export async function voteCommunityPoll(communityId, pollId, optionId, myId) {
  await rpc("vote_on_official_poll", { p_poll_id: pollId, p_option_id: optionId, p_user_id: myId, p_community_id: communityId }, "Failed to vote on poll");
  const { data } = await supabase.from("community_polls").select("*").eq("id", pollId).maybeSingle();
  return data;
}

export async function deleteCommunityPoll(id) {
  const { error } = await supabase.from("community_polls").delete().eq("id", id);
  if (error) throw await fail(error, "Couldn't delete the poll");
}

// ── Flashes in a community ───────────────────────────────────────────────────

export async function communityFlashes(communityId) {
  const { data } = await supabase.rpc("community_flashes", { p_community_id: communityId, p_limit: 20 });
  return data || [];
}

export const QUICK_FLASH_DURATIONS = [
  { minutes: 60, label: "1 hour" },
  { minutes: 180, label: "3 hours" },
  { minutes: 360, label: "6 hours" },
  { minutes: 1440, label: "24 hours" },
];

/** "Start a Quick Flash": a live Flash for this community's members. Returns its id. */
export const startQuickFlash = (communityId, { name, description, minutes }) =>
  rpc("start_community_flash", { p_community_id: communityId, p_name: name.trim(), p_description: description?.trim() || null, p_duration_minutes: minutes }, "Couldn't start the Flash");

// ── Moderation and analytics ─────────────────────────────────────────────────

export async function fetchPendingReports(communityId) {
  const { data, error } = await supabase.from("content_reports")
    .select("id, content_type, content_id, reason, detailed_description, created_at, status, reporter_id")
    .eq("community_id", communityId).eq("status", "pending").order("created_at", { ascending: false }).limit(50);
  if (error) throw await fail(error, "Couldn't load reports");
  return data || [];
}

/** resolution: "resolved" | "dismissed" */
export async function handleReport(reportId, resolution, myId, notes = null) {
  const { error } = await supabase.from("content_reports").update({
    status: resolution, moderator_id: myId, moderator_notes: notes, resolved_at: new Date().toISOString(),
  }).eq("id", reportId);
  if (error) throw await fail(error, "Couldn't update the report");
}

export async function fetchCommunityAnalytics(communityId) {
  const { data } = await supabase.from("community_analytics").select("*").eq("community_id", communityId).maybeSingle();
  return data || null;
}
