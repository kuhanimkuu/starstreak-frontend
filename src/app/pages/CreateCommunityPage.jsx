import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiUsers } from "react-icons/fi";
import AppShell from "../AppShell";
import { BackHeader } from "./PostPage";
import LocationPicker from "../components/LocationPicker";
import { Choice, IconPicker, TagInput, Toggle } from "../components/FormBits";
import { COMMUNITY_CATEGORIES } from "../lib/api";
import { COMMUNITY_TYPES, createCommunity } from "../lib/communities";
import { isLocationBased, locationComplete } from "../lib/location";
import { useAppSession } from "../AppSession";

const TAG_SUGGESTIONS = ["football", "basketball", "cricket", "sports", "music", "concert", "gaming", "tech", "ai", "movies", "anime", "finance", "crypto", "politics", "university", "campus", "nairobi", "kenya", "startup"];

/** Create a community, as the app's CreateCommunityScreen (every kind). */
export default function CreateCommunityPage() {
  const { notify } = useAppSession();
  const navigate = useNavigate();
  const [f, setF] = useState({
    name: "", description: "", category: "", type: "public", tags: [], requiresApproval: false,
    allowAnonymous: true, limited: false, maxMembers: "", icon: null, location: null,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (f.name.trim().length < 3) return setError("Name must be at least 3 characters");
    if (f.description.trim().length < 10) return setError("Description must be at least 10 characters");
    if (!f.category) return setError("Please select a category");
    if (isLocationBased(f.type) && !locationComplete(f.type, f.location)) {
      return setError(f.type === "local" ? "Set where this Local community is." : "Set which area this Regional community covers.");
    }
    if (f.limited && !(Number(f.maxMembers) >= 2)) return setError("Enter the maximum number of members (at least 2).");
    setBusy(true);
    try {
      const { id, warning } = await createCommunity(f);
      notify(warning ? `Community created, but ${warning}` : "Community created!", warning ? "error" : "info");
      navigate(`/communities/${id}`, { replace: true });
    } catch (err) {
      setError(err.message || "Failed to create community");
      setBusy(false);
    }
  }

  return (
    <AppShell title="Create Community">
      <BackHeader title="Create Community" />
      <form onSubmit={submit} className="space-y-5 px-4 py-5">
        <IconPicker file={f.icon} onChange={set("icon")} />
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-star">Community Name</span>
          <input className="field" required maxLength={100} placeholder="Enter community name" value={f.name} onChange={(e) => set("name")(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-star">Description</span>
          <textarea className="field min-h-[96px]" maxLength={2000} placeholder="Describe your community" value={f.description} onChange={(e) => set("description")(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-star">Category</span>
          <select className="field" value={f.category} onChange={(e) => set("category")(e.target.value)}>
            <option value="">Select a category</option>
            {COMMUNITY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div>
          <span className="mb-1 block text-sm font-semibold text-star">Tags</span>
          <TagInput tags={f.tags} onChange={set("tags")} suggestions={TAG_SUGGESTIONS} />
        </div>
        <div>
          <span className="mb-2 block text-sm font-semibold text-star">Community Type</span>
          <Choice name="Community type" options={COMMUNITY_TYPES} value={f.type} onChange={(t) => setF((x) => ({ ...x, type: t, location: null }))} />
        </div>
        {isLocationBased(f.type) && (
          <div className="rounded-2xl border border-line bg-night-800 p-4">
            <p className="mb-3 font-semibold text-star">{f.type === "local" ? "Where is it?" : "Which area?"}</p>
            <LocationPicker key={f.type} type={f.type} value={f.location} onChange={set("location")} />
          </div>
        )}
        {f.type !== "private" && (
          <Toggle label="Require Approval" hint="New members must be approved by admins" checked={f.requiresApproval} onChange={set("requiresApproval")} />
        )}
        <Toggle label="Allow Anonymous Posts" hint="Members can post anonymously" checked={f.allowAnonymous} onChange={set("allowAnonymous")} />
        {f.type !== "private" && (
          <Toggle label="Limited Membership" hint="Cap the maximum number of members" checked={f.limited} onChange={set("limited")} />
        )}
        {f.limited && f.type !== "private" && (
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-star">Max Members</span>
            <input className="field" type="number" min={2} max={100000} value={f.maxMembers} onChange={(e) => set("maxMembers")(e.target.value)} />
          </label>
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button type="submit" disabled={busy} className="btn-flare w-full !py-3 disabled:opacity-50">
          <FiUsers /> {busy ? "Creating…" : "Create Community"}
        </button>
      </form>
    </AppShell>
  );
}
