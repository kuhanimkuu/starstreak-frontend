import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import Turnstile from "../Turnstile";
import { AuthError } from "../ui/AuthShell";
import { useCaptcha, isCaptchaError, CAPTCHA_ERROR } from "../../lib/useCaptcha";

// Email sign-in with a 6-digit code, the same as the phone app
// (signInWithOtp with shouldCreateUser, then verifyOtp type "email"). The code
// both signs in existing accounts and creates new ones; new accounts then
// finish their profile on /welcome.

const CODE_LENGTH = 6; // kEmailCodeLength in the app
const RESEND_GAP = 60; // seconds
const MAX_WRONG_TRIES = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function codeError(err) {
  const msg = (err?.message || "").toLowerCase();
  if (isCaptchaError(err)) return CAPTCHA_ERROR;
  if (msg.includes("security purposes") || msg.includes("too many") || msg.includes("rate limit")) {
    return "Too many codes requested. Please wait a minute and try again";
  }
  if (msg.includes("expired") || msg.includes("invalid") || msg.includes("otp") || msg.includes("token")) {
    return "That code is wrong or has expired. Check it or send a new one";
  }
  if (msg.includes("signups not allowed") || msg.includes("disabled")) {
    return "Sign-up with email is turned off right now. Try Google instead";
  }
  if (msg.includes("fetch") || msg.includes("network")) {
    return "No internet connection. Please check your connection and try again";
  }
  return "Couldn't sign you in. Please try again";
}

/** onSignedIn() runs once the code is accepted and the session exists. */
export default function EmailCodeSignIn({ buttonText = "Continue with email", onSignedIn, disabled = false }) {
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [wrongTries, setWrongTries] = useState(0);
  const [notice, setNotice] = useState("");
  const captcha = useCaptcha();
  const codeInput = useRef(null);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [secondsLeft]);

  useEffect(() => {
    if (step === "code") codeInput.current?.focus();
  }, [step]);

  async function sendCode() {
    const captchaToken = await captcha.getToken();
    const { error: err } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: true, captchaToken },
    });
    captcha.used();
    return err;
  }

  async function requestCode(e) {
    e.preventDefault();
    setError("");
    if (!EMAIL_RE.test(email.trim())) {
      setError(email.trim() ? "Please enter a valid email" : "Please enter your email");
      return;
    }
    setBusy(true);
    const err = await sendCode();
    setBusy(false);
    if (err) {
      setError(codeError(err));
      return;
    }
    setCode("");
    setWrongTries(0);
    setSecondsLeft(RESEND_GAP);
    setStep("code");
  }

  async function verify(value = code) {
    const token = value.trim();
    if (busy || wrongTries >= MAX_WRONG_TRIES || token.length !== CODE_LENGTH) return;
    setError("");
    setNotice("");
    setBusy(true);
    const { data, error: err } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token,
      type: "email",
    });
    if (err || !data?.user) {
      setBusy(false);
      setWrongTries((n) => n + 1);
      setError(codeError(err || { message: "invalid" }));
      setCode("");
      codeInput.current?.focus();
      return;
    }
    await onSignedIn?.(data.user);
    setBusy(false);
  }

  async function resend() {
    if (busy || secondsLeft > 0) return;
    setError("");
    setNotice("");
    setBusy(true);
    const err = await sendCode();
    setBusy(false);
    if (err) {
      setError(codeError(err));
      return;
    }
    setWrongTries(0);
    setCode("");
    setSecondsLeft(RESEND_GAP);
    setNotice("New code sent");
  }

  if (step === "code") {
    const locked = wrongTries >= MAX_WRONG_TRIES;
    return (
      <div>
        <h2 className="text-center text-lg font-bold text-star">Check your email</h2>
        <p className="mt-1 text-center text-sm text-mist">
          Enter the {CODE_LENGTH}-digit code we sent to<br />
          <span className="font-semibold text-star">{email.trim().toLowerCase()}</span>
        </p>
        <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="mt-6 space-y-4">
          <AuthError>{locked ? "Too many wrong codes. Send a new code to try again" : error}</AuthError>
          {notice && !error && <p className="text-center text-sm text-green-400" role="status">{notice}</p>}
          <input
            ref={codeInput}
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label={`${CODE_LENGTH}-digit code`}
            maxLength={CODE_LENGTH}
            value={code}
            disabled={locked || busy}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH);
              setCode(v);
              if (v.length === CODE_LENGTH) verify(v);
            }}
            className="field text-center font-mono text-3xl tracking-[0.5em]"
            placeholder={"•".repeat(CODE_LENGTH)}
          />
          <button type="submit" disabled={busy || locked || code.length !== CODE_LENGTH} className="btn-flare w-full disabled:opacity-50">
            {busy ? "Checking…" : "Continue"}
          </button>
        </form>
        <p className="mt-5 text-center text-xs text-dust">Can't find it? Check your spam folder.</p>
        <div className="mt-3 flex flex-col items-center gap-2 text-sm">
          <button type="button" onClick={resend} disabled={busy || secondsLeft > 0}
                  className="font-semibold text-accent hover:text-gold disabled:text-dust disabled:hover:text-dust">
            {secondsLeft > 0 ? `Send a new code in ${secondsLeft}s` : busy ? "Sending…" : "Send a new code"}
          </button>
          <button type="button" onClick={() => { setStep("email"); setError(""); setNotice(""); }} className="text-mist hover:text-star">
            Use a different email
          </button>
        </div>
        {/* A new code needs a fresh security check, ready in the background. */}
        <div className="mt-3 flex justify-center"><Turnstile key={captcha.captchaKey} onToken={captcha.onToken} /></div>
      </div>
    );
  }

  return (
    <form onSubmit={requestCode} className="space-y-4" noValidate>
      <AuthError>{error}</AuthError>
      <div>
        <label htmlFor="code-email" className="field-label">Email</label>
        <input
          id="code-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="field"
          placeholder="you@example.com"
          autoComplete="email"
        />
      </div>
      <Turnstile key={captcha.captchaKey} onToken={captcha.onToken} />
      <button type="submit" disabled={busy || disabled} className="btn-flare w-full disabled:opacity-50">
        {busy ? "Sending code…" : buttonText}
      </button>
      <p className="text-center text-xs text-dust">We'll email you a {CODE_LENGTH}-digit code. No password needed.</p>
    </form>
  );
}
