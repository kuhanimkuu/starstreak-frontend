import { useEffect, useState } from "react";
import { FiFlag, FiMapPin, FiNavigation } from "react-icons/fi";
import {
  countryName, loadMyLocation, recordGpsFix, refreshFromIp, regionsFor, resolveRegionCode, takeGpsFix,
} from "../lib/location";

const RADII = [1, 5, 10, 25];

function areaLabel(scope, countryCode, regionCode, regions) {
  const region = regions.find((r) => r.region_code === regionCode);
  return scope === "county" && region ? `${region.name} County` : countryName(countryCode);
}

/**
 * Where a Local or Regional community / Flash is (the app's LocationScopePicker).
 * Regional: your county or your whole country, pre-filled from your area and
 * corrected with GPS. Local: a centre from your current location, a name for
 * the place, and a radius (1, 5, 10 or 25 km).
 */
export default function LocationPicker({ type, value, onChange }) {
  const [loading, setLoading] = useState(true);
  const [regions, setRegions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const local = type === "local";
  const v = value || { radiusKm: 5 };

  useEffect(() => {
    let live = true;
    (async () => {
      const loc = (await loadMyLocation().catch(() => null)) || (await refreshFromIp(true).catch(() => null));
      if (!live) return;
      if (!local) {
        const country = v.countryCode || loc?.home_country || loc?.current_country;
        const list = country ? await regionsFor(country) : [];
        if (!live) return;
        setRegions(list);
        if (!v.countryCode && country) {
          const code = loc?.home_region_code || loc?.current_region_code || null;
          const scope = list.length && code ? "county" : "country";
          onChange({ regionScope: scope, countryCode: country, regionCode: code, areaLabel: areaLabel(scope, country, code, list), radiusKm: v.radiusKm });
        }
      }
      setLoading(false);
    })();
    return () => { live = false; };
    // Pre-fill once per type.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  async function useGps() {
    setBusy(true);
    setNote("Checking your location…");
    try {
      const fix = await takeGpsFix();
      if (local) {
        onChange({ ...v, latitude: fix.latitude, longitude: fix.longitude, countryCode: fix.countryCode, placeName: v.placeName || "" });
        setNote("");
      } else {
        if (!fix.countryCode) throw new Error("Couldn't tell which country you're in.");
        await recordGpsFix(fix);
        const code = await resolveRegionCode(fix);
        const list = await regionsFor(fix.countryCode);
        setRegions(list);
        const scope = list.length && code ? v.regionScope || "county" : "country";
        onChange({ regionScope: scope, countryCode: fix.countryCode, regionCode: code, areaLabel: areaLabel(scope, fix.countryCode, code, list), radiusKm: v.radiusKm });
        setNote("");
      }
    } catch (e) {
      setNote(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-sm text-dust">Finding your area…</p>;

  if (local) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={useGps} disabled={busy} className="btn-ghost !py-2 text-sm">
          <FiNavigation /> {v.latitude != null ? "Update to my current location" : "Use my current location"}
        </button>
        {v.latitude != null && (
          <p className="flex items-center gap-1.5 text-sm text-mist"><FiMapPin className="text-flare" /> Centre set ({v.latitude.toFixed(3)}, {v.longitude.toFixed(3)})</p>
        )}
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-star">Place name</span>
          <input className="field" maxLength={100} placeholder="e.g. Strathmore University" value={v.placeName || ""}
                 onChange={(e) => onChange({ ...v, placeName: e.target.value })} />
        </label>
        <div>
          <span className="mb-1 block text-sm font-semibold text-star">Radius</span>
          <div className="flex flex-wrap gap-2">
            {RADII.map((km) => (
              <button key={km} type="button" onClick={() => onChange({ ...v, radiusKm: km })} aria-pressed={v.radiusKm === km}
                      className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${v.radiusKm === km ? "border-flare bg-flare/15 text-flare" : "border-line text-mist hover:bg-night-700"}`}>
                {km} km
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-dust">Members must be within {v.radiusKm || 5} km.</p>
        </div>
        {note && <p className="text-sm text-mist">{note}</p>}
      </div>
    );
  }

  const region = regions.find((r) => r.region_code === v.regionCode);
  const hasCounties = regions.length > 0 && !!v.regionCode;
  const pick = (scope) => onChange({ ...v, regionScope: scope, areaLabel: areaLabel(scope, v.countryCode, v.regionCode, regions) });
  return (
    <div className="space-y-3">
      {!v.countryCode ? (
        <p className="text-sm text-mist">We couldn't work out your area. Confirm it with GPS.</p>
      ) : (
        <>
          <div className="flex overflow-hidden rounded-xl border border-line">
            <button type="button" disabled={!hasCounties} onClick={() => pick("county")} aria-pressed={v.regionScope === "county"}
                    className={`flex flex-1 items-center justify-center gap-2 px-3 py-2 text-sm font-semibold disabled:opacity-40 ${v.regionScope === "county" ? "bg-flare/15 text-flare" : "text-mist hover:bg-night-700"}`}>
              <FiMapPin /> {region ? `${region.name} County` : "County"}
            </button>
            <button type="button" onClick={() => pick("country")} aria-pressed={v.regionScope !== "county"}
                    className={`flex flex-1 items-center justify-center gap-2 border-l border-line px-3 py-2 text-sm font-semibold ${v.regionScope !== "county" ? "bg-flare/15 text-flare" : "text-mist hover:bg-night-700"}`}>
              <FiFlag /> {countryName(v.countryCode)}
            </button>
          </div>
          <p className="text-sm text-mist">
            {v.regionScope === "county" ? `Only people who live in ${v.areaLabel} can join.` : `Only people in ${v.areaLabel} can join.`}
          </p>
        </>
      )}
      <button type="button" onClick={useGps} disabled={busy} className="text-sm font-semibold text-accent hover:underline disabled:opacity-50">
        Not right? Check with GPS
      </button>
      {note && <p className="text-sm text-mist">{note}</p>}
    </div>
  );
}
