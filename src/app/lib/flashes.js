import { supabase } from "../../lib/supabase";
import { setSpaceLocation, isLocationBased, loadMyLocation, refreshFromIp } from "./location";

/**
 * Flashes, as the app (features/flash): live, time-limited spaces for one
 * moment. Same tables, functions and edge functions as the phone app.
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

export const FLASH_COLUMNS =
  "id, name, description, type, category, tags, image_url, cover_image_url, member_count, members, admins, moderators, " +
  "banned_users, visibility, requires_approval, allow_anonymous, allow_subcommunities, expires_at, starts_at, flash_trigger, " +
  "flash_duration_seconds, flash_lifecycle_state, flash_decision_deadline, location_name, location_radius, latitude, longitude, " +
  "region_scope, country_code, region_code, is_archived, parent_community_id, host_community_id, created_at, creator_id, " +
  "max_member_limit, quick_reactions, short_id";

/** One accent colour per type (the app's flash_trigger_style.dart). */
export const FLASH_TYPES = [
  { id: "event", label: "Event", vibe: "Big night, big moments", from: "#FF6D1F", to: "#FFC23D" },
  { id: "meetup", label: "Meetup", vibe: "People in one place", from: "#A855F7", to: "#EC4899" },
  { id: "discussion", label: "Discussion", vibe: "Talk it through, live", from: "#22C55E", to: "#14B8A6" },
  { id: "emergency", label: "Emergency", vibe: "What's happening, right now", from: "#EF4444", to: "#F97316" },
];
export const flashType = (id) => FLASH_TYPES.find((t) => t.id === id) || FLASH_TYPES[0];

export const FLASH_DURATIONS = [
  { label: "Match · 2½h", seconds: 150 * 60 },
  { label: "Concert · 4h", seconds: 4 * 3600 },
  { label: "1h", seconds: 3600 },
  { label: "3h", seconds: 3 * 3600 },
  { label: "6h", seconds: 6 * 3600 },
  { label: "12h", seconds: 12 * 3600 },
  { label: "1 day", seconds: 24 * 3600 },
  { label: "3 days", seconds: 72 * 3600 },
  { label: "1 week", seconds: 168 * 3600 },
];

export const FLASH_REACH = [
  { id: "public", label: "Global", body: "Anyone anywhere can join." },
  { id: "regional", label: "Regional", body: "For people who live in a county or country." },
  { id: "local", label: "Local", body: "For people nearby." },
];

const byOrder = (ids) => (a, b) => ids.indexOf(a.id) - ids.indexOf(b.id);
const live = (f) => !f.is_archived && (!f.expires_at || new Date(f.expires_at) > new Date());

// ── Lists ────────────────────────────────────────────────────────────────────

/** Live Flashes, ranked by the app's engine (rank_flashes) with a reason; newest-ending first when unavailable. */
export async function liveFlashes(category = null) {
  const { data: ranked } = await supabase.rpc("rank_flashes", { p_limit: 60, p_category: category, p_include_joined: true, p_exclude: [] });
  if (ranked?.length) {
    const ids = ranked.map((r) => r.flash_id);
    const reasons = new Map(ranked.map((r) => [r.flash_id, r.reason]));
    const { data } = await supabase.from("flash_communities").select(FLASH_COLUMNS).in("id", ids);
    const rows = (data || []).filter((f) => live(f) && !f.parent_community_id).sort(byOrder(ids));
    if (rows.length) return rows.map((f) => ({ ...f, rank_reason: reasons.get(f.id) || null }));
  }
  let q = supabase.from("flash_communities").select(FLASH_COLUMNS).eq("is_archived", false).is("parent_community_id", null)
    .gt("expires_at", new Date().toISOString());
  if (category) q = q.eq("category", category);
  const { data, error } = await q.order("expires_at", { ascending: true }).limit(60);
  if (error) throw await fail(error, "Couldn't load Flashes");
  return (data || []).filter((f) => !f.starts_at || new Date(f.starts_at) <= new Date());
}

