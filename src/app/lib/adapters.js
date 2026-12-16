import { supabase } from "../../lib/supabase";
import {
  createComment, deleteComment, deletePost, extraMediaEntries, fetchComments, fetchPost, pollFromInput, postFolder,
  setCommentReaction, sharePost, toggleDislike, toggleLike, uploadPostDocuments, uploadPostImages, voteOnPoll,
} from "./api";
import { roleIn } from "./roles";

/**
 * Feed posts, community posts and Flash posts live in different tables with
 * different column names and actions. An adapter gives PostCard / Poll /
 * Comments / Composer one interface for each, and maps rows to the feed post
 * shape: { id, content, media_urls, likes, dislikes, poll, comment_count,
 *          view_count, author_*, is_anonymous, is_mine, created_at, … }.
 *
 * Comment votes: `comments.vote(c, next, current)` with "up" | "down" | null.
 */

async function fail(error, fallback) {
  let msg = error?.message || fallback;
  try {
    const body = await error?.context?.json?.();
    if (body?.error) msg = body.error;
  } catch { /* not JSON */ }
  return new Error(msg || fallback);
}

async function rpc(fn, params, fallback) {
  const { data, error } = await supabase.rpc(fn, params);
  if (error) throw await fail(error, fallback);
  return data;
}

/** Someone else's notification (create_notification; pushes go out within a minute). */
export function notifyUser(userId, { type, title, body, data = {}, fromUserId = null }) {
  if (!userId) return;
  supabase.rpc("create_notification", {
    p_user_id: userId, p_type: type, p_title: title, p_body: (body || "").slice(0, 300), p_data: data,
    ...(fromUserId ? { p_from_user_id: fromUserId } : {}),
  }).then(() => {});
}

function authorFields(me, anonymous) {
  return anonymous
    ? { author_name: me?.anonymous_name || "Anonymous", author_avatar_url: null }
    : { author_name: me?.display_name || "User", author_avatar_url: me?.avatar_url || null };
}

// X-style share link: <origin>/<username>/<kind>/<shortId>. The server picks
// the username ('anonymous' for anonymous posts). Falls back if the lookup fails.
async function shortShareUrl(kind, id, fallback) {
  try {
    const { data, error } = await supabase.rpc("post_share_path", { p_kind: kind, p_id: id });
    if (!error && typeof data === "string" && data) return `${window.location.origin}/${data}`;
  } catch {
    /* fall back */
  }
  return fallback;
}

/** Flip a toggle-only vote towards `next` ("up" | "down" | null), as the app's setVote. */
async function flipVote(fn, params, next, current) {
  if (next === current) return null;
  const up = (next ?? current) === "up";
  const data = await rpc(fn, { ...params, p_up: up }, up ? "Couldn't update the like" : "Couldn't update the dislike");
  const row = Array.isArray(data) ? data[0] : data;
  return row ? { likes: row.likes || [], dislikes: row.dislikes || [] } : null;
}

// ── Feed ─────────────────────────────────────────────────────────────────────
export const feedAdapter = {
  kind: "feed",
  reactionKind: "post",
  viewKind: "post",
  reportType: "post",
  space: null,
  path: (p) => `/post/${p.id}`,
  shareUrl: (p) => shortShareUrl("post", p.id, `${window.location.origin}/p/${p.id}`),
  toPost: (row) => row,
  like: (p, _myId, on) => toggleLike(p.id, on),
  dislike: (p, _myId, on) => toggleDislike(p.id, on),
  vote: (p, optionId) => voteOnPoll(p.id, optionId),
  remove: (p) => deletePost(p.id),
  share: (p) => sharePost(p.id),
  canHide: true,
  comments: {
    anonymous: true,
    fetch: (p) => fetchComments(p.id),
    create: (p, { content, parentId, anonymous }) => createComment({ postId: p.id, content, parentId, anonymous }),
    async vote(c, next) {
      await setCommentReaction(c.id, next === "up" ? "like" : next === "down" ? "dislike" : null);
      return null;
    },
    remove: (c) => deleteComment(c.id),
  },
  fetchOne: (id) => fetchPost(id),
};

// ── Community posts (community_discussions) ──────────────────────────────────
export function communityRowToPost(row) {
  // Everything the app attaches lives in image_urls (videos, doc::, link::,
  // repost markers); older rows also used video_urls / document_urls.
  const docs = (row.document_urls || []).map((u) =>
    u.startsWith("doc::") ? u : `doc::${decodeURIComponent(u.split("/").pop()?.split("?")[0] || "Document")}::${u}`);
  return {
    ...row,
    media_urls: [...(row.image_urls || []), ...(row.video_urls || []), ...docs],
    likes: row.liked_by || [],
    dislikes: row.disliked_by || [],
    poll: row.poll_data || null,
    is_deleted: false,
    share_count: 0,
  };
}

