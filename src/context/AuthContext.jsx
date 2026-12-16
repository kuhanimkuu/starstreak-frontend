import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { reportDeviceSignIn } from "../lib/deviceSignIn";

const AuthContext = createContext(null);

/**
 * The signed-in account. Like the phone app, a new account (email code or
 * Google) has no profile until the person finishes set-up on /welcome
 * (complete_profile): `needsProfile` is true until then. Profiles are never
 * created behind the person's back any more.
 *
 * profileState: "none" (signed out) | "loading" | "ready" | "missing" | "error"
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileState, setProfileState] = useState("none");
  const [authLoading, setAuthLoading] = useState(true);
  const navigate = useNavigate();
  const loadSeq = useRef(0);

  const loadProfile = useCallback(async (uid) => {
    const seq = ++loadSeq.current;
    setProfileState((s) => (s === "ready" ? s : "loading"));
    const { data, error } = await supabase.rpc("get_website_profile", { p_firebase_uid: uid });
    if (seq !== loadSeq.current) return;
    if (error) {
      setProfileState("error");
      return;
    }
    const row = data?.[0] || null;
    setProfile(row);
    setProfileState(row ? "ready" : "missing");
  }, []);

  useEffect(() => {
    // onAuthStateChange fires immediately with INITIAL_SESSION, so no getSession() is needed.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Reset emails sent without a redirect (e.g. from the app) land on the Site URL:
      // send them to the new-password form wherever they arrive.
      if (event === "PASSWORD_RECOVERY" && !window.location.pathname.endsWith("reset-password")) {
        navigate("/reset-password", { replace: true });
      }
      setUser(session?.user || null);
      // Auth state is known straight away: don't wait for the profile to unblock the site.
      setAuthLoading(false);
      if (session?.user) {
        if (event === "SIGNED_IN") reportDeviceSignIn(session);
        // Token refreshes don't change who's signed in; skip the reload.
        if (event !== "TOKEN_REFRESHED") loadProfile(session.user.id).catch(() => setProfileState("error"));
      } else {
        loadSeq.current++;
        setProfile(null);
        setProfileState("none");
      }
    });

    return () => subscription.unsubscribe();
  }, [navigate, loadProfile]);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user.id);
  }, [user, loadProfile]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authLoading,
        profileState,
        profileLoading: !!user && (profileState === "loading" || profileState === "none"),
        needsProfile: !!user && profileState === "missing",
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
