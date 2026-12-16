/** Open the post editor anywhere: { space?: {kind, id, name}, repost?: {id, name, username} }. */
export function openComposer(detail = {}) {
  window.dispatchEvent(new CustomEvent("ss:compose", { detail }));
}

/**
 * The post a repost points at (as the app): reposting a plain repost reposts
 * the original; a space's post is credited to the space, never the person.
 */
export function repostSource(post, media) {
  if (media?.repostSourceId && !(post.content || "").trim()) {
    return { id: media.repostSourceId, name: media.repost?.username ? null : media.repost?.name || null, username: media.repost?.username || null };
  }
  if (post.posted_as_kind && post.posted_as_name) return { id: post.id, name: post.posted_as_name, username: null };
  return { id: post.id, name: post.author_name, username: post.author_username };
}
