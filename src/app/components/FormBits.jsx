import { useEffect, useState } from "react";
import { FiImage } from "react-icons/fi";

/** Pick one picture, with a preview. */
export function IconPicker({ file, onChange, current = null, label = "Add an image" }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!file) return undefined;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const shown = file ? url : current;
  return (
    <label className="flex cursor-pointer items-center gap-4">
      <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-dashed border-night-600 bg-night-850 text-dust">
        {shown ? <img src={shown} alt="" className="h-full w-full object-cover" /> : <FiImage size={24} />}
      </span>
      <span className="text-sm">
        <span className="font-semibold text-accent">{shown ? "Change image" : label}</span>
        <span className="block text-dust">Optional · JPEG, PNG, WebP or GIF, up to 10 MB</span>
      </span>
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => onChange(e.target.files?.[0] || null)} />
    </label>
  );
}

/** A switch row: title, hint and a checkbox. */
export function Toggle({ checked, onChange, label, hint, disabled = false }) {
  return (
    <label className={`flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-line bg-night-800 p-4 ${disabled ? "opacity-50" : ""}`}>
      <span>
        <span className="block font-semibold text-star">{label}</span>
        {hint && <span className="mt-0.5 block text-sm text-dust">{hint}</span>}
      </span>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#FF6D1F]" />
    </label>
  );
}

/** Pick one of a few options, each with a short explanation. */
export function Choice({ options, value, onChange, name }) {
  return (
    <div className="space-y-2" role="radiogroup" aria-label={name}>
      {options.map((o) => (
        <label key={o.id} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 ${value === o.id ? "border-flare bg-flare/10" : "border-line bg-night-800 hover:bg-night-700"}`}>
          <input type="radio" name={name} checked={value === o.id} onChange={() => onChange(o.id)} className="mt-1 accent-[#FF6D1F]" />
          <span>
            <span className="block font-semibold text-star">{o.label}</span>
            {o.body && <span className="block text-sm text-dust">{o.body}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** Up to 5 short tags (lowercase, spaces become _), as the app. */
export function TagInput({ tags, onChange, max = 5, suggestions = [] }) {
  const [text, setText] = useState("");
  const add = (t) => {
    const tag = t.trim().toLowerCase().replace(/\s+/g, "_").replace(/^#/, "");
    if (!tag || tags.includes(tag) || tags.length >= max) return;
    onChange([...tags, tag.slice(0, 30)]);
    setText("");
  };
  const unused = suggestions.filter((s) => !tags.includes(s));
  return (
    <div>
      {tags.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {tags.map((t) => (
            <button key={t} type="button" onClick={() => onChange(tags.filter((x) => x !== t))}
                    className="rounded-full bg-flare/15 px-3 py-1 text-xs font-semibold text-flare hover:bg-flare/25" title="Remove">
              #{t} ×
            </button>
          ))}
        </div>
      )}
      {tags.length < max && (
        <input className="field" placeholder="Add a tag and press Enter" value={text} maxLength={30}
               onChange={(e) => setText(e.target.value)}
               onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(text); } }} />
      )}
      {tags.length < max && unused.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {unused.slice(0, 8).map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-mist hover:text-star">+{s}</button>
          ))}
        </div>
      )}
    </div>
  );
}
