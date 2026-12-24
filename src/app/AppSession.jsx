import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import {
  fetchAppFlags, fetchMe, setMutedUsers, setPostFlag, setSavedPosts, unreadNotificationCount,
} from "./lib/api";

const AppSessionContext = createContext(null);

/**
 * Your own account data for the web app: profile (from the `me` view), who you
 * follow, posts you've hidden or muted, and your block / mute lists — used to
 * filter feeds the same way the phone app does.
 *
 * Guests (signed out) get the same session with myId = null. They can browse
 * the feed, communities and Flashes; any action calls `requireAccount`, which
 * opens the "Join Starstreak" sheet (the app's AuthGuard).
 */
export function AppSessionProvider({ children }) {
  const { user } = useAuth();
  const [me, setMe] = useState(null);
  const [following, setFollowing] = useState(() => new Set());
  const [hiddenPostIds, setHiddenPostIds] = useState(() => new Set());
  const [mutedPostIds, setMutedPostIds] = useState(() => new Set());
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState(null);
  const [unread, setUnread] = useState(0);
  const [lastNotification, setLastNotification] = useState(null);
  const [joinPrompt, setJoinPrompt] = useState(null);
  const [flags, setFlags] = useState({});

  const reload = useCallback(async () => {
    const data = await fetchMe();
    setMe(data.me);
    setFollowing(data.following);
    setHiddenPostIds(data.hiddenPostIds);
    setMutedPostIds(data.mutedPostIds);
    setReady(true);
  }, []);

  useEffect(() => {
    reload().catch(() => setReady(true));
  }, [reload, user?.id]);

  useEffect(() => {
    fetchAppFlags().then(setFlags);
  }, []);

  // Web-only accounts need a message key before anyone can write to them.
  // Late and in the background, so it never slows the first screen.
  const profileId = me?.firebase_uid;
  useEffect(() => {
    if (!profileId || profileId !== user?.id) return;
    const t = setTimeout(() => {
      import("./lib/messaging").then((m) => m.ensureMessageKey(profileId)).catch(() => {});
    }, 3000);
    return () => clearTimeout(t);
  }, [profileId, user?.id]);

  // Unread notification badge: live via Realtime, re-counted every minute as
  // a fallback (and whenever the tab comes back into view).
  const refreshUnread = useCallback(() => {
    if (user) unreadNotificationCount(user.id).then(setUnread).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refreshUnread();
    const channel = supabase
      .channel(`web-notifications:${user.id}:${Date.now()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        (payload) => {
          setLastNotification(payload.new);
          setUnread((n) => n + 1);
        })
      .subscribe();
    const timer = setInterval(refreshUnread, 60000);
    const onVisible = () => document.visibilityState === "visible" && refreshUnread();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, refreshUnread]);

  const notify = useCallback((message, tone = "info") => {
    setToast({ message, tone, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  /** True when signed in; otherwise shows the sign-up sheet ("…to like posts"). */
  const requireAccount = useCallback((action = "do that") => {
    if (user) return true;
    setJoinPrompt(action);
    return false;
  }, [user]);

  const value = useMemo(() => {
    const blocked = new Set(me?.blocked_users || []);
    const muted = new Set(me?.muted_users || []);
    const listToggle = (field, save) => async (id) => {
      const current = me?.[field] || [];
      const on = !current.includes(id);
      const next = on ? [...current, id] : current.filter((x) => x !== id);
      setMe((m) => ({ ...m, [field]: next }));
      try {
        await save(user.id, next);
        return on;
      } catch (e) {
        setMe((m) => ({ ...m, [field]: current }));
        throw e;
      }
    };
    return {
      myId: user?.id || null,
      isGuest: !user,
      me,
      ready,
      flags,
      following,
      setFollowing,
      hiddenPostIds,
      mutedPostIds,
      savedPostIds: new Set(me?.saved_posts || []),
      mutedUserIds: muted,
      blockedUserIds: blocked,
      /** Save / unsave a post (optimistic). Resolves to the new state. */
      toggleSaved: listToggle("saved_posts", setSavedPosts),
      /** Mute / unmute a person (their posts leave your feeds). */
      toggleMutedUser: listToggle("muted_users", setMutedUsers),
      /** Mute / unmute notifications for one post. */
      toggleMutedPost: async (postId) => {
        const on = !mutedPostIds.has(postId);
        const change = (add) => (s) => {
          const n = new Set(s);
          if (add) n.add(postId);
          else n.delete(postId);
          return n;
        };
        setMutedPostIds(change(on));
        try {
          await setPostFlag(postId, user.id, "muted", on);
          return on;
        } catch (e) {
          setMutedPostIds(change(!on));
          throw e;
        }
      },
      hidePostLocally: (id) => setHiddenPostIds((s) => new Set(s).add(id)),
      unhidePostLocally: (id) => setHiddenPostIds((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      }),
      reload,
      setMe,
      notify,
      toast,
      unread,
      setUnread,
      refreshUnread,
      lastNotification,
      requireAccount,
      joinPrompt,
      closeJoinPrompt: () => setJoinPrompt(null),
      /** Feed filter: hidden posts, blocked authors, muted authors (not anonymous ones). */
      isVisible: (p) =>
        !hiddenPostIds.has(p.id) &&
        !(p.author_id && blocked.has(p.author_id)) &&
        (p.is_anonymous || !p.author_id || !muted.has(p.author_id)),
    };
  }, [user, me, ready, flags, following, hiddenPostIds, mutedPostIds, reload, notify, toast, unread, refreshUnread, lastNotification, requireAccount, joinPrompt]);

  return <AppSessionContext.Provider value={value}>{children}</AppSessionContext.Provider>;
}

export function useAppSession() {
  return useContext(AppSessionContext);
}
