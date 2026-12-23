import { supabase } from "../../lib/supabase";

/**
 * Data access for the web app. Mirrors the phone app:
 *  - posts / comments are read through the *_public views (anonymous authors
 *    and other people's poll votes are masked there);
 *  - `users` is only ever read with PUBLIC_USER_COLUMNS, your own row via `me`;
 *  - likes, comments, deletes and shares go through the same edge functions.
 */

// Mirrors kPublicUserColumns in the app (lib/core/data/user_columns.dart).
export const PUBLIC_USER_COLUMNS =
  "id, firebase_uid, username, display_name, avatar_url, bio, course, year, " +
  "graduation_year, company, job_title, company_id, badge_visibility, badges, " +
  "post_count, follower_count, following_count, total_post_count, " +
  "is_email_verified, is_verified, is_suspended, is_deleted, deactivated_at, " +
  "account_privacy, created_at";

const ME_COLUMNS =
  "firebase_uid, display_name, username, avatar_url, anonymous_name, bio, " +
  "blocked_users, muted_users, saved_posts, is_verified, default_anonymous_mode, " +
  "follower_count, following_count";

export const PAGE_SIZE = 20;
const MAX_TEXT = 10000;
const MAX_COMMENT = 2000;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Turn a Supabase / edge-function error into a sentence for the user. */
async function failure(error, fallback) {
  let msg = error?.message || fallback;
  try {
    const body = await error?.context?.json?.();
    if (body?.error) msg = body.error;
  } catch {
    /* not JSON */
  }
  return new Error(msg || fallback);
}

async function invoke(fn, body, fallback) {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) throw await failure(error, fallback);
  return data;
}

// ── You ──────────────────────────────────────────────────────────────────────

export async function fetchMe() {
  // The saved sign-in (no server round trip); every query below is still
  // checked by the database as this user.
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return { me: null, hiddenPostIds: new Set(), mutedPostIds: new Set(), following: new Set() };
  const [{ data: me }, { data: hidden }, { data: follows }] = await Promise.all([
    supabase.from("me").select(ME_COLUMNS).maybeSingle(),
    supabase.from("user_hidden_posts").select("post_id, kind").in("kind", ["not_interested", "muted"]),
    supabase.from("follows").select("following_id").eq("follower_id", user.id).limit(2000),
  ]);
  const of = (kind) => new Set((hidden || []).filter((r) => r.kind === kind).map((r) => r.post_id));
  return {
    me: me || null,
    hiddenPostIds: of("not_interested"),
    mutedPostIds: of("muted"),
    following: new Set((follows || []).map((r) => r.following_id)),
  };
}

// ── Posts ────────────────────────────────────────────────────────────────────

/**
 * Feed page. `tab` is "foryou" or "following"; `before` is a created_at cursor.
 * "For you" is the app's ranked page (feed_page: ranked posts first, then the
 * newest others; `exclude` = ids already shown). It falls back to newest first
 * when ranking isn't available (signed out, or the call fails).
 */
export async function fetchFeed({ tab, before, myId, following, exclude }) {
  if (tab === "foryou" && myId && exclude) {
    const { data, error } = await supabase.rpc("feed_page", {
      p_limit: PAGE_SIZE,
      p_exclude: [...exclude].slice(-300),
    });
    if (!error && Array.isArray(data)) {
      return data.map((r) => ({ ...r.post, rank_reason: r.ranked ? r.reason || null : null }));
    }
  }
  let q = supabase
    .from("posts_public")
    .select("*")
    .eq("is_deleted", false)
    .eq("post_type", "feed");
  if (tab === "following") {
    const ids = [...(following || [])].slice(0, 500);
    if (myId) ids.push(myId);
    if (!ids.length) return [];
    q = q.in("author_id", ids);
  }
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (error) throw await failure(error, "Couldn't load posts");
  return data || [];
}

export async function fetchPost(id) {
  const { data, error } = await supabase.from("posts_public").select("*").eq("id", id).maybeSingle();
  if (error) throw await failure(error, "Couldn't load this post");
  return data;
}

export async function fetchUserPosts(authorId, before) {
  let q = supabase
    .from("posts_public")
    .select("*")
    .eq("author_id", authorId)
    .eq("is_deleted", false)
    .is("community_id", null)
    .is("posted_as_id", null); // posts made as a community / Flash aren't personal (as the app)
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (error) throw await failure(error, "Couldn't load posts");
  return data || [];
}

