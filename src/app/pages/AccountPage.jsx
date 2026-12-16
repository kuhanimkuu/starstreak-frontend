import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  FiUser, FiMail, FiLock, FiBell, FiSlash, FiMapPin, FiDownload, FiTrash2, FiLogOut, FiEyeOff, FiChevronRight, FiFileText,
  FiShield, FiHelpCircle, FiCheck, FiNavigation,
} from "react-icons/fi";
import AppShell from "../AppShell";
import Avatar from "../components/Avatar";
import { Spinner } from "../components/Feed";
import { Toggle } from "../components/FormBits";
import { BackHeader } from "./PostPage";
import { supabase } from "../../lib/supabase";
import { fetchUsersByIds, unblockUser } from "../lib/api";
import {
  NOTIFICATION_GROUPS, checkUsername, confirmEmailChange, deleteMyAccount, downloadMyData, fetchMyAccount, prefOn,
  requestEmailChange, setPassword, updateMyProfile, uploadAvatar,
} from "../lib/people";
import { countryName, loadMyLocation, recordGpsFix, takeGpsFix } from "../lib/location";
import Creators from "../components/Creators";
import { useAppSession } from "../AppSession";

function Row({ icon: Icon, title, subtitle, to, onClick, danger }) {
  const inner = (
    <>
      <Icon className={`shrink-0 text-lg ${danger ? "text-red-400" : "text-flare"}`} />
      <span className="min-w-0 flex-1">
        <span className={`block font-semibold ${danger ? "text-red-400" : "text-star"}`}>{title}</span>
        {subtitle && <span className="block truncate text-sm text-dust">{subtitle}</span>}
      </span>
      {to && <FiChevronRight className="text-dust" />}
    </>
  );
  const cls = "flex w-full items-center gap-4 px-4 py-3.5 text-left hover:bg-night-800";
  return to ? <Link to={to} className={cls}>{inner}</Link> : <button onClick={onClick} className={cls}>{inner}</button>;
}

function Group({ title, children }) {
  return (
    <section className="border-b border-line py-2">
      <h2 className="px-4 pb-1 pt-2 text-xs font-bold uppercase tracking-wide text-dust">{title}</h2>
      {children}
    </section>
  );
}