/** Staff in a community (owner, admins, moderators) or a Flash (host, co-hosts, moderators). */
const isStaff = (s, myId) => !!s && !!myId && (s.creator_id === myId || (s.admins || []).includes(myId) || (s.moderators || []).includes(myId));

/** The app tells every member about a new community post (best effort, in the background). */
async function notifyMembers(communityId, myId, n) {
  try {
    const { data } = await supabase.from("community_members").select("user_id").eq("community_id", communityId).eq("is_banned", false).limit(2000);
    const ids = [...new Set((data || []).map((r) => r.user_id).filter((u) => u && u !== myId))];
    for (let i = 0; i < ids.length; i += 10) {
      await Promise.all(ids.slice(i, i + 10).map((u) => supabase.rpc("create_notification", {
        p_user_id: u, p_type: n.type, p_title: n.title, p_body: n.body.slice(0, 300), p_data: n.data,
      })));
    }
  } catch {
    /* best effort */
  }
}

export function communityAdapter(community) {
  const cid = community?.id;
  const full = !!community?.creator_id; // loaded with its staff lists
  const roleOf = full ? (uid) => roleIn(community, uid, false) : null;
  return {
    kind: "community",
    reactionKind: "discussion",
    viewKind: "community",
    reportType: "post",
    space: { kind: "community", id: cid, name: community?.name || "this community" },
    path: (p) => `/communities/${p.community_id || cid}/post/${p.id}`,
    shareUrl: (p) =>
      shortShareUrl("community-post", p.id, `${window.location.origin}/communities/${p.community_id || cid}/post/${p.id}`),
    toPost: communityRowToPost,
    roleOf,
    canAnnounce: (myId) => isStaff(community, myId),
    announceKind: "discussion",
    canPin: (myId) => isStaff(community, myId),
    async pin(p, on) {
      await rpc("set_discussion_pinned", { p_post_id: p.id, p_pinned: on }, "Couldn't change the pin");
    },
    canModerate: (myId) => isStaff(community, myId),
    like: (p, myId) => rpc("discussion_toggle_like", { p_post_id: p.id, p_user_id: myId }, "Couldn't update the like"),
    dislike: (p, myId) => rpc("discussion_toggle_dislike", { p_post_id: p.id, p_user_id: myId }, "Couldn't update the dislike"),
    async vote(p, optionId, myId) {
      await rpc("vote_on_post_poll", { p_post_id: p.id, p_option_id: optionId, p_user_id: myId }, "Couldn't record your vote");
      const { data } = await supabase.from("community_discussions_public").select("poll_data").eq("id", p.id).maybeSingle();
      return data?.poll_data || null;
    },
    async remove(p) {
      const { error } = await supabase.from("community_discussions").delete().eq("id", p.id);
      if (error) throw await fail(error, "Couldn't delete the post");
    },
    share: null,
    canHide: false,
    allowAnonymousPosts: community?.allow_anonymous !== false,
    comments: {
      anonymous: community?.allow_anonymous !== false,
      roleOf,
      async fetch(p) {
        const { data, error } = await supabase
          .from("community_discussion_comments_public")
          .select("*")
          .eq("post_id", p.id)
          .order("created_at", { ascending: true })
          .limit(500);
        if (error) throw await fail(error, "Couldn't load comments");
        return data || [];
      },
      async create(p, { content, parentId, parent, me, myId, anonymous, stickerUrl }) {
        const text = content.trim();
        if (!text && !stickerUrl) throw new Error("Write a comment first.");
        if (text.length > 2000) throw new Error("Comments can be up to 2,000 characters.");
        const { error } = await supabase.from("community_discussion_comments").insert({
          id: crypto.randomUUID(),
          post_id: p.id,
          community_id: p.community_id || cid,
          content: text,
          author_id: myId,
          ...authorFields(me, false),
          is_anonymous: !!anonymous,
          likes: [],
          parent_comment_id: parentId || null,
          reply_to_author_name: parent ? (parent.is_anonymous ? "Anonymous" : parent.author_name) : null,
          reply_to_content: parent ? (parent.content || "").slice(0, 200) : null,
          ...(stickerUrl ? { sticker_url: stickerUrl } : {}),
        });
        if (error) throw await fail(error, "Couldn't post your comment");
        // The comment count is kept by a database trigger; tell the person replied to.
        const name = me?.display_name || "Someone";
        const target = parent ? parent.author_id : p.is_anonymous ? null : p.author_id;
        if (target && target !== myId) {
          notifyUser(target, {
            type: parent ? "reply" : "discussion",
            title: parent ? `${name} replied to your comment` : `${name} commented on your discussion`,
            body: text,
            data: { postId: p.id, communityId: p.community_id || cid, screen: "discussion" },
          });
        }
      },
      /** Every reply under these posts (thread view), with each reply's post id in post_id. */
      async fetchForPosts(ids) {
        if (!ids.length) return [];
        const { data, error } = await supabase.from("community_discussion_comments_public").select("*")
          .in("post_id", ids).order("created_at", { ascending: true }).limit(3000);
        if (error) throw await fail(error, "Couldn't load replies");
        return data || [];
      },
      vote: (c, next, current) => flipVote("toggle_discussion_comment_vote", { p_comment_id: c.id }, next, current),
      async remove(c) {
        const { error } = await supabase.from("community_discussion_comments").delete().eq("id", c.id);
        if (error) throw await fail(error, "Couldn't delete the comment");
      },
    },
    async fetchOne(id) {
      const { data, error } = await supabase.from("community_discussions_public").select("*").eq("id", id).maybeSingle();
      if (error) throw await fail(error, "Couldn't load this post");
      return data ? communityRowToPost(data) : null;
    },
    /** Pinned posts first (as the app), then newest. Pages after the first skip pins. */
    async fetchPage(before) {
      let q = supabase.from("community_discussions_public").select("*").eq("community_id", cid);
      if (before) q = q.lt("created_at", before);
      const { data, error } = await q.order("created_at", { ascending: false }).limit(20);
      if (error) throw await fail(error, "Couldn't load posts");
      const rows = (data || []).map(communityRowToPost);
      if (before) return rows.filter((r) => !r.is_pinned);
      const { data: pinned } = await supabase.from("community_discussions_public").select("*")
        .eq("community_id", cid).eq("is_pinned", true).order("created_at", { ascending: false }).limit(10);
      const pins = (pinned || []).map(communityRowToPost);
      const pinIds = new Set(pins.map((p) => p.id));
      const page = [...pins, ...rows.filter((r) => !pinIds.has(r.id))];
      page.cursor = rows[rows.length - 1]?.created_at || null;
      page.fetched = rows.length;
      return page;
    },
    async create({ me, myId, content, images = [], documents = [], link, repost, poll, anonymous }) {
      const id = crypto.randomUUID();
      const folder = postFolder(myId, id, anonymous);
      const [media, docs] = await Promise.all([uploadPostImages(images, folder), uploadPostDocuments(documents, folder)]);
      const text = (content || "").trim();
      const { error } = await supabase.from("community_discussions").insert({
        id,
        community_id: cid,
        community_name: community?.name || null,
        author_id: myId,
        ...authorFields(me, anonymous),
        content: text,
        image_urls: [...media, ...docs, ...extraMediaEntries({ link, repost })],
        document_urls: [],
        video_urls: [],
        is_anonymous: !!anonymous,
        poll_data: pollFromInput(poll, myId, anonymous),
      });
      if (error) throw await fail(error, "Couldn't publish your post");
      notifyMembers(cid, myId, {
        type: "discussion",
        title: `${anonymous ? me?.anonymous_name || "Anonymous" : me?.display_name || "User"} in ${community?.name || "your community"}`,
        body: text,
        data: { postId: id, communityId: cid, screen: "discussion" },
      });
      return this.fetchOne(id);
    },
  };
}