// set: true/false turns the reaction on/off explicitly (two quick clicks
// can't cancel out); omitted, it toggles.
export const toggleLike = (postId, set) =>
  invoke("post-toggle-like", { postId, action: "like", ...(typeof set === "boolean" ? { set } : {}) }, "Couldn't update the like");
export const toggleDislike = (postId, set) =>
  invoke("post-toggle-like", { postId, action: "dislike", ...(typeof set === "boolean" ? { set } : {}) }, "Couldn't update the dislike");
export const sharePost = (postId) => invoke("post-share", { postId }, "Couldn't share");
export const deletePost = (postId) => invoke("post-delete", { postId }, "Couldn't delete the post");

export async function voteOnPoll(postId, optionId) {
  const { data, error } = await supabase.rpc("vote_on_feed_poll", { p_post_id: postId, p_option_id: optionId });
  if (error) throw await failure(error, "Couldn't record your vote");
  return data;
}

/** Per post: "not_interested" (hidden from feeds) or "muted" (no notifications). */
export async function setPostFlag(postId, myId, kind, on) {
  const { error } = on
    ? await supabase.from("user_hidden_posts").upsert({ user_id: myId, post_id: postId, kind }, { onConflict: "user_id,post_id,kind" })
    : await supabase.from("user_hidden_posts").delete().eq("user_id", myId).eq("post_id", postId).eq("kind", kind);
  if (error) throw await failure(error, kind === "muted" ? "Couldn't change notifications for this post" : "Couldn't hide the post");
}
export const hidePost = (postId, myId) => setPostFlag(postId, myId, "not_interested", true);

// Views, as the app's ViewTracker: once per post per visit, sent in batches
// (record_views keeps one view per person per post and ignores the author).
const viewed = new Set();
const pendingViews = { post: new Set(), community: new Set(), flash: new Set() };
let viewTimer = null;
function flushViews() {
  viewTimer = null;
  for (const [kind, ids] of Object.entries(pendingViews)) {
    if (!ids.size) continue;
    const list = [...ids];
    ids.clear();
    for (let i = 0; i < list.length; i += 50) {
      supabase.rpc("record_views", { p_kind: kind, p_ids: list.slice(i, i + 50), p_source: "timeline" }).then(() => {});
    }
  }
}
/** kind: "post" (feed), "community" or "flash". */
export function recordView(postId, myId, kind = "post") {
  const key = `${kind}:${postId}`;
  if (!myId || !postId || viewed.has(key)) return;
  viewed.add(key);
  (pendingViews[kind] || pendingViews.post).add(postId);
  const waiting = Object.values(pendingViews).reduce((n, s) => n + s.size, 0);
  if (waiting >= 50) flushViews();
  else viewTimer ??= setTimeout(flushViews, 3000);
}
if (typeof window !== "undefined") window.addEventListener("pagehide", () => viewTimer && flushViews());

export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
export const DOC_EXT = ["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "txt"];
const DOC_TYPES = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
};
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_DOC_BYTES = 50 * 1024 * 1024;
/** Photos and videos together, as the app (kMaxPostMedia). */
export const MAX_MEDIA = 10;
export const MAX_DOCS = 5;

const isVideo = (f) => VIDEO_TYPES.includes(f.type);
const mediaExt = (f) =>
  ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
     "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" })[f.type];

/** Check picked files before anything uploads. */
export function checkMedia(file) {
  if (IMAGE_TYPES.includes(file.type)) {
    if (file.size > MAX_IMAGE_BYTES) return "Each photo must be under 15 MB.";
  } else if (isVideo(file)) {
    if (file.size > MAX_VIDEO_BYTES) return "Video is too large (max 50 MB).";
  } else return "Only photos (JPEG, PNG, WebP, GIF) and videos (MP4, MOV, WebM).";
  return null;
}
export function checkDocument(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!DOC_EXT.includes(ext)) return "Documents can be PDF, Word, PowerPoint, Excel or text files.";
  if (file.size > MAX_DOC_BYTES) return "Each document must be under 50 MB.";
  return null;
}

/** Same folders as the app: posts/<you>/<post>/… or, anonymous, posts/anon/<random>/… */
export function postFolder(myId, postKey, anonymous) {
  return anonymous ? `anon/${crypto.randomUUID()}` : `${myId}/${postKey}`;
}

