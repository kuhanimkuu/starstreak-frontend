import { supabase } from "./supabase";
import { nextPath } from "./nextPath";

/** Google sign-in for /login and /signup; comes back to the ?next= page. */
export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}${nextPath()}` },
  });
  return error;
}