/** Scheduled Flashes that haven't started (upcoming_flashes), with Notify me state. */
export async function upcomingFlashes(limit = 20) {
  const { data } = await supabase.rpc("upcoming_flashes", { p_limit: limit });
  return Array.isArray(data) ? data : [];
}

/** Flashes near your area (flash-get-nearby, PostGIS). */
export async function nearbyFlashes(radiusKm = 25) {
  const loc = (await loadMyLocation().catch(() => null)) || (await refreshFromIp().catch(() => null));
  if (loc?.current_lat == null || loc?.current_lng == null) return [];
  try {
    const data = await invoke("flash-get-nearby", { latitude: loc.current_lat, longitude: loc.current_lng, radiusMeters: radiusKm * 1000, limit: 20 }, "");
    const list = data?.communities || data?.flashes || data?.data || [];
    return (Array.isArray(list) ? list : []).filter(live);
  } catch {
    const { data } = await supabase.rpc("get_nearby_flash_communities", { lat: loc.current_lat, lng: loc.current_lng, radius_meters: radiusKm * 1000, result_limit: 20 });
    return (data || []).filter(live);
  }
}

export async function myFlashes(myId) {
  const { data, error } = await supabase.from("flash_communities").select(FLASH_COLUMNS)
    .contains("members", [myId]).order("expires_at", { ascending: false }).limit(100);
  if (error) throw await fail(error, "Couldn't load your Flashes");
  return data || [];
}

