import { useState } from "react";
import { supabase } from "../lib/supabase";
import { nextPath } from "../lib/nextPath";
import { Link, useNavigate } from "react-router-dom";
import { FcGoogle } from "react-icons/fc";
import AuthShell, { AuthError, OrDivider, googleBtn } from "../components/ui/AuthShell";
import Turnstile from "../components/Turnstile";
import EmailCodeSignIn from "../components/auth/EmailCodeSignIn";
import { useCaptcha, isCaptchaError, CAPTCHA_ERROR } from "../lib/useCaptcha";
import { signInWithGoogle } from "../lib/googleSignIn";

// Kept for older accounts that were made with a password (as in the app,
// behind "Sign in with a password instead").
function PasswordSignIn({ onSignedIn }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const captcha = useCaptcha();

  async function handleLogin(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const captchaToken = await captcha.getToken();
    const { error: err } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } });
    captcha.used();
    if (err) {
      setError(isCaptchaError(err) ? CAPTCHA_ERROR : "Invalid email or password.");
      setLoading(false);
    } else {
      onSignedIn();
    }
  }

  return (
    <form onSubmit={handleLogin} className="space-y-4">
      <AuthError>{error}</AuthError>
      <div>
        <label htmlFor="login-email" className="field-label">Email</label>
        <input id="login-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
               className="field" placeholder="you@example.com" autoComplete="email" />
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="login-password" className="field-label">Password</label>
          <Link to="/forgot-password" className="text-xs text-accent hover:text-gold">Forgot password?</Link>
        </div>
        <input id="login-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
               className="field" placeholder="Enter your password" autoComplete="current-password" />
      </div>
      <Turnstile key={captcha.captchaKey} onToken={captcha.onToken} />
      <button type="submit" disabled={loading} className="btn-flare w-full disabled:opacity-50">
        {loading ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

/**
 * Sign in and sign up are the same thing with an email code: a new email gets
 * an account, then the profile set-up on /welcome (the app's routes send
 * anyone without a profile there).
 */
export function SignInOptions({ mode = "login" }) {
  const navigate = useNavigate();
  const [usePassword, setUsePassword] = useState(false);
  const [error, setError] = useState("");
  const [googleBusy, setGoogleBusy] = useState(false);

  const done = () => navigate(nextPath(), { replace: true });

  async function handleGoogle() {
    setError("");
    setGoogleBusy(true);
    const err = await signInWithGoogle();
    if (err) {
      setError(`Failed to ${mode === "signup" ? "sign up" : "sign in"} with Google. Please try again.`);
      setGoogleBusy(false);
    }
  }

  return (
    <>
      <AuthError>{error}</AuthError>
      {usePassword ? <PasswordSignIn onSignedIn={done} /> : <EmailCodeSignIn onSignedIn={done} disabled={googleBusy} />}

      <OrDivider />

      <button onClick={handleGoogle} disabled={googleBusy} className={googleBtn}>
        <FcGoogle className="text-xl" /> Continue with Google
      </button>

      {mode === "login" && (
        <p className="mt-5 text-center text-sm">
          <button type="button" onClick={() => setUsePassword((v) => !v)} className="text-mist hover:text-star">
            {usePassword ? "Sign in with an email code instead" : "Sign in with a password instead"}
          </button>
        </p>
      )}
    </>
  );
}

export default function Login() {
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your Starstreak account">
      <SignInOptions mode="login" />
      <p className="mt-8 text-center text-sm text-mist">
        New to Starstreak?{" "}
        <Link to={`/signup${window.location.search}`} className="font-semibold text-accent hover:text-gold">
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}
