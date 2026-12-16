/**
 * Store links. Leave null while the app isn't published: the Download page
 * badges show "Coming soon" and deep links don't bounce people to a missing
 * listing. Paste the real store URLs here at launch.
 */
export const STORE_LINKS = {
  android: "https://play.google.com/store/apps/details?id=org.starstreak.app",
  ios: null, // e.g. "https://apps.apple.com/app/…"
};

/**
 * The Starstreak web app — part of this site (same sign-in). Set to null to
 * hide every "Open the web app" button.
 */
export const WEB_APP_URL = "/home"; // forwarded to app.<domain> by HostGate
