import { useEffect, useState } from "react";
import { FiX } from "react-icons/fi";
import { ANNOUNCEMENT_KINDS } from "../lib/api";
import { ROLE_LABELS } from "../lib/roles";

// Same colours as the app (announcements.dart). Never orange: an orange ring
// is kept for official Starstreak items.
const STYLES = {
  announcement: { from: "#6366F1", to: "#A855F7", icon: "📣" },
  important: { from: "#DC2626", to: "#E11D48", icon: "⚠️" },
  celebration: { from: "#DB2777", to: "#C026D3", icon: "🎉" },
  event: { from: "#0284C7", to: "#0D9488", icon: "📅" },
};

const ROLE_COLORS = { owner: "#7C3AED", host: "#7C3AED", admin: "#2563EB", cohost: "#2563EB", moderator: "#059669" };

/** The small pill next to a staff member's name. */
export function RoleBadge({ role }) {
  if (!role || !ROLE_LABELS[role]) return null;
  const c = ROLE_COLORS[role] || "#6366F1";
  return (
    <span className="shrink-0 rounded-md px-1.5 py-[1px] text-[10px] font-bold uppercase tracking-wide"
          style={{ color: c, backgroundColor: `${c}22`, border: `1px solid ${c}55` }}>
      {ROLE_LABELS[role]}
    </span>
  );
}

/** Wraps a post in the announcement card: a coloured frame with a header strip. */
export function AnnouncementFrame({ announcement, role, children }) {
  if (!announcement) return children;
  const s = STYLES[announcement] || STYLES.announcement;
  const label = ANNOUNCEMENT_KINDS.find((k) => k.id === announcement)?.label || "Announcement";
  return (
    <div className="rounded-[26px] p-[2px] shadow-[0_6px_18px_rgba(99,102,241,0.25)]"
         style={{ backgroundImage: `linear-gradient(135deg, ${s.from}, ${s.to})` }}>
      <div className="flex items-center gap-2 px-4 py-2 text-sm font-extrabold text-white">
        <span aria-hidden>{s.icon}</span> {label}
        {role && <span className="ml-auto rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">{ROLE_LABELS[role] || "Team"}</span>}
      </div>
      <div className="overflow-hidden rounded-b-[24px]">{children}</div>
    </div>
  );
}

/** "Make it stand out": pick a type, or back to a normal post. Resolves to a kind, "" or null. */
export function AnnouncementPicker({ current, onPick, onClose }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const pick = async (k) => {
    setBusy(true);
    await onPick(k);
    setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 sm:items-center" onMouseDown={onClose}
         onClick={(e) => e.stopPropagation()} role="dialog" aria-modal aria-label="Announcement">
      <div onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-3xl border border-line bg-night-850 p-5 shadow-night sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <p className="text-lg font-extrabold text-star">Make it stand out</p>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
        </div>
        <p className="mt-1 text-sm text-mist">Shown as a special card with your role on it.</p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {ANNOUNCEMENT_KINDS.map((k) => {
            const s = STYLES[k.id];
            return (
              <button key={k.id} disabled={busy} onClick={() => pick(k.id)} aria-pressed={current === k.id}
                      className={`rounded-2xl p-[2px] ${current === k.id ? "ring-2 ring-white" : ""}`}
                      style={{ backgroundImage: `linear-gradient(135deg, ${s.from}, ${s.to})` }}>
                <span className="flex h-full flex-col items-center gap-1 rounded-[14px] bg-night-850/40 px-3 py-4 text-sm font-bold text-white">
                  <span className="text-2xl">{s.icon}</span> {k.label}
                </span>
              </button>
            );
          })}
        </div>
        {current && (
          <button disabled={busy} onClick={() => pick("")} className="mt-4 w-full text-center text-sm font-semibold text-mist hover:text-star">
            Make it a normal post
          </button>
        )}
      </div>
    </div>
  );
}
