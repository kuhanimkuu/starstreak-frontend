import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { FiCamera, FiCheckCircle, FiXCircle, FiArrowLeft } from "react-icons/fi";
import AuthShell, { AuthError } from "../components/ui/AuthShell";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import { nextPath } from "../lib/nextPath";
import { shrinkImage } from "../lib/image";

// The phone app's ProfileSetupScreen on the web: shown once after the first
// sign-in (email code or Google). Step 1: name, username (checked live) and
// date of birth. Step 2: optional photo and bio, and the terms. The date of
// birth only decides whether they can join (13+) and whether a parent or
// guardian must agree (under 18); it isn't sent to the server. Everything is
// checked again by complete_profile.

const MINIMUM_AGE = 13; // kMinimumAge
const ADULT_AGE = 18; // kAdultAge
const UNDER_AGE_KEY = "ss_signup_under_age_v1";
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

function ageOn(birth, today = new Date()) {
  let age = today.getFullYear() - birth.getFullYear();
  const passed =
    today.getMonth() > birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() >= birth.getDate());
  if (!passed) age--;
  return age;
}

function profileError(code = "") {
  if (code.includes("username_taken")) return "That username was just taken. Please pick another";
  if (code.includes("username_reserved")) return "That username is reserved";
  if (code.includes("invalid_username")) return "Usernames are 3-20 letters, numbers or underscores";
  if (code.includes("invalid_name")) return "Your name needs 2 to 50 characters";
  if (code.includes("invalid_bio")) return "Your bio is too long";
  if (code.includes("invalid_avatar")) return "That photo could not be used. Please choose it again";
  if (code.includes("terms_required")) return "Please accept the Terms of Service and Privacy Policy";
  if (code.includes("slow_down")) return "Too many attempts. Please wait a moment and try again";
  return "Couldn't create your profile. Please try again";
}

function suggestions(user) {
  const meta = user?.user_metadata || {};
  const rawName = meta.full_name || meta.name;
  const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : "";
  const source = name || (user?.email || "").split("@")[0];
  let username = source.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 15);
  if (username.length < 3) username = `user${username}`;
  const pic = meta.avatar_url || meta.picture;
  const googlePhoto = typeof pic === "string" && pic.startsWith("https://lh3.googleusercontent.com/") ? pic : null;
  return { name, username, googlePhoto };
}

