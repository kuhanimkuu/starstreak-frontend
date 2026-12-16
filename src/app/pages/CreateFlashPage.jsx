import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiZap, FiClock, FiChevronDown, FiChevronUp } from "react-icons/fi";
import AppShell from "../AppShell";
import { BackHeader } from "./PostPage";
import LocationPicker from "../components/LocationPicker";
import { Choice, TagInput, Toggle } from "../components/FormBits";
import { FLASH_DURATIONS, FLASH_REACH, FLASH_TYPES, createFlash } from "../lib/flashes";
import { isLocationBased, locationComplete } from "../lib/location";
import { useAppSession } from "../AppSession";

const TAG_SUGGESTIONS = ["football", "basketball", "cricket", "tennis", "sports", "music", "concert", "festival", "gaming", "esports", "politics", "news", "tech", "startup", "ai", "movies", "tv", "anime"];

const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** Start a Flash, now or later (the app's CreateFlashCommunityScreen). */
export default function CreateFlashPage() {
  const { notify } = useAppSession();
  const navigate = useNavigate();
  const [f, setF] = useState({
    name: "", description: "", trigger: "event", seconds: 3 * 3600, reach: "public", location: null,
    tags: [], limited: false, maxMembers: "", startsAt: "",
  });
  const [later, setLater] = useState(false);
  const [opened] = useState(() => Date.now());
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const type = FLASH_TYPES.find((t) => t.id === f.trigger);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (f.name.trim().length < 3) return setError("Give your Flash a name (at least 3 characters).");
    if (isLocationBased(f.reach) && !locationComplete(f.reach, f.location)) {
      setMore(true);
      return setError(f.reach === "local" ? "Set where this Local Flash is." : "Set which area this Regional Flash covers.");
    }
    if (later) {
      const t = new Date(f.startsAt).getTime();
      if (!f.startsAt || t < Date.now() + 5 * 60000) return setError("Pick a time at least 5 minutes from now");
    }
    setBusy(true);
    try {
      const { id, warning } = await createFlash({ ...f, startsAt: later ? f.startsAt : null });
      const label = FLASH_DURATIONS.find((d) => d.seconds === f.seconds)?.label || "the clock";
      notify(warning || (later ? `Scheduled for ${new Date(f.startsAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}. Share it so people tap "Notify me".` : `⚡ You're live: ${label} on the clock`), warning ? "error" : "info");
      navigate(`/flashes/${id}`, { replace: true });
    } catch (err) {
      setError(err.message || "Failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <AppShell title="Start a Flash">
      <BackHeader title="Start a Flash" />
      <form onSubmit={submit} className="space-y-5 px-4 py-5">
        <div>
          <span className="mb-2 block text-sm font-semibold text-star">What kind of moment?</span>
          <div className="grid grid-cols-2 gap-2">
            {FLASH_TYPES.map((t) => (
              <button key={t.id} type="button" onClick={() => set("trigger")(t.id)} aria-pressed={f.trigger === t.id}
                      className="rounded-2xl p-[2px] text-left"
                      style={{ backgroundImage: f.trigger === t.id ? `linear-gradient(135deg, ${t.from}, ${t.to})` : "none", border: f.trigger === t.id ? "none" : "1px solid rgba(255,255,255,0.08)" }}>
                <span className="block rounded-[14px] bg-night-850 p-3">
                  <span className="block font-bold" style={{ color: t.from }}>{t.label}</span>
                  <span className="block text-xs text-dust">{t.vibe}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-star">Name</span>
          <input className="field" required maxLength={100} placeholder="e.g. Arsenal vs Chelsea" value={f.name} onChange={(e) => set("name")(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-star">What's happening? (optional)</span>
          <textarea className="field min-h-[80px]" maxLength={2000} value={f.description} onChange={(e) => set("description")(e.target.value)} />
        </label>

        <div>
          <span className="mb-2 block text-sm font-semibold text-star">How long?</span>
          <div className="flex flex-wrap gap-2">
            {FLASH_DURATIONS.map((d) => (
              <button key={d.seconds} type="button" onClick={() => set("seconds")(d.seconds)} aria-pressed={f.seconds === d.seconds}
                      className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${f.seconds === d.seconds ? "border-flare bg-flare/15 text-flare" : "border-line text-mist hover:text-star"}`}>
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="mb-2 block text-sm font-semibold text-star">When?</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setLater(false)} aria-pressed={!later} className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${!later ? "border-flare bg-flare/15 text-flare" : "border-line text-mist"}`}><FiZap className="inline" /> Now</button>
            <button type="button" onClick={() => { setLater(true); if (!f.startsAt) set("startsAt")(localInput(new Date(Date.now() + 3600000))); }} aria-pressed={later}
                    className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${later ? "border-flare bg-flare/15 text-flare" : "border-line text-mist"}`}><FiClock className="inline" /> Later</button>
          </div>
          {later && (
            <input type="datetime-local" className="field mt-2" value={f.startsAt} min={localInput(new Date(opened + 6 * 60000))}
                   max={localInput(new Date(opened + 60 * 86400000))} onChange={(e) => set("startsAt")(e.target.value)} />
          )}
        </div>

        <button type="button" onClick={() => setMore((v) => !v)} className="flex items-center gap-1.5 text-sm font-semibold text-accent">
          {more ? <FiChevronUp /> : <FiChevronDown />} More options
        </button>
        {more && (
          <div className="space-y-4">
            <div>
              <span className="mb-2 block text-sm font-semibold text-star">Who is it for?</span>
              <Choice name="Reach" options={FLASH_REACH} value={f.reach} onChange={(r) => setF((x) => ({ ...x, reach: r, location: null }))} />
            </div>
            {isLocationBased(f.reach) && (
              <div className="rounded-2xl border border-line bg-night-800 p-4">
                <LocationPicker key={f.reach} type={f.reach} value={f.location} onChange={set("location")} />
              </div>
            )}
            <div>
              <span className="mb-1 block text-sm font-semibold text-star">Tags</span>
              <TagInput tags={f.tags} onChange={set("tags")} suggestions={TAG_SUGGESTIONS} />
            </div>
            <Toggle label="Limited" hint="Cap how many people can join" checked={f.limited} onChange={set("limited")} />
            {f.limited && <input className="field" type="number" min={2} max={100000} placeholder="Max people" value={f.maxMembers} onChange={(e) => set("maxMembers")(e.target.value)} />}
          </div>
        )}

        {error && <p className="text-sm text-red-400">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-full py-3 font-extrabold text-night-950 disabled:opacity-50"
                style={{ backgroundImage: `linear-gradient(135deg, ${type.from}, ${type.to})` }}>
          <FiZap className="mr-1 inline" /> {busy ? "Starting…" : later ? "Schedule Flash" : "Go live"}
        </button>
      </form>
    </AppShell>
  );
}