async function uploadPostFile(file, folder) {
  const problem = checkMedia(file);
  if (problem) throw new Error(problem);
  const path = `${folder}/${crypto.randomUUID()}.${mediaExt(file)}`;
  const { error } = await supabase.storage.from("posts").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw await failure(error, isVideo(file) ? "Couldn't upload a video" : "Couldn't upload a photo");
  return supabase.storage.from("posts").getPublicUrl(path).data.publicUrl;
}

/** Upload photos and videos into one post folder (checked first). */
export async function uploadPostImages(files = [], folder) {
  if (files.length > MAX_MEDIA) throw new Error(`A post can have up to ${MAX_MEDIA} photos and videos.`);
  for (const f of files) {
    const problem = checkMedia(f);
    if (problem) throw new Error(problem);
  }
  return Promise.all(files.map((f) => uploadPostFile(f, folder)));
}

/** Documents become doc::<file name>::<url> entries, as in the app. */
export async function uploadPostDocuments(files = [], folder) {
  for (const f of files) {
    const problem = checkDocument(f);
    if (problem) throw new Error(problem);
  }
  return Promise.all(files.map(async (f) => {
    const ext = f.name.split(".").pop().toLowerCase();
    const path = `${folder}/docs/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("posts").upload(path, f, { contentType: f.type || DOC_TYPES[ext], upsert: false });
    if (error) throw await failure(error, "Couldn't upload a document");
    const url = supabase.storage.from("posts").getPublicUrl(path).data.publicUrl;
    return `doc::${f.name.replace(/::/g, "_")}::${url}`;
  }));
}

/** The poll JSON every surface stores (same keys as the app). */
export function pollFromInput(poll, myId, anonymous) {
  if (!poll) return null;
  const ts = Date.now();
  return {
    question: poll.question.trim(),
    options: poll.options.map((t, i) => ({ id: `${ts}_${i}`, text: t.trim(), votes: 0, voters: [] })),
    createdAt: ts,
    ...(anonymous ? {} : { createdBy: myId }),
    totalVotes: 0,
    votedUsers: [],
    allowMultipleVotes: false,
    showResultsBeforeVoting: false,
    ...(poll.expiresAt ? { expiresAt: poll.expiresAt.toISOString() } : {}),
  };
}

/** Extra media_urls entries: link::<url>, repost::…, repostsrc::<id> (as the app). */
export function extraMediaEntries({ link, repost } = {}) {
  const out = [];
  const l = (link || "").trim();
  if (l) out.push(`link::${/^https?:\/\//i.test(l) ? l : `https://${l}`}`);
  if (repost) {
    if (repost.username) out.push(`repost::@${repost.username.trim()}::${(repost.name || "").trim()}`);
    else if (repost.name) out.push(`repost::${repost.name.trim()}::`);
    if (repost.id) out.push(`repostsrc::${repost.id}`);
  }
  return out;
}

/**
 * Create a feed post. Anonymous posts upload under anon/<random> (a folder
 * named after you would reveal you in the link) and record no poll creator.
 * `postAs` ({kind, id}) posts as a community or Flash you run.
 */
export async function createPost({ myId, content, images = [], documents = [], link, repost, poll, anonymous, postAs }) {
  if (postAs) anonymous = false;
  const text = (content || "").trim();
  if (text.length > MAX_TEXT) throw new Error("Posts can be up to 10,000 characters.");
  if (!text && !images.length && !documents.length && !poll && !(link || "").trim() && !repost) {
    throw new Error("Write something first.");
  }
  const clientId = crypto.randomUUID();
  const folder = postFolder(myId, clientId, anonymous);
  const [media, docs] = await Promise.all([uploadPostImages(images, folder), uploadPostDocuments(documents, folder)]);
  const mediaUrls = [...media, ...docs, ...extraMediaEntries({ link, repost })];
  const pollData = pollFromInput(poll, myId, anonymous);

  const data = await invoke(
    "post-create",
    {
      clientId,
      content: text,
      isAnonymous: !!anonymous,
      ...(mediaUrls.length ? { mediaUrls } : {}),
      ...(pollData ? { poll: pollData } : {}),
      ...(postAs ? { postedAsKind: postAs.kind, postedAsId: postAs.id } : {}),
    },
    "Couldn't publish your post",
  );
  const id = data?.post?.id || data?.postId;
  return id ? fetchPost(id) : null;
}

/** Communities and Flashes you can post the feed as (you run them). */
export async function fetchPostableSpaces() {
  const { data } = await supabase.rpc("my_postable_spaces");
  return data || [];
}

// ── Comments ─────────────────────────────────────────────────────────────────

export async function fetchComments(postId) {
  const { data, error } = await supabase
    .from("comments_public")
    .select("*")
    .eq("post_id", postId)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw await failure(error, "Couldn't load comments");
  return (data || []).filter((c) => !c.is_deleted);
}

export async function createComment({ postId, content, parentId, anonymous }) {
  const text = (content || "").trim();
  if (!text) throw new Error("Write a comment first.");
  if (text.length > MAX_COMMENT) throw new Error("Comments can be up to 2,000 characters.");
  const data = await invoke(
    "comment-create",
    { postId, content: text, isAnonymous: !!anonymous, ...(parentId ? { parentId } : {}) },
    "Couldn't post your comment",
  );
  return data?.comment || null;
}

/** Feed comments: "like", "dislike" or null (take it back) — a set, not a flip. */
export async function setCommentReaction(commentId, reaction) {
  const { error } = await supabase.rpc("set_comment_reaction", { p_comment_id: commentId, p_reaction: reaction });
  if (error) throw await failure(error, reaction === "dislike" ? "Couldn't update the dislike" : "Couldn't update the like");
}
export const deleteComment = (commentId) => invoke("comment-delete", { commentId }, "Couldn't delete the comment");

// ── People ───────────────────────────────────────────────────────────────────

export async function fetchUserByUsername(username) {
  const { data, error } = await supabase
    .from("users")
    .select(PUBLIC_USER_COLUMNS)
    .ilike("username", username.replace(/[%_\\]/g, "\\$&"))
    .maybeSingle();
  if (error) throw await failure(error, "Couldn't load this profile");
  return data;
}

/**
 * People to follow: the app's ranking (rank_people — mutual follows, shared
 * communities…) with its reason; newest popular accounts when that fails.
 */
export async function fetchSuggestions(myId, exclude, limit = 4) {
  const { data: ranked, error } = await supabase.rpc("rank_people", { p_limit: 20, p_exclude: [...exclude] });
  if (!error && ranked?.length) {
    const ids = ranked.map((r) => r.user_id).filter((id) => id !== myId && !exclude.has(id));
    const { data: rows } = await supabase
      .from("users")
      .select("firebase_uid, username, display_name, avatar_url, is_verified, follower_count")
      .in("firebase_uid", ids)
      .eq("is_deleted", false);
    const byId = new Map((rows || []).filter((u) => u.username).map((u) => [u.firebase_uid, u]));
    const reasons = new Map(ranked.map((r) => [r.user_id, r.reason]));
    const out = ids.map((id) => byId.get(id)).filter(Boolean).map((u) => ({ ...u, reason: reasons.get(u.firebase_uid) || null }));
    if (out.length) return out.slice(0, limit);
  }
  const { data } = await supabase
    .from("users")
    .select("firebase_uid, username, display_name, avatar_url, is_verified, follower_count")
    .eq("is_deleted", false)
    .not("username", "is", null)
    .order("follower_count", { ascending: false })
    .limit(15 + limit);
  return (data || []).filter((u) => u.firebase_uid !== myId && !exclude.has(u.firebase_uid)).slice(0, limit);
}

/** Follow / unfollow through user-follow / user-unfollow, as the app (the database notifies them). */
export const follow = (_myId, theirId) => invoke("user-follow", { userId: theirId }, "Couldn't follow");
export const unfollow = (_myId, theirId) => invoke("user-unfollow", { userId: theirId }, "Couldn't unfollow");

export const blockUser = (userId) => invoke("user-block", { blockedUserId: userId }, "Couldn't block");
export const unblockUser = (userId) => invoke("user-unblock", { blockedUserId: userId }, "Couldn't unblock");

/** "blocked_by_me" | "blocked_me" | "none" */
export async function blockStatus(userId) {
  const { data } = await supabase.rpc("users_block_status", { other_id: userId });
  return data || "none";
}

// ── Explore / search ─────────────────────────────────────────────────────────

/** Escape LIKE wildcards so a search for "50%" means the text "50%". */
function escapeLike(text) {
  return text.replace(/[%_\\]/g, (c) => `\\${c}`);
}
const likeTerm = (q) => `%${escapeLike(q.trim())}%`;

export async function searchUsers(q) {
  if (!q.trim()) return [];
  const cols = "firebase_uid, username, display_name, avatar_url, bio, is_verified, follower_count";
  // Two plain queries rather than one .or() built from user input.
  const [byName, byHandle] = await Promise.all([
    supabase.from("users").select(cols).ilike("display_name", likeTerm(q)).eq("is_deleted", false).limit(20),
    supabase.from("users").select(cols).ilike("username", likeTerm(q)).eq("is_deleted", false).limit(20),
  ]);
  const seen = new Map();
  for (const u of [...(byHandle.data || []), ...(byName.data || [])]) {
    if (u.username && !seen.has(u.firebase_uid)) seen.set(u.firebase_uid, u);
  }
  return [...seen.values()].sort((a, b) => (b.follower_count || 0) - (a.follower_count || 0)).slice(0, 20);
}

export async function searchPosts(q, before) {
  if (!q.trim()) return [];
  let query = supabase
    .from("posts_public")
    .select("*")
    .eq("is_deleted", false)
    .eq("post_type", "feed")
    .ilike("content", likeTerm(q));
  if (before) query = query.lt("created_at", before);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (error) throw await failure(error, "Search failed");
  return data || [];
}

/** The week's most engaged-with feed posts (trending_score, then likes), one page at a time. */
export async function fetchTrending(page = 0) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data, error } = await supabase
    .from("posts_public")
    .select("*")
    .eq("is_deleted", false)
    .eq("post_type", "feed")
    .gte("created_at", since)
    .order("trending_score", { ascending: false })
    .order("like_count", { ascending: false })
    .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
  if (error) throw await failure(error, "Couldn't load trending posts");
  return data || [];
}

/** Hashtags in the week's posts, most used first (Hot Topics). */
export async function trendingHashtags(limit = 10) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data } = await supabase.from("posts_public").select("content").eq("is_deleted", false).eq("post_type", "feed")
    .gte("created_at", since).ilike("content", "%#%").order("trending_score", { ascending: false }).limit(300);
  const counts = new Map();
  for (const r of data || []) {
    const seen = new Set();
    for (const m of (r.content || "").matchAll(/#([\p{L}\p{N}_]{2,50})/gu)) {
      const t = m[1].toLowerCase();
      if (seen.has(t)) continue;
      seen.add(t);
      counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([tag, n]) => ({ tag, n }));
}

// ── Notifications ────────────────────────────────────────────────────────────

const NOTIF_COLUMNS = "id, type, title, body, message, data, action_url, from_user_id, from_user_name, from_user_avatar, is_read, created_at";

export async function fetchNotifications(myId, before) {
  let q = supabase.from("notifications").select(NOTIF_COLUMNS).eq("user_id", myId);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(30);
  if (error) throw await failure(error, "Couldn't load notifications");
  return data || [];
}

export async function unreadNotificationCount(myId) {
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", myId)
    .eq("is_read", false);
  return count || 0;
}

export async function markNotificationRead(myId, id) {
  await supabase.from("notifications").update({ is_read: true, read_at: new Date().toISOString() }).eq("id", id).eq("user_id", myId);
}

export async function markAllNotificationsRead(myId) {
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", myId)
    .eq("is_read", false);
  if (error) throw await failure(error, "Couldn't mark notifications read");
}

export async function deleteNotification(myId, id) {
  await supabase.from("notifications").delete().eq("id", id).eq("user_id", myId);
}

/** Public profile basics for a set of user ids (for links and avatars). */
export async function fetchUsersByIds(ids) {
  const list = [...new Set(ids.filter(Boolean))].slice(0, 200);
  if (!list.length) return {};
  const { data } = await supabase
    .from("users")
    .select("firebase_uid, username, display_name, avatar_url, is_verified")
    .in("firebase_uid", list);
  return Object.fromEntries((data || []).map((u) => [u.firebase_uid, u]));
}

// ── Communities ──────────────────────────────────────────────────────────────

const COMMUNITY_COLUMNS =
  "id, name, description, type, category, tags, image_url, cover_image_url, member_count, members, admins, " +
  "moderators, banned_users, pending_join_requests, visibility, requires_approval, posting_permission, " +
  "allow_anonymous, allow_comments, allow_poll_voting, allow_reactions, allow_sharing, allow_subcommunities, " +
  "subcommunity_creation_permission, is_archived, parent_community_id, is_pending, is_approved, created_at, creator_id, " +
  "max_member_limit, discussion_layout, quick_reactions, verification_tier, region_scope, country_code, region_code, " +
  "latitude, longitude, location_name, location_radius, short_id";

// Same list as the app (communities_list_screen.dart).
export const COMMUNITY_CATEGORIES = [
  "Technology", "Business", "Career & Professional", "Arts", "Sports",
  "Science", "Education", "Entertainment", "Lifestyle", "Other",
];

export async function fetchMyCommunities(myId) {
  const { data, error } = await supabase
    .from("communities")
    .select(COMMUNITY_COLUMNS)
    .contains("members", [myId])
    .eq("is_archived", false)
    .order("name")
    .limit(200);
  if (error) throw await failure(error, "Couldn't load your communities");
  return (data || []).filter((c) => !c.parent_community_id);
}


export async function fetchCommunity(id) {
  const { data, error } = await supabase.from("communities").select(COMMUNITY_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw await failure(error, "Couldn't load this community");
  return data;
}

/** Your standing in a community, the way the app decides it (CommunityModel). */
export function communityStatus(c, myId) {
  if (!c || !myId) return { role: "none" };
  if ((c.banned_users || []).includes(myId)) return { role: "banned" };
  const staff = c.creator_id === myId || (c.admins || []).includes(myId);
  const mod = (c.moderators || []).includes(myId);
  const member = staff || mod || (c.members || []).includes(myId);
  const pending = (c.pending_join_requests || []).some((r) => (r?.userId || r?.user_id) === myId);
  const role = staff ? "staff" : mod ? "moderator" : member ? "member" : pending ? "pending" : "none";
  const perm = c.posting_permission || "everyone";
  const canPost = member && !c.is_archived && (perm === "adminsOnly" ? staff || mod : perm !== "readOnly");
  return { role, member, staff, canPost };
}

export const joinCommunity = (id) => invoke("community-join", { communityId: id }, "Couldn't join");
export const leaveCommunity = (id) => invoke("community-leave", { communityId: id }, "Couldn't leave");
export const requestToJoinCommunity = (id, displayName) =>
  invoke("community-request-join", { communityId: id, displayName }, "Couldn't send your request");

// ── Flashes ──────────────────────────────────────────────────────────────────

const FLASH_COLUMNS =
  "id, name, description, category, image_url, cover_image_url, member_count, members, admins, moderators, " +
  "banned_users, visibility, expires_at, flash_lifecycle_state, location_name, is_archived, parent_community_id, " +
  "created_at, creator_id, max_member_limit, allow_anonymous, starts_at";

export async function fetchMyFlashes(myId) {
  const { data, error } = await supabase
    .from("flash_communities")
    .select(FLASH_COLUMNS)
    .contains("members", [myId])
    .eq("is_archived", false)
    .order("expires_at", { ascending: true })
    .limit(100);
  if (error) throw await failure(error, "Couldn't load your Flashes");
  return data || [];
}

export async function fetchFlash(id) {
  const { data, error } = await supabase.from("flash_communities").select(FLASH_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw await failure(error, "Couldn't load this Flash");
  return data;
}

export function flashStatus(f, myId) {
  if (!f || !myId) return { role: "none" };
  if ((f.banned_users || []).includes(myId)) return { role: "banned" };
  const staff = f.creator_id === myId || (f.admins || []).includes(myId);
  const mod = (f.moderators || []).includes(myId);
  const member = staff || mod || (f.members || []).includes(myId);
  const live = !f.is_archived && (!f.expires_at || new Date(f.expires_at) > new Date());
  return { role: staff ? "staff" : mod ? "moderator" : member ? "member" : "none", member, staff, live, canPost: member && live };
}

export const joinFlash = (id) => invoke("flash-join", { communityId: id }, "Couldn't join");
export const leaveFlash = (id) => invoke("flash-leave", { communityId: id }, "Couldn't leave");

// ── Saved posts (users.saved_posts, your own row — as the app) ───────────────

export async function setSavedPosts(myId, ids) {
  const { error } = await supabase.from("users").update({ saved_posts: ids }).eq("firebase_uid", myId);
  if (error) throw await failure(error, "Couldn't update saved posts");
}

export async function fetchPostsByIds(ids) {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("posts_public").select("*").in("id", ids.slice(-200)).eq("is_deleted", false);
  if (error) throw await failure(error, "Couldn't load saved posts");
  const order = new Map(ids.map((id, i) => [id, i]));
  return (data || []).sort((a, b) => order.get(b.id) - order.get(a.id)); // newest saved first
}

// ── Community management (admins) ────────────────────────────────────────────

export async function fetchCommunityMembers(communityId) {
  const { data, error } = await supabase
    .from("community_members")
    .select("user_id, role, joined_at, is_banned")
    .eq("community_id", communityId)
    .order("joined_at", { ascending: true })
    .limit(1000);
  if (error) throw await failure(error, "Couldn't load members");
  const people = await fetchUsersByIds((data || []).map((m) => m.user_id));
  return (data || []).map((m) => ({ ...m, user: people[m.user_id] || null }));
}

function notifyCommunity(userId, communityId, title, body, type) {
  supabase.rpc("create_notification", {
    p_user_id: userId, p_type: type, p_title: title, p_body: body,
    p_data: { communityId, screen: "community" },
  }).then(() => {});
}

/** Approve a join request (same steps as the app's approveJoinRequest). */
export async function approveJoinRequest(c, userId) {
  const { data: row, error } = await supabase
    .from("communities").select("pending_join_requests, members, member_count").eq("id", c.id).single();
  if (error) throw await failure(error, "Couldn't approve");
  const pending = (row.pending_join_requests || []).filter((r) => (r?.userId || r?.user_id) !== userId);
  const members = row.members || [];
  const already = members.includes(userId);
  const { error: e2 } = await supabase.from("communities").update({
    pending_join_requests: pending,
    members: already ? members : [...members, userId],
    member_count: already ? row.member_count : (row.member_count || 0) + 1,
  }).eq("id", c.id);
  if (e2) throw await failure(e2, "Couldn't approve");
  await supabase.from("community_members").upsert({ community_id: c.id, user_id: userId, role: "member" }, { onConflict: "community_id,user_id" });
  notifyCommunity(userId, c.id, `Approved: ${c.name}`, `Your request to join ${c.name} was approved`, "communityJoinApproved");
}

export async function rejectJoinRequest(c, userId) {
  const { data: row, error } = await supabase.from("communities").select("pending_join_requests").eq("id", c.id).single();
  if (error) throw await failure(error, "Couldn't decline");
  const pending = (row.pending_join_requests || []).filter((r) => (r?.userId || r?.user_id) !== userId);
  const { error: e2 } = await supabase.from("communities").update({ pending_join_requests: pending }).eq("id", c.id);
  if (e2) throw await failure(e2, "Couldn't decline");
  notifyCommunity(userId, c.id, "Request declined", "Your request to join the community was declined", "communityJoinRejected");
}

export async function banFromCommunity(communityId, userId) {
  const { error } = await supabase.rpc("ban_community_member", { p_community_id: communityId, p_target_user_id: userId });
  if (error) throw await failure(error, "Couldn't ban");
}

export async function unbanFromCommunity(communityId, userId) {
  const { error } = await supabase.rpc("unban_community_member", { p_community_id: communityId, p_target_user_id: userId });
  if (error) throw await failure(error, "Couldn't unban");
}

// ── Reporting ────────────────────────────────────────────────────────────────

export const REPORT_REASONS = [
  ["spam", "Spam or scam"],
  ["harassment", "Harassment or bullying"],
  ["hate_speech", "Hate speech"],
  ["violence", "Violence or threats"],
  ["sexual_content", "Nudity or sexual content"],
  ["self_harm", "Self-harm or suicide"],
  ["misinformation", "False information"],
  ["impersonation", "Pretending to be someone else"],
  ["other", "Something else"],
];

/**
 * Report a post, comment or person. The database fills in who's being
 * reported from the item itself (so anonymous posts can be reported without
 * anyone seeing their author) and skips repeat reports.
 */
export async function report({ myId, type, id, communityId = null, reason, details = "" }) {
  const { error } = await supabase.from("content_reports").insert({
    community_id: communityId || "00000000-0000-0000-0000-000000000000",
    reporter_id: myId,
    content_type: type,
    content_id: id,
    content_author_id: "", // set by the database
    reason,
    detailed_description: details.trim().slice(0, 1000) || null,
  });
  if (error) throw await failure(error, "Couldn't send your report");
}

// ── Muting people (your own users.muted_users list, as the app) ─────────────

export async function setMutedUsers(myId, ids) {
  const { error } = await supabase.from("users").update({ muted_users: ids }).eq("firebase_uid", myId);
  if (error) throw await failure(error, "Couldn't update muted accounts");
}

// ── Hashtags ─────────────────────────────────────────────────────────────────

/** Feed posts with #tag. sort: "top" (paged by offset) | "latest" (paged by time). */
export async function fetchHashtagPosts(tag, { sort = "top", offset = 0, before = null } = {}) {
  const { data, error } = await supabase.rpc("hashtag_posts", {
    p_tag: tag.toLowerCase(), p_sort: sort, p_limit: PAGE_SIZE, p_offset: offset, p_before: before,
  });
  if (error) throw await failure(error, "Couldn't load posts");
  const ids = (data || []).map((r) => r.post_id);
  if (!ids.length) return [];
  const { data: rows, error: e2 } = await supabase.from("posts_public").select("*").in("id", ids).eq("is_deleted", false);
  if (e2) throw await failure(e2, "Couldn't load posts");
  const order = new Map(ids.map((id, i) => [id, i]));
  return (rows || []).sort((a, b) => order.get(a.id) - order.get(b.id));
}

export async function hashtagPostCount(tag) {
  const { data } = await supabase.rpc("hashtag_post_count", { p_tag: tag.toLowerCase() });
  return typeof data === "number" ? data : null;
}

/** Hashtags that start with `prefix`, from recent posts (for the composer's suggestions). */
export async function hashtagSuggestions(prefix) {
  const p = prefix.toLowerCase();
  if (!p) return [];
  const { data } = await supabase
    .from("posts_public")
    .select("content")
    .eq("is_deleted", false)
    .ilike("content", `%#${escapeLike(p)}%`)
    .order("created_at", { ascending: false })
    .limit(60);
  const counts = new Map();
  for (const r of data || []) {
    for (const m of (r.content || "").matchAll(/#([\p{L}\p{N}_]{2,50})/gu)) {
      const t = m[1].toLowerCase();
      if (t.startsWith(p)) counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t);
}

// ── Mentions ─────────────────────────────────────────────────────────────────

/** People to @mention: those you follow first (server-ranked). */
export async function mentionCandidates(q) {
  const { data } = await supabase.rpc("mention_candidates", { p_query: q, p_limit: 6 });
  return data || [];
}

// ── Videos ───────────────────────────────────────────────────────────────────

/** The Videos feed: posts with a video, ranked by the server. */
export async function fetchVideoFeed(exclude = []) {
  const { data, error } = await supabase.rpc("video_feed", { p_exclude: [...exclude].slice(-300), p_limit: 10 });
  if (error) throw await failure(error, "Couldn't load videos");
  const ids = (data || []).map((r) => r.post_id);
  if (!ids.length) return [];
  const { data: rows } = await supabase.from("posts_public").select("*").in("id", ids).eq("is_deleted", false);
  const order = new Map(ids.map((id, i) => [id, i]));
  return (rows || []).sort((a, b) => order.get(a.id) - order.get(b.id));
}

// ── Feature switches (app_flags, the same table the app reads) ──────────────

let flagsPromise = null;
export function fetchAppFlags() {
  flagsPromise ??= supabase
    .from("app_flags")
    .select("key, enabled")
    .then(({ data }) => Object.fromEntries((data || []).map((r) => [r.key, !!r.enabled])))
    .catch(() => ({}));
  return flagsPromise;
}

// ── Announcements (staff turn their own post into a card) ────────────────────

export const ANNOUNCEMENT_KINDS = [
  { id: "announcement", label: "Announcement", emoji: "📣" },
  { id: "important", label: "Important", emoji: "⚠️" },
  { id: "celebration", label: "Celebration", emoji: "🎉" },
  { id: "event", label: "Event", emoji: "📅" },
];

/** kind: "discussion" (community post) or "flash"; announcement null removes it. */
export async function setPostAnnouncement(kind, id, announcement) {
  const { data, error } = await supabase.rpc("set_post_announcement", { p_kind: kind, p_id: id, p_announcement: announcement });
  if (error) throw await failure(error, "Couldn't change the announcement");
  return data;
}
