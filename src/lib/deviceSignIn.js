import { supabase } from "./supabase";

// Same as the phone app's _reportDeviceSignIn: tell the security-sign-in edge
// function about this browser, so it shows in the account's devices and a new
// one triggers the "new device signed in" alert. Best effort, never blocks.

const DEVICE_KEY = "ss_device_id";
const REPORTED_KEY = "ss_device_reported";

function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

function browserName() {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "Browser";
}

/** Once per session: reports this browser after a sign-in. */
export async function reportDeviceSignIn(session) {
  try {
    if (!session?.access_token) return;
    // One report per sign-in, not one per page load.
    const key = `${REPORTED_KEY}:${session.user.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    await supabase.functions.invoke("security-sign-in", {
      body: { deviceId: deviceId(), deviceInfo: { platform: "web", browser: browserName() } },
    });
  } catch {
    // Best effort: a failed report never stops anyone signing in.
  }
}
