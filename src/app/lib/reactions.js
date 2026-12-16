import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "../../lib/supabase";

/**
 * Emoji reactions, as the app (lib/features/reactions/reactions.dart).
 *
 * A reaction sits on top of the like: the like button is still a plain ❤️;
 * the reaction tray offers the space's six quick emoji (or the defaults) and
 * any other emoji. Picking one likes the post through its usual path, then
 * stores the emoji. One reaction per person per post; un-liking clears it.
 *
 * Kinds: "post" (feed), "discussion" (community posts), "flash" (Flash posts).
 * Space kinds for the quick six: "community", "flash".
 */
export const QUICK_REACTIONS = ["❤️", "🔥", "😂", "😮", "👏", "😢"];
const isHeart = (e) => !e || e === "❤️" || e === "❤";
const EMPTY = Object.freeze({ counts: {}, mine: null });

const data = new Map(); // "kind:id" -> { counts, mine }
const pending = new Map(); // kind -> Set(id)
const quickCache = new Map();
const listeners = new Set();
let version = 0;
let timer = null;

function emit() {
  version++;
  listeners.forEach((l) => l());
}

async function load() {
  timer = null;
  const batch = [...pending.entries()];
  pending.clear();
  for (const [kind, set] of batch) {
    const ids = [...set];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const { data: r, error } = await supabase.rpc("content_reactions_summary", { p_kind: kind, p_ids: chunk });
      if (error) continue;
      for (const id of chunk) {
        const row = r?.[id];
        data.set(`${kind}:${id}`, row ? { counts: { ...(row.r || {}) }, mine: row.mine || null } : EMPTY);
      }
    }
  }
  emit();
}

function ensure(kind, id) {
  const key = `${kind}:${id}`;
  if (data.has(key) || pending.get(kind)?.has(id)) return;
  if (!pending.has(kind)) pending.set(kind, new Set());
  pending.get(kind).add(id);
  timer ??= setTimeout(load, 250);
}

export function reactionsOf(kind, id) {
  return data.get(`${kind}:${id}`) || EMPTY;
}

/** Live reaction summary for one post. */
export function useReactions(kind, id) {
  useEffect(() => {
    if (kind && id) ensure(kind, id);
  }, [kind, id]);
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return kind && id ? reactionsOf(kind, id) : EMPTY;
}

/** Every emoji with its count (❤️ worked out from the like count), biggest first. */
export function breakdown(summary, likeCount) {
  const others = Object.values(summary.counts).reduce((a, b) => a + b, 0);
  const all = { ...summary.counts };
  const hearts = likeCount - others;
  if (hearts > 0) all["❤️"] = hearts;
  return Object.entries(all).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
}

/**
 * Sets my emoji (null or ❤️ = a plain like). Shows at once; the server needs
 * the like first, so a just-sent like gets a moment to land.
 */
export async function setMyReaction(kind, id, emoji) {
  const key = `${kind}:${id}`;
  const before = data.get(key) || EMPTY;
  const next = isHeart(emoji) ? null : emoji;
  if (before.mine === next) return;
  const counts = { ...before.counts };
  if (before.mine) {
    const n = (counts[before.mine] || 1) - 1;
    if (n <= 0) delete counts[before.mine];
    else counts[before.mine] = n;
  }
  if (next) counts[next] = (counts[next] || 0) + 1;
  data.set(key, { counts, mine: next });
  emit();
  for (let attempt = 0; ; attempt++) {
    const { error } = await supabase.rpc("set_content_reaction", { p_kind: kind, p_id: id, p_emoji: next });
    if (!error) return;
    if (!String(error.message || "").includes("first") || attempt === 3) {
      data.set(key, before);
      emit();
      throw new Error("Couldn't save your reaction");
    }
    await new Promise((r) => setTimeout(r, 700));
  }
}

/** The space's six quick reactions (the defaults when it set none). */
export function quickReactions(spaceKind, spaceId) {
  if (!spaceKind || !spaceId) return Promise.resolve(QUICK_REACTIONS);
  const key = `${spaceKind}:${spaceId}`;
  if (!quickCache.has(key)) {
    quickCache.set(key, supabase
      .rpc("space_quick_reactions", { p_space_kind: spaceKind, p_id: spaceId })
      .then(({ data: list }) => (Array.isArray(list) && list.length === 6 ? list : QUICK_REACTIONS))
      .catch(() => QUICK_REACTIONS));
  }
  return quickCache.get(key);
}

/** Hosts and admins choose their space's quick six (null = back to the defaults). */
export async function saveQuickReactions(spaceKind, spaceId, list) {
  const { data: saved, error } = await supabase.rpc("set_space_quick_reactions", {
    p_space_kind: spaceKind, p_id: spaceId, p_emojis: list,
  });
  if (error) throw new Error(error.message || "Couldn't save the reactions");
  quickCache.set(`${spaceKind}:${spaceId}`, Promise.resolve(Array.isArray(saved) && saved.length === 6 ? saved : QUICK_REACTIONS));
  return saved;
}