export async function fetchFlashFull(id) {
  const { data, error } = await supabase.from("flash_communities").select(FLASH_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw await fail(error, "Couldn't load this Flash");
  return data;
}

export async function subFlashes(parentId) {
  const { data } = await supabase.from("flash_communities").select(FLASH_COLUMNS)
    .eq("parent_community_id", parentId).eq("is_archived", false).order("created_at", { ascending: false }).limit(30);
  return data || [];
}

// ── Creating ─────────────────────────────────────────────────────────────────

/**
 * Start (or schedule) a Flash — flash-create with the app's body — then save
 * its location for Local / Regional. Returns { id, warning }.
 */
export async function createFlash(f) {
  const name = f.name.trim();
  if (name.length < 3 || name.length > 100) throw new Error("Names are 3–100 characters.");
  const visibility = f.limited ? "limited" : f.inviteOnly ? "inviteOnly" : "public";
  const limit = f.limited ? Number(f.maxMembers) : null;
  if (f.limited && (!Number.isInteger(limit) || limit < 2 || limit > 100000)) throw new Error("Member limit must be between 2 and 100,000.");
  const data = await invoke("flash-create", {
    name,
    description: f.description?.trim() || "",
    type: f.reach || "public",
    trigger: f.trigger || "event",
    durationSeconds: f.seconds,
    category: f.category || "General",
    tags: f.tags || [],
    visibility,
    ...(f.point && !isLocationBased(f.reach) ? { latitude: f.point.latitude, longitude: f.point.longitude } : {}),
    ...(limit ? { maxMemberLimit: limit } : {}),
    ...(f.startsAt ? { startsAt: new Date(f.startsAt).toISOString() } : {}),
  }, "Failed. Please try again.");
  const id = data?.community?.id;
  if (!id) throw new Error("Failed. Please try again.");
  let warning = null;
  if (isLocationBased(f.reach) && f.location) {
    try {
      await setSpaceLocation("flash", id, f.reach, f.location);
    } catch (e) {
      warning = `Flash created, but the location was not saved. ${e.message}`;
    }
  }
  return { id, warning };
}

/** A smaller Flash inside a big one (flash-create-subcommunity-v2). */
export function createSubFlash(parent, f) {
  return invoke("flash-create-subcommunity-v2", {
    parentId: parent.id,
    name: f.name.trim(),
    description: f.description?.trim() || "",
    type: parent.type || "public",
    visibility: parent.visibility || "public",
    category: parent.category || "General",
    tags: [],
  }, "Couldn't create the sub-Flash");
}

// ── Schedule ─────────────────────────────────────────────────────────────────

export const toggleReminder = (flashId) => rpc("toggle_flash_reminder", { p_flash: flashId }, "Couldn't change the reminder");
export const scheduleInfo = (flashId) => supabase.rpc("flash_schedule_info", { p_flash: flashId }).then(({ data }) => data || null);
export const reschedule = (flashId, startsAt) => rpc("reschedule_flash", { p_flash: flashId, p_starts_at: new Date(startsAt).toISOString() }, "Couldn't change the time");

// ── Moments (90-second "Goal!" windows that give a badge) ────────────────────

export const MOMENT_PRESETS = [
  { kind: "goal", label: "Goal", emoji: "⚽" },
  { kind: "penalty", label: "Penalty", emoji: "🥅" },
  { kind: "red_card", label: "Red card", emoji: "🟥" },
  { kind: "half_time", label: "Half-time", emoji: "⏱️" },
  { kind: "stoppage_time", label: "Stoppage time", emoji: "⏳" },
];
export const momentNow = (flashId) => supabase.rpc("flash_moment_now", { p_flash: flashId }).then(({ data }) => data || null);
export const startMoment = (flashId, kind, label = null, seconds = 90) =>
  rpc("start_flash_moment", { p_flash_id: flashId, p_kind: kind, p_label: label, p_seconds: seconds }, "Couldn't start the moment");
export const cancelMoment = (momentId) => rpc("cancel_flash_moment", { p_moment_id: momentId }, "Couldn't cancel the moment");

// ── Crowd cards: shouts, polls and predictions from the host ─────────────────

export const cardNow = (flashId) => supabase.rpc("flash_prediction_now", { p_flash: flashId }).then(({ data }) => data || null);
/** kind: "shout" | "poll" | "prediction"; media: {type: "image"|"video", url} or null. */
export const createCard = (flashId, { kind, question, options = [], media = null }) =>
  rpc("create_flash_prediction", { p_flash: flashId, p_question: question, p_options: options, p_kind: kind, p_media: media }, "Couldn't post the card");
export const pickCard = (id, option) => rpc("pick_flash_prediction", { p_id: id, p_option: option }, "Couldn't save your pick");
export const reactCard = (id, emoji) => rpc("react_flash_prediction", { p_id: id, p_emoji: emoji }, "Couldn't react");
/** action: "lock" | "settle" (with correct index) | "end" | "cancel" */
export const hostCard = (id, action, correct = null) => rpc("host_flash_prediction", { p_id: id, p_action: action, p_correct: correct }, "Couldn't update the card");

/** A photo or video for a shout, in the app's folder (posts/<you>/crowd-<flash>/…). */
export async function uploadCardMedia(file, myId, flashId) {
  const video = file.type.startsWith("video/");
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" }[file.type];
  if (!ext) throw new Error("Pick a photo or a video.");
  if (file.size > 50 * 1024 * 1024) throw new Error("Couldn't upload that. Try a smaller file.");
  const path = `${myId}/crowd-${flashId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("posts").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw await fail(error, "Couldn't upload that. Try a smaller file.");
  return { type: video ? "video" : "image", url: supabase.storage.from("posts").getPublicUrl(path).data.publicUrl };
}

// ── The end ──────────────────────────────────────────────────────────────────

/** The end summary: host, next Flash, community, prediction result, host stats. */
export const flashWrap = (flashId) => supabase.rpc("flash_wrap", { p_flash: flashId }).then(({ data }) => data || null);
export const extendFlash = (id) => invoke("flash-lifecycle-extend", { communityId: id }, "Couldn't extend the Flash");
export const convertFlash = (id) => invoke("flash-convert", { communityId: id }, "Couldn't make it a community");
export const archiveFlash = (id) => invoke("flash-archive", { communityId: id }, "Couldn't archive the Flash");
export const deleteFlash = (id) => invoke("flash-delete", { communityId: id }, "Couldn't delete the Flash");

// ── Settings and team (hosts) ────────────────────────────────────────────────

/** Name, description, type, visibility, length, cover (flash-update). */
export const updateFlash = (communityId, body) => invoke("flash-update", { communityId, ...body }, "Error saving settings. Please try again.");

export async function updateFlashFields(id, fields) {
  const { error } = await supabase.from("flash_communities").update(fields).eq("id", id);
  if (error) throw await fail(error, "Error saving settings. Please try again.");
}

export async function uploadFlashCover(file, flashId) {
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[file.type];
  if (!ext) throw new Error("Only JPEG, PNG, WebP or GIF images.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Images must be under 10 MB.");
  const path = `${flashId}/cover/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("communities").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw await fail(error, "Error uploading cover image. Please try again.");
  const url = supabase.storage.from("communities").getPublicUrl(path).data.publicUrl;
  await updateFlashFields(flashId, { cover_image_url: url, image_url: url });
  return url;
}

/** Remove, ban, unban, and staff changes — the same row updates the app makes. */
export async function flashTeamChange(flashId, userId, action) {
  const { data: row, error } = await supabase.from("flash_communities")
    .select("members, admins, moderators, banned_users, member_count").eq("id", flashId).single();
  if (error) throw await fail(error, "Error. Please try again.");
  const without = (l) => (l || []).filter((x) => x !== userId);
  const add = (l) => [...without(l), userId];
  const count = Math.max(0, (row.member_count || 1) - 1);
  let fields;
  switch (action) {
    case "remove":
      fields = { members: without(row.members), admins: without(row.admins), moderators: without(row.moderators), member_count: count };
      break;
    case "ban":
      fields = { members: without(row.members), admins: without(row.admins), moderators: without(row.moderators), banned_users: add(row.banned_users), member_count: count };
      break;
    case "unban":
      fields = { banned_users: without(row.banned_users) };
      break;
    case "make_moderator":
      fields = { moderators: add(row.moderators) };
      break;
    case "remove_moderator":
      fields = { moderators: without(row.moderators) };
      break;
    case "make_admin":
      fields = { admins: add(row.admins), moderators: without(row.moderators) };
      break;
    case "remove_admin":
      fields = { admins: without(row.admins) };
      break;
    default:
      throw new Error("Unknown action");
  }
  await updateFlashFields(flashId, fields);
  if (action === "remove") await supabase.from("flash_community_members").delete().eq("community_id", flashId).eq("user_id", userId);
  if (action === "ban") await supabase.from("flash_community_members").update({ is_banned: true }).eq("community_id", flashId).eq("user_id", userId);
  if (action === "unban") await supabase.from("flash_community_members").update({ is_banned: false }).eq("community_id", flashId).eq("user_id", userId);
}

// ── Host badges ──────────────────────────────────────────────────────────────

export const hostBadges = (kind, ownerId) => supabase.rpc("host_badges", { p_kind: kind, p_owner: ownerId }).then(({ data }) => (Array.isArray(data) ? data : []));
export const saveHostBadge = (kind, ownerId, b) =>
  rpc("host_save_badge", {
    p_kind: kind, p_owner: ownerId, p_id: b.id || null, p_name: b.name, p_description: b.description || "",
    p_template: b.template, p_icon: b.icon, p_color: b.color, p_tier: b.tier,
  }, "Couldn't save the badge");
/** target: "all" (everyone in the space) or "user" with userId. Returns how many got it. */
export const awardHostBadge = (badgeId, target, userId = null) => rpc("host_award_badge", { p_id: badgeId, p_target: target, p_user: userId }, "Couldn't give the badge");
export const deleteHostBadge = (badgeId) => rpc("host_delete_badge", { p_id: badgeId }, "Couldn't delete the badge");

// ── Live updates ─────────────────────────────────────────────────────────────

/**
 * The Flash's live topic (`flash:<id>`): every post, reply, reaction, moment
 * and card pings it (live_ping → Realtime broadcast "changed"). Returns an
 * unsubscribe function.
 */
export function listenFlash(flashId, onChange) {
  let timer = null;
  const channel = supabase
    .channel(`flash:${flashId}`)
    .on("broadcast", { event: "changed" }, () => {
      clearTimeout(timer);
      timer = setTimeout(onChange, 1500);
    })
    .subscribe();
  return () => {
    clearTimeout(timer);
    supabase.removeChannel(channel);
  };
}