/** The settings list (the app's SettingsScreen). */
function Home({ account, onChanged }) {
  const { notify, myId } = useAppSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  async function logout() {
    if (!window.confirm("Log out of Starstreak on this browser?")) return;
    await supabase.auth.signOut();
    navigate("/login");
  }

  async function remove() {
    if (!window.confirm("Delete Account?\n\nThis action will permanently delete your account and all data associated with it. This cannot be undone. Are you absolutely sure?")) return;
    if (!window.confirm("Final Confirmation\n\nYour posts, comments, communities you own, badges and messages will be deleted for good.")) return;
    setBusy(true);
    try {
      await deleteMyAccount();
      navigate("/", { replace: true });
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }

  async function exportData() {
    setBusy(true);
    try {
      await downloadMyData();
      notify("Your data is downloading");
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Link to="/account/edit" className="flex items-center gap-4 border-b border-line px-4 py-4 hover:bg-night-800">
        <Avatar size="lg" src={account.avatar_url} name={account.display_name} />
        <span className="min-w-0">
          <span className="block text-lg font-extrabold text-star">{account.display_name || "Your name"}</span>
          <span className="block text-dust">@{account.username}</span>
          <span className="text-sm font-semibold text-accent">Edit profile</span>
        </span>
      </Link>
      <Group title="Account">
        <Row icon={FiUser} title="Profile" subtitle={account.display_name || "Not set"} to="/account/edit" />
        <Row icon={FiMail} title="Email address" subtitle={account.email} to="/account/email" />
        <Row icon={FiLock} title="Password" subtitle="Set or change a password to sign in without a code" to="/account/password" />
      </Group>
      <Group title="Privacy">
        <div className="px-4 py-2">
          <Toggle label="Post anonymously by default" hint="You can still change per post" checked={!!account.default_anonymous_mode}
                  onChange={(v) => updateMyProfile(myId, { default_anonymous_mode: v }).then(onChanged).catch((e) => notify(e.message, "error"))} />
        </div>
        <Row icon={FiSlash} title="Blocked and muted" subtitle="People you've blocked or muted" to="/account/blocked" />
        <Row icon={FiMapPin} title="My location" subtitle="Decides which Regional spaces you can join" to="/account/location" />
      </Group>
      <Group title="Creators">
        <Row icon={FiUser} title="Stickers & avatars" subtitle="Your avatars and sticker packs" to="/account/creators" />
      </Group>
      <Group title="Notifications">
        <Row icon={FiBell} title="Notification Preferences" subtitle="Manage all your notification settings" to="/account/notifications" />
      </Group>
      <Group title="Your data">
        <Row icon={FiDownload} title="Download my data" subtitle="Your posts, comments and profile as a file" onClick={() => !busy && exportData()} />
      </Group>
      <Group title="About">
        <Row icon={FiHelpCircle} title="Help & Support" to="/support" />
        <Row icon={FiShield} title="Privacy Policy" to="/privacy" />
        <Row icon={FiFileText} title="Terms of Service" to="/terms" />
        <Row icon={FiFileText} title="Community Guidelines" to="/guidelines" />
        <Row icon={FiFileText} title="Report a Bug" to="/contact" />
      </Group>
      <Group title="">
        <Row icon={FiLogOut} title="Log out" onClick={logout} />
        <Row icon={FiTrash2} title="Delete Account" subtitle="Permanently delete your account and data" onClick={() => !busy && remove()} danger />
      </Group>
    </>
  );
}

/** Edit profile: photo, name, username (checked live), bio, anonymous name, school and work. */
function EditProfile({ account, onChanged }) {
  const { myId, notify, reload } = useAppSession();
  const navigate = useNavigate();
  const [f, setF] = useState({
    display_name: account.display_name || "", username: account.username || "", bio: account.bio || "",
    anonymous_name: account.anonymous_name || "", course: account.course || "", year: account.year || "",
    company: account.company || "", job_title: account.job_title || "",
  });
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState(null);
  const [name, setName] = useState({ value: account.username, state: "ok" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    if (!photo) return undefined;
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  const wanted = f.username.trim().toLowerCase();
  useEffect(() => {
    if (wanted === account.username || !/^[a-z0-9_]{3,20}$/.test(wanted)) return undefined;
    const t = setTimeout(() => checkUsername(wanted).then((state) => setName({ value: wanted, state })), 400);
    return () => clearTimeout(t);
  }, [wanted, account.username]);
  const nameState = wanted === account.username ? "ok" : !/^[a-z0-9_]{3,20}$/.test(wanted) ? "invalid" : name.value === wanted ? name.state : "checking";

  async function save(e) {
    e.preventDefault();
    if (f.display_name.trim().length < 2) return notify("Your name needs at least 2 characters.", "error");
    if (nameState !== "ok") return notify(nameState === "taken" ? "That username is taken." : nameState === "reserved" ? "That username isn't available." : "Usernames are 3–20 lowercase letters, numbers or _.", "error");
    setBusy(true);
    try {
      const fields = {
        display_name: f.display_name.trim(), bio: f.bio.trim(), anonymous_name: f.anonymous_name.trim() || null,
        course: f.course.trim() || null, year: f.year ? String(f.year).trim() : null, company: f.company.trim() || null, job_title: f.job_title.trim() || null,
      };
      if (wanted !== account.username) fields.username = wanted;
      if (photo) fields.avatar_url = await uploadAvatar(myId, photo);
      await updateMyProfile(myId, fields);
      notify("Profile updated successfully!");
      await Promise.all([onChanged(), reload()]);
      navigate(`/profile/${fields.username || account.username}`);
    } catch (err) {
      notify(err.message, "error");
      setBusy(false);
    }
  }

  const hint = { ok: wanted !== account.username ? "Available" : "", taken: "That username is taken.", reserved: "That username isn't available.", invalid: "3–20 lowercase letters, numbers or _.", checking: "Checking…" }[nameState];
  return (
    <form onSubmit={save} className="space-y-4 px-4 py-5">
      <label className="flex cursor-pointer items-center gap-4">
        <Avatar size="lg" src={preview || account.avatar_url} name={f.display_name} />
        <span className="text-sm font-semibold text-accent">Change profile photo</span>
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
      </label>
      <label className="block"><span className="mb-1 block text-sm font-semibold text-star">Name</span>
        <input className="field" maxLength={50} placeholder="Enter your name" value={f.display_name} onChange={set("display_name")} /></label>
      <label className="block"><span className="mb-1 block text-sm font-semibold text-star">Username</span>
        <input className="field" maxLength={20} placeholder="Enter your username" value={f.username} onChange={set("username")} />
        {hint && <span className={`mt-1 block text-xs ${nameState === "ok" ? "text-emerald-400" : nameState === "checking" ? "text-dust" : "text-red-400"}`}>{hint}</span>}</label>
      <label className="block"><span className="mb-1 block text-sm font-semibold text-star">Bio</span>
        <textarea className="field min-h-[90px]" maxLength={300} placeholder="Write a short bio..." value={f.bio} onChange={set("bio")} />
        <span className="block text-right text-xs text-dust">{f.bio.length}/300</span></label>
      <label className="block"><span className="mb-1 block text-sm font-semibold text-star">Anonymous name</span>
        <input className="field" maxLength={40} placeholder="Shown on your anonymous posts" value={f.anonymous_name} onChange={set("anonymous_name")} /></label>
      <div className="grid grid-cols-2 gap-3">
        <input className="field" maxLength={80} placeholder="Course" value={f.course} onChange={set("course")} aria-label="Course" />
        <input className="field" maxLength={10} placeholder="Year" value={f.year} onChange={set("year")} aria-label="Year" />
        <input className="field" maxLength={80} placeholder="Company" value={f.company} onChange={set("company")} aria-label="Company" />
        <input className="field" maxLength={80} placeholder="Job title" value={f.job_title} onChange={set("job_title")} aria-label="Job title" />
      </div>
      <button type="submit" disabled={busy} className="btn-flare w-full !py-3 disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
    </form>
  );
}

/** Change email by code (the app's ChangeEmailScreen). */
function ChangeEmail({ account, onChanged }) {
  const { notify } = useAppSession();
  const [email, setEmail] = useState("");
  const [step, setStep] = useState("email"); // email | code | current
  const [code, setCode] = useState("");
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(e) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return notify("Enter a valid email address.", "error");
    if (email.trim().toLowerCase() === (account.email || "").toLowerCase()) return notify("That's already your email.", "error");
    setBusy(true);
    try {
      await requestEmailChange(email);
      setStep("code");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await confirmEmailChange(email, code, step === "current" ? current : null);
      if (r === "needs_current_code") {
        setStep("current");
        notify("Now enter the code we sent to your current email.");
      } else {
        notify("Email changed");
        await onChanged();
        setStep("done");
      }
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (step === "done") return <p className="px-6 py-12 text-center text-mist"><FiCheck className="mx-auto mb-2 text-3xl text-emerald-400" /> Your email is now {email.trim().toLowerCase()}.</p>;
  return (
    <div className="space-y-4 px-4 py-5">
      <p className="text-sm text-mist">Current email: <b className="text-star">{account.email}</b></p>
      {step === "email" ? (
        <form onSubmit={send} className="space-y-3">
          <input className="field" type="email" placeholder="New email address" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          <button type="submit" disabled={busy} className="btn-flare w-full !py-3 disabled:opacity-50">{busy ? "Sending…" : "Send a code"}</button>
        </form>
      ) : (
        <form onSubmit={confirm} className="space-y-3">
          <p className="text-sm text-mist">We sent a 6-digit code to <b className="text-star">{email}</b>.</p>
          <input className="field tracking-[0.4em]" inputMode="numeric" maxLength={6} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          {step === "current" && (
            <input className="field tracking-[0.4em]" inputMode="numeric" maxLength={6} placeholder="Code from your current email" value={current} onChange={(e) => setCurrent(e.target.value.replace(/\D/g, ""))} />
          )}
          <button type="submit" disabled={busy || code.length !== 6} className="btn-flare w-full !py-3 disabled:opacity-50">{busy ? "Checking…" : "Change email"}</button>
          <button type="button" onClick={() => setStep("email")} className="w-full text-sm text-dust">Use a different email</button>
        </form>
      )}
    </div>
  );
}

function Password() {
  const { notify } = useAppSession();
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    if (pw !== again) return notify("The passwords don't match.", "error");
    setBusy(true);
    try {
      await setPassword(pw);
      notify("Password saved");
      setPw("");
      setAgain("");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3 px-4 py-5">
      <p className="text-sm text-mist">Set or change a password to sign in without a code. You can always sign in with an email code too.</p>
      <input className="field" type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
      <input className="field" type="password" autoComplete="new-password" placeholder="Type it again" value={again} onChange={(e) => setAgain(e.target.value)} />
      <button type="submit" disabled={busy || pw.length < 8} className="btn-flare w-full !py-3 disabled:opacity-50">{busy ? "Saving…" : "Save password"}</button>
    </form>
  );
}

function Notifications({ account, onChanged }) {
  const { myId, notify } = useAppSession();
  const [prefs, setPrefs] = useState(() => ({ ...(account.notification_preferences || {}) }));
  async function flip(key, on) {
    const next = { ...prefs, [key]: on };
    setPrefs(next);
    try {
      await updateMyProfile(myId, { notification_preferences: next });
      onChanged();
    } catch (e) {
      setPrefs(prefs);
      notify(e.message, "error");
    }
  }
  return (
    <div className="space-y-5 px-4 py-5">
      <p className="text-sm text-mist">Pushes arrive in the Starstreak app; everything also shows in Notifications here.</p>
      {NOTIFICATION_GROUPS.map((g) => (
        <section key={g.title}>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-dust">{g.title}</h2>
          <div className="space-y-2">
            {Object.entries(g.items).map(([key, label]) => (
              <Toggle key={key} label={label} checked={prefOn(prefs, key)} onChange={(v) => flip(key, v)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Blocked({ account, onChanged }) {
  const { notify, toggleMutedUser, reload } = useAppSession();
  const [people, setPeople] = useState(null);
  const blocked = account.blocked_users || [];
  const muted = account.muted_users || [];
  useEffect(() => { fetchUsersByIds([...blocked, ...muted]).then(setPeople).catch(() => setPeople({})); }, [account]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!people) return <Spinner />;
  const row = (id, action, label) => (
    <div key={id} className="flex items-center gap-3 px-4 py-2.5">
      <Avatar size="sm" src={people[id]?.avatar_url} name={people[id]?.display_name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-star">{people[id]?.display_name || "Starstreak user"}</span>
        {people[id]?.username && <span className="block truncate text-xs text-dust">@{people[id].username}</span>}
      </span>
      <button onClick={action} className="rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-mist hover:text-star">{label}</button>
    </div>
  );
  return (
    <div className="py-3">
      <h2 className="px-4 pb-1 text-sm font-bold uppercase tracking-wide text-dust">Blocked ({blocked.length})</h2>
      {!blocked.length && <p className="px-4 py-2 text-sm text-dust">You haven't blocked anyone.</p>}
      {blocked.map((id) => row(id, () => unblockUser(id).then(() => { notify("Unblocked"); onChanged(); reload(); }).catch((e) => notify(e.message, "error")), "Unblock"))}
      <h2 className="px-4 pb-1 pt-5 text-sm font-bold uppercase tracking-wide text-dust">Muted ({muted.length})</h2>
      {!muted.length && <p className="px-4 py-2 text-sm text-dust">You haven't muted anyone.</p>}
      {muted.map((id) => row(id, () => toggleMutedUser(id).then(() => { notify("Unmuted"); onChanged(); }).catch((e) => notify(e.message, "error")), "Unmute"))}
    </div>
  );
}

/** My location (the app's MyLocationScreen): where you seem to be, and setting home by GPS. */
function Location() {
  const { notify } = useAppSession();
  const [loc, setLoc] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const load = () => loadMyLocation().then(setLoc).catch(() => setLoc(null));
  useEffect(() => { load(); }, []);
  async function setHome() {
    if (!window.confirm("Set as your location?\n\nWe'll check your location once to set your home area. We don't track you.")) return;
    setBusy(true);
    try {
      const fix = await takeGpsFix();
      await recordGpsFix(fix, true);
      notify("Location updated");
      await load();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  if (loc === undefined) return <Spinner />;
  const where = (city, region, country) => [city, region, country ? countryName(country) : null].filter(Boolean).join(", ") || "Not known yet";
  return (
    <div className="space-y-4 px-4 py-5">
      <div className="rounded-2xl border border-line bg-night-800 p-4">
        <p className="font-semibold text-star">Home</p>
        <p className="text-sm text-mist">{where(loc?.home_city, loc?.home_region, loc?.home_country)}</p>
        <p className="mt-1 text-xs text-dust">Decides which Regional spaces you can join.{loc?.home_verified_at ? " Confirmed with GPS." : ""}</p>
      </div>
      <div className="rounded-2xl border border-line bg-night-800 p-4">
        <p className="font-semibold text-star">Where you seem to be now</p>
        <p className="text-sm text-mist">{where(loc?.current_city, loc?.current_region, loc?.current_country)}</p>
        <p className="mt-1 text-xs text-dust">From your internet connection, roughly.</p>
      </div>
      <button onClick={setHome} disabled={busy} className="btn-flare !py-2.5 text-sm"><FiNavigation /> {busy ? "Checking…" : "Set my home with GPS"}</button>
    </div>
  );
}

const SECTIONS = {
  edit: { title: "Edit Profile", C: EditProfile },
  email: { title: "Email address", C: ChangeEmail },
  password: { title: "Password", C: Password },
  notifications: { title: "Notification Preferences", C: Notifications },
  blocked: { title: "Blocked and muted", C: Blocked },
  location: { title: "My location", C: Location },
  creators: { title: "Stickers & avatars", C: () => <div className="px-4 py-5"><Creators ownerKind="user" /></div> },
};

/** Settings (/account and /account/<section>). */
export default function AccountPage() {
  const { section } = useParams();
  const [account, setAccount] = useState(null);
  const load = () => fetchMyAccount().then(setAccount).catch(() => setAccount(false));
  useEffect(() => { load(); }, []);
  const s = SECTIONS[section];
  const title = s?.title || "Settings";
  return (
    <AppShell title={title}>
      <BackHeader title={title} />
      {account === null && <Spinner />}
      {account === false && <p className="px-8 py-16 text-center text-mist">Couldn't load your account. Try again.</p>}
      {account && (s ? <s.C account={account} onChanged={load} /> : <Home account={account} onChanged={load} />)}
      {account && !s && <p className="px-4 py-6 text-center text-xs text-dust"><FiEyeOff className="mr-1 inline" /> Messages stay in the Starstreak app for now.</p>}
    </AppShell>
  );
}