export default function Welcome() {
  const { user, authLoading, profileLoading, profileState, refreshProfile } = useAuth();
  const navigate = useNavigate();

  if (authLoading || profileLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-night-900">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-night-600 border-t-flare" />
      </div>
    );
  }
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent("/welcome")}`} replace />;
  if (profileState === "ready") return <Navigate to={nextPath()} replace />;
  return <ProfileSetup user={user} onDone={async () => { await refreshProfile(); navigate(nextPath(), { replace: true }); }} />;
}

function ProfileSetup({ user, onDone }) {
  const [suggested] = useState(() => suggestions(user));
  const [step, setStep] = useState(0);
  const [name, setName] = useState(suggested.name);
  const [username, setUsername] = useState(suggested.username);
  // The server's answer for one username: { value, result }.
  const [check, setCheck] = useState({ value: "", result: "unknown" });
  const [birth, setBirth] = useState("");
  const [underAge, setUnderAge] = useState(() => localStorage.getItem(UNDER_AGE_KEY) === "1");
  const [bio, setBio] = useState("");
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoUpload, setPhotoUpload] = useState(null); // Promise<string url>
  const uploadedPath = useRef(null);
  const [guardianAgreed, setGuardianAgreed] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState("");
  const checkSeq = useRef(0);
  const fileInput = useRef(null);

  const birthDate = birth ? new Date(`${birth}T00:00:00`) : null;
  const isMinor = birthDate && ageOn(birthDate) < ADULT_AGE;
  const today = new Date().toISOString().slice(0, 10);

  const wanted = username.trim().toLowerCase();
  // idle | checking | ok | taken | reserved | invalid | unknown
  const nameState = !USERNAME_RE.test(wanted)
    ? (wanted ? "invalid" : "idle")
    : check.value === wanted ? check.result : "checking";

  // Live username check, 450 ms after typing stops; replies to older text are ignored.
  useEffect(() => {
    if (!USERNAME_RE.test(wanted)) return;
    const seq = ++checkSeq.current;
    const t = setTimeout(async () => {
      const { data, error: err } = await supabase.rpc("check_username", { p_username: wanted });
      if (seq !== checkSeq.current) return;
      // Couldn't check (offline, slowed down): the server checks again on Finish.
      const result = err ? "unknown" : ({ ok: "ok", taken: "taken", reserved: "reserved", invalid: "invalid" }[data] || "unknown");
      setCheck({ value: wanted, result });
    }, 450);
    return () => clearTimeout(t);
  }, [wanted]);

  useEffect(() => () => photoPreview && URL.revokeObjectURL(photoPreview), [photoPreview]);

  async function signOut() {
    await supabase.auth.signOut();
    window.location.assign("/");
  }

  function next(e) {
    e.preventDefault();
    setError("");
    const n = name.trim().replace(/\s+/g, " ");
    if (n.length < 2) return setError("Your name needs at least 2 characters");
    if (n.length > 50) return setError("Your name can be at most 50 characters");
    if (!USERNAME_RE.test(username.trim().toLowerCase())) return setError("Use 3-20 letters, numbers or underscores");
    if (nameState === "checking") return;
    if (nameState !== "ok" && nameState !== "unknown") return;
    if (!birthDate || Number.isNaN(birthDate.getTime()) || birth > today) return setError("Enter your date of birth");
    if (ageOn(birthDate) < MINIMUM_AGE) {
      localStorage.setItem(UNDER_AGE_KEY, "1");
      setUnderAge(true);
      return;
    }
    setStep(1);
  }

  async function pickPhoto(e) {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    if (!picked.type.startsWith("image/")) {
      setError("Choose a photo (JPEG, PNG, WebP or GIF)");
      return;
    }
    setError("");
    // Replacing a photo that already uploaded: remove the old file.
    if (uploadedPath.current) {
      supabase.storage.from("avatars").remove([uploadedPath.current]).catch(() => {});
      uploadedPath.current = null;
    }
    const file = await shrinkImage(picked, { max: 512, quality: 0.85 });
    if (file.size > 5 * 1024 * 1024) {
      setError("That photo is too big (5 MB at most)");
      return;
    }
    setPhotoPreview(URL.createObjectURL(file));
    // Starts straight away, so Finish only waits for whatever is left.
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const upload = supabase.storage.from("avatars")
      .upload(path, file, { contentType: file.type, upsert: false })
      .then(({ error: err }) => {
        if (err) throw err;
        uploadedPath.current = path;
        return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      });
    upload.catch(() => {});
    setPhotoUpload(upload);
  }

  function removePhoto() {
    if (uploadedPath.current) supabase.storage.from("avatars").remove([uploadedPath.current]).catch(() => {});
    uploadedPath.current = null;
    setPhotoUpload(null);
    setPhotoPreview(null);
  }

  async function finish(e) {
    e.preventDefault();
    if (finishing) return;
    if (isMinor && !guardianAgreed) return setError("Ask a parent or guardian, then tick the box to show they agree");
    if (!agreed) return setError("Please accept the Terms of Service and Privacy Policy");
    setFinishing(true);
    setError("");

    let avatarUrl = null;
    if (photoUpload) {
      try {
        avatarUrl = await photoUpload;
      } catch {
        setFinishing(false);
        return setError("Your photo didn't upload. Choose it again or remove it");
      }
    }

    const { error: err } = await supabase.rpc("complete_profile", {
      p_display_name: name.trim().replace(/\s+/g, " "),
      p_username: username.trim().toLowerCase(),
      p_avatar_url: avatarUrl || suggested.googlePhoto,
      p_bio: bio.trim() || null,
      p_accepted_terms: agreed,
    });
    // profile_exists: finished on another device, or a retry after a lost reply. Carry on.
    if (err && !(err.message || "").includes("profile_exists")) {
      setFinishing(false);
      const msg = profileError(err.message || "");
      setError(msg);
      // A taken username has to be fixed on the first step.
      if (msg.toLowerCase().includes("username")) {
        setStep(0);
        if (msg.includes("taken")) setCheck({ value: wanted, result: "taken" });
        else if (msg.includes("reserved")) setCheck({ value: wanted, result: "reserved" });
      }
      return;
    }
    await onDone();
  }

  if (underAge) {
    return (
      <AuthShell title="Sorry, you can't join yet" subtitle={`Starstreak is for people aged ${MINIMUM_AGE} and older.`} back="/" >
        <button onClick={signOut} className="btn-flare w-full">OK</button>
      </AuthShell>
    );
  }

  const hint = {
    taken: "That username is taken",
    reserved: "That username is reserved",
    invalid: "3-20 letters, numbers or underscores",
    ok: "Available",
  }[nameState];
  const hintTone = nameState === "ok" ? "text-green-400" : "text-red-300";

  return (
    <AuthShell
      title={step === 0 ? "Set up your profile" : "Add a photo and bio"}
      subtitle={step === 0 ? "This is how people will see you on Starstreak." : "Optional — you can change these any time."}
      back="/"
    >
      <div className="mb-4 flex items-center justify-between text-xs text-dust">
        {step === 1 ? (
          <button type="button" onClick={() => { setStep(0); setError(""); }} className="inline-flex items-center gap-1 text-mist hover:text-star">
            <FiArrowLeft /> Back
          </button>
        ) : <span />}
        <span>{step + 1} of 2</span>
      </div>
      <AuthError>{error}</AuthError>

      {step === 0 ? (
        <form onSubmit={next} className="space-y-4" noValidate>
          <div>
            <label htmlFor="ps-name" className="field-label">Your name</label>
            <input id="ps-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={50}
                   className="field" autoComplete="name" autoFocus />
          </div>
          <div>
            <label htmlFor="ps-username" className="field-label">Username</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-dust">@</span>
              <input id="ps-username" value={username} maxLength={20} autoCapitalize="none" spellCheck={false}
                     onChange={(e) => setUsername(e.target.value.toLowerCase())}
                     className="field !pl-8 !pr-10" autoComplete="username" />
              <span className="absolute right-3 top-1/2 -translate-y-1/2">
                {nameState === "checking" && <span className="block h-4 w-4 animate-spin rounded-full border-2 border-night-600 border-t-flare" />}
                {nameState === "ok" && <FiCheckCircle className="text-green-400" />}
                {["taken", "reserved", "invalid"].includes(nameState) && <FiXCircle className="text-red-300" />}
              </span>
            </div>
            {hint && <p className={`mt-1 text-xs ${hintTone}`}>{hint}</p>}
          </div>
          <div>
            <label htmlFor="ps-birth" className="field-label">Date of birth</label>
            <input id="ps-birth" type="date" value={birth} max={today} min="1900-01-01"
                   onChange={(e) => setBirth(e.target.value)} className="field" />
            <p className="mt-1 text-xs text-dust">Only used to check you can join. It isn't shown on your profile.</p>
          </div>
          <button type="submit" disabled={nameState === "checking"} className="btn-flare w-full disabled:opacity-50">Next</button>
          <p className="text-center text-sm">
            <button type="button" onClick={signOut} className="text-mist hover:text-star">Not you? Sign out</button>
          </p>
        </form>
      ) : (
        <form onSubmit={finish} className="space-y-4">
          <div className="flex flex-col items-center gap-2">
            <button type="button" onClick={() => fileInput.current?.click()}
                    className="relative grid h-28 w-28 place-items-center overflow-hidden rounded-full border-2 border-dashed border-night-500 bg-night-800 text-dust hover:border-flare hover:text-flare"
                    aria-label={photoPreview ? "Change photo" : "Add a photo"}>
              {photoPreview || suggested.googlePhoto
                ? <img src={photoPreview || suggested.googlePhoto} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                : <FiCamera size={28} />}
            </button>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={pickPhoto} />
            {photoPreview && <button type="button" onClick={removePhoto} className="text-xs text-mist hover:text-star">Remove photo</button>}
          </div>
          <div>
            <label htmlFor="ps-bio" className="field-label">Bio</label>
            <textarea id="ps-bio" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={300} rows={3}
                      className="field resize-none" placeholder="A line or two about you" />
            <p className="mt-1 text-right text-xs text-dust">{bio.length}/300</p>
          </div>
          {isMinor && (
            <label className="flex items-start gap-3 text-sm text-mist">
              <input type="checkbox" checked={guardianAgreed} onChange={(e) => { setGuardianAgreed(e.target.checked); setError(""); }} className="mt-1 accent-[#FF6D1F]" />
              <span>You're under {ADULT_AGE}, so a parent or guardian needs to agree. My parent or guardian agrees to me using Starstreak.</span>
            </label>
          )}
          <label className="flex items-start gap-3 text-sm text-mist">
            <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(""); }} className="mt-1 accent-[#FF6D1F]" />
            <span>
              I agree to Starstreak's{" "}
              <Link to="/terms" target="_blank" className="font-semibold text-accent hover:text-gold">Terms of Service</Link> and{" "}
              <Link to="/privacy" target="_blank" className="font-semibold text-accent hover:text-gold">Privacy Policy</Link>
            </span>
          </label>
          <button type="submit" disabled={finishing} className="btn-flare w-full disabled:opacity-50">
            {finishing ? "Finishing…" : "Finish"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
