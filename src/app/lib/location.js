import { supabase } from "../../lib/supabase";

/**
 * Location for Local and Regional spaces, as the app (core/services/
 * location_service.dart and shared/widgets/location_gate.dart).
 *
 * - Your rough area comes from your connection (the location-refresh
 *   function), at most every 6 hours, and is stored in user_locations.
 * - GPS is only asked for when joining, creating or posting in a Local or
 *   Regional space. The browser gives coordinates only; the country and
 *   county come from the server's own region list (the regions table), so no
 *   outside map service is needed.
 */

const LOC_COLUMNS =
  "current_country, current_region, current_region_code, current_city, current_lat, current_lng, current_updated_at, " +
  "home_country, home_region, home_region_code, home_city, home_source, home_updated_at, home_verified_at";
const REFRESH_KEY = "ss_location_refreshed_at";
const SIX_HOURS = 6 * 3600 * 1000;

export async function loadMyLocation() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("user_locations").select(LOC_COLUMNS).eq("user_id", user.id).maybeSingle();
  return data || null;
}

/** Your area from your connection (cached for 6 hours, like the app). */
export async function refreshFromIp(force = false) {
  const last = Number(localStorage.getItem(REFRESH_KEY) || 0);
  if (!force && Date.now() - last < SIX_HOURS) return loadMyLocation();
  try {
    const { data } = await supabase.functions.invoke("location-refresh", { body: {} });
    localStorage.setItem(REFRESH_KEY, String(Date.now()));
    return data?.location || loadMyLocation();
  } catch {
    return loadMyLocation();
  }
}

let regionsCache = null;
/** Every region the server knows (country, county code, name, centre). */
export async function allRegions() {
  regionsCache ??= supabase
    .from("regions")
    .select("country_code, region_code, name, kind, lat, lng")
    .order("name")
    .limit(5000)
    .then(({ data }) => data || [])
    .catch(() => []);
  return regionsCache;
}

export async function regionsFor(countryCode) {
  if (!countryCode) return [];
  return (await allRegions()).filter((r) => r.country_code === countryCode.toUpperCase() && r.region_code);
}

const COUNTRY_NAMES = { KE: "Kenya", UG: "Uganda", TZ: "Tanzania", RW: "Rwanda", NG: "Nigeria", GH: "Ghana", ZA: "South Africa", US: "United States", GB: "United Kingdom", IE: "Ireland" };
export const countryName = (code) => COUNTRY_NAMES[(code || "").toUpperCase()] || (code || "").toUpperCase();

function distanceKm(aLat, aLng, bLat, bLng) {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** The nearest known region to a point (gives the country when the browser can't). */
async function nearestRegion(lat, lng) {
  let best = null;
  for (const r of await allRegions()) {
    if (r.lat == null || r.lng == null) continue;
    const d = distanceKm(lat, lng, r.lat, r.lng);
    if (!best || d < best.d) best = { ...r, d };
  }
  return best;
}

/** One GPS reading from the browser. Resolves to {latitude, longitude, countryCode} or throws a friendly Error. */
export function takeGpsFix() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser can't share your location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        const [mine, near] = await Promise.all([loadMyLocation().catch(() => null), nearestRegion(latitude, longitude)]);
        // The country of the closest known region; else where your connection is.
        const countryCode = near && near.d < 400 ? near.country_code : mine?.current_country || null;
        resolve({ latitude, longitude, countryCode, regionName: null, city: null });
      },
      (err) => {
        reject(new Error(err.code === 1
          ? "Location permission is needed for this. You can still browse."
          : "Couldn't get your location. Try again with Wi-Fi on."));
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
    );
  });
}

export async function recordGpsFix(fix, setHome = false) {
  const { error } = await supabase.rpc("record_gps_fix", {
    p_lat: fix.latitude, p_lng: fix.longitude, p_country_code: fix.countryCode,
    p_region_name: fix.regionName, p_city: fix.city, p_set_home: setHome,
  });
  if (error) throw new Error("Couldn't confirm your location. Please try again.");
}

export async function resolveRegionCode(fix) {
  const { data } = await supabase.rpc("resolve_region_code", {
    p_country: fix.countryCode, p_region_name: fix.regionName, p_lat: fix.latitude, p_lng: fix.longitude,
  });
  return typeof data === "string" ? data : null;
}

/** "ok" | "needs_gps" | "outside". kind: "community" | "flash". */
export async function joinStatus(kind, id) {
  const { data, error } = await supabase.rpc("my_location_join_status", { p_kind: kind, p_id: id });
  if (error) return "ok"; // let the server decide on join
  return data === "needs_gps" || data === "outside" ? data : "ok";
}

export const isLocationBased = (type) => type === "local" || type === "regional";

/**
 * Before joining a Local / Regional space: true when the join may go ahead
 * (the server checks again regardless). `confirm(title, body, label)` asks
 * the person (resolves true/false); `say(text)` tells them why not.
 */
export async function ensureCanJoin({ kind, id, type, confirm, say }) {
  if (!isLocationBased(type)) return true;
  let status = await joinStatus(kind, id);
  if (status === "ok") return true;
  const local = type === "local";
  const go = await confirm(
    "Confirm your location",
    local
      ? "This is a Local space, so members need to be nearby. We'll check your location once to confirm. We don't track you."
      : "This is a Regional space for people who live in the area. We'll check your location once to confirm. We don't track you.",
    "Check my location",
  );
  if (!go) return false;
  try {
    const fix = await takeGpsFix();
    await recordGpsFix(fix);
    status = await joinStatus(kind, id);
  } catch (e) {
    say(e.message);
    return false;
  }
  if (status === "ok") return true;
  say(local ? "You're not close enough to join. You can still view it." : "You're not in this area, so you can't join. You can still view it.");
  return false;
}

/**
 * Save a space's location. value: Regional {regionScope: "county"|"country",
 * countryCode, regionCode, areaLabel}; Local {latitude, longitude, radiusKm, placeName}.
 */
export async function setSpaceLocation(kind, id, type, value) {
  const local = type === "local";
  const { error } = await supabase.rpc("set_space_location", {
    p_kind: kind,
    p_id: id,
    p_region_scope: local ? null : value.regionScope,
    p_country_code: value.countryCode || null,
    p_region_code: local ? null : value.regionCode || null,
    p_lat: local ? value.latitude : null,
    p_lng: local ? value.longitude : null,
    p_radius_km: local ? value.radiusKm : null,
    p_place_name: local ? value.placeName || null : value.areaLabel || null,
  });
  if (error) {
    const s = String(error.message || "");
    if (s.includes("location_mismatch")) throw new Error('You can only set up a Regional space for an area you are in. Use "Check with GPS" to confirm where you are.');
    if (s.includes("Radius")) throw new Error("Pick a radius between 1 and 25 km.");
    if (s.includes("Only admins")) throw new Error("Only admins can change the location.");
    throw new Error("Couldn't save the location. Please try again.");
  }
}

export function locationComplete(type, v) {
  if (type === "local") return v?.latitude != null && v?.longitude != null;
  if (type === "regional") return !!v?.countryCode && (v.regionScope === "country" || (v.regionScope === "county" && !!v.regionCode));
  return true;
}