// ── Flash posts (flash_discussions) ──────────────────────────────────────────
export function flashAdapter(flash) {
  const fid = flash?.id;
  const full = !!flash?.creator_id;
  const roleOf = full ? (uid) => roleIn(flash, uid, true) : null;
  const toPost = (row) => ({ ...row, poll: row.poll || null, share_count: row.share_count || 0 });
  return {
    kind: "flash",
    reactionKind: "flash",
    viewKind: "flash",
    reportType: "post",
    space: { kind: "flash", id: fid, name: flash?.name || "this Flash" },
    path: (p) => `/flashes/${p.community_id || fid}/post/${p.id}`,
    shareUrl: (p) =>
      shortShareUrl("flash-post", p.id, `${window.location.origin}/flashes/${p.community_id || fid}/post/${p.id}`),
    toPost,
    roleOf,
    canAnnounce: (myId) => isStaff(flash, myId),
    announceKind: "flash",
    canModerate: (myId) => isStaff(flash, myId),
    like: (p, myId) => rpc("toggle_flash_discussion_like", { p_post_id: p.id, p_user_id: myId }, "Couldn't update the like"),
    dislike: (p, myId) => rpc("toggle_flash_discussion_dislike", { p_post_id: p.id, p_user_id: myId }, "Couldn't update the dislike"),
    vote: (p, optionId) => voteOnPoll(p.id, optionId),
    async remove(p) {
      const ok = await rpc("delete_flash_discussion", { p_post_id: p.id, p_user_id: p.author_id || "" }, "Couldn't delete the post");
      if (ok !== true) throw new Error("Couldn't delete the post");
    },
    share: null,
    canHide: false,
    allowAnonymousPosts: flash?.allow_anonymous !== false,
    comments: {
      anonymous: false,
      roleOf,
      async fetch(p) {
        const { data, error } = await supabase
          .from("flash_discussion_comments")
          .select("id, discussion_id, parent_comment_id, author_id, author_name, author_avatar_url, content, likes, dislikes, sticker_url, created_at, is_deleted")
          .eq("discussion_id", p.id)
          .eq("is_deleted", false)
          .order("created_at", { ascending: true })
          .limit(500);
        if (error) throw await fail(error, "Couldn't load comments");
        return data || [];
      },
      async create(p, { content, parentId, parent, me, myId, stickerUrl }) {
        const text = content.trim();
        if (!text && !stickerUrl) throw new Error("Write a comment first.");
        if (text.length > 2000) throw new Error("Comments can be up to 2,000 characters.");
        const id = crypto.randomUUID();
        const { error } = await supabase.from("flash_discussion_comments").insert({
          id,
          discussion_id: p.id,
          author_id: myId,
          ...authorFields(me, false),
          content: text,
          likes: [],
          parent_comment_id: parentId || null,
          ...(stickerUrl ? { sticker_url: stickerUrl } : {}),
        });
        if (error) throw await fail(error, "Couldn't post your comment");
        // Let the person being replied to know (best effort), as the app.
        const target = parent ? parent.author_id : p.is_anonymous ? null : p.author_id;
        const name = me?.display_name || "User";
        if (target && target !== myId) {
          notifyUser(target, {
            type: "comment",
            title: `${name} commented on your post`,
            body: text.length > 50 ? `${text.slice(0, 50)}...` : text,
            data: { postId: p.id, commentId: id, otherUserId: myId, otherUserName: name, screen: "post_detail" },
          });
        }
      },
      async fetchForPosts(ids) {
        if (!ids.length) return [];
        const { data, error } = await supabase.from("flash_discussion_comments")
          .select("id, discussion_id, parent_comment_id, author_id, author_name, author_avatar_url, content, likes, dislikes, sticker_url, created_at, is_deleted")
          .in("discussion_id", ids).eq("is_deleted", false).order("created_at", { ascending: true }).limit(3000);
        if (error) throw await fail(error, "Couldn't load replies");
        return (data || []).map((c) => ({ ...c, post_id: c.discussion_id }));
      },
      vote: (c, next, current) => flipVote("toggle_flash_comment_vote", { p_comment_id: c.id }, next, current),
      async remove(c) {
        const { error } = await supabase.from("flash_discussion_comments").delete().eq("id", c.id);
        if (error) throw await fail(error, "Couldn't delete the comment");
      },
    },
    async fetchOne(id) {
      const { data, error } = await supabase.from("flash_discussions_public").select("*").eq("id", id).maybeSingle();
      if (error) throw await fail(error, "Couldn't load this post");
      return data && !data.is_deleted ? toPost(data) : null;
    },
    async fetchPage(before) {
      let q = supabase.from("flash_discussions_public").select("*").eq("community_id", fid).eq("is_deleted", false);
      if (before) q = q.lt("created_at", before);
      const { data, error } = await q.order("created_at", { ascending: false }).limit(20);
      if (error) throw await fail(error, "Couldn't load posts");
      return (data || []).map(toPost);
    },
    async create({ me, myId, content, images = [], documents = [], link, repost, poll, anonymous }) {
      const id = crypto.randomUUID();
      const folder = postFolder(myId, id, anonymous);
      const [media, docs] = await Promise.all([uploadPostImages(images, folder), uploadPostDocuments(documents, folder)]);
      const { error } = await supabase.from("flash_discussions").insert({
        id,
        community_id: fid,
        author_id: myId,
        ...authorFields(me, anonymous),
        author_username: anonymous ? null : me?.username || null,
        content: (content || "").trim(),
        is_anonymous: !!anonymous,
        media_urls: [...media, ...docs, ...extraMediaEntries({ link, repost })],
        poll: pollFromInput(poll, myId, anonymous),
      });
      if (error) throw await fail(error, "Couldn't publish your post");
      return this.fetchOne(id);
    },
  };
}
