/**
 * Two addresses, one build: the web app lives on app.<domain>
 * (app.starstreak.org) and the product site on <domain> (starstreak.org).
 * The split only applies on the real domain and on localhost (app.localhost
 * for testing); on other hosts (*.pages.dev previews) everything stays on
 * one address, as before.
 *
 * The domain comes from VITE_MAIN_HOST (default starstreak.org), so moving
 * domains or backends needs no code change.
 */
const MAIN = (import.meta.env.VITE_MAIN_HOST || "starstreak.org").toLowerCase();
const ROOTS = [MAIN, "localhost"];

function parts() {
  const { protocol, hostname, port } = window.location;
  const host = hostname.toLowerCase();
  const isApp = ROOTS.some((r) => host === `app.${r}`);
  const root = ROOTS.find((r) => host === r || host === `www.${r}` || host === `app.${r}`) || null;
  return { protocol, port: port ? `:${port}` : "", root, isApp };
}

/** True when this site runs as two addresses (real domain or localhost). */
export const isSplit = () => !!parts().root;
/** True on app.<domain>. */
export const onAppHost = () => parts().isApp;

export function appOrigin() {
  const { protocol, port, root } = parts();
  return root ? `${protocol}//app.${root}${port}` : window.location.origin;
}
export function mainOrigin() {
  const { protocol, port, root } = parts();
  return root ? `${protocol}//${root}${port}` : window.location.origin;
}

/** Full link to a web-app page, e.g. appUrl("/post/123"). */
export const appUrl = (path = "/home") => `${appOrigin()}${path}`;
/** Full link to a product-site page, e.g. mainUrl("/terms"). */
export const mainUrl = (path = "/") => `${mainOrigin()}${path}`;

// Pages of the web app (served on app.<domain>).
const APP_PREFIXES = [
  "/home", "/post/", "/profile/", "/explore", "/saved", "/notifications", "/messages", "/communities", "/flashes",
  "/hashtag/", "/videos", "/account", "/join-community/", "/join-group/", "/login", "/signup", "/welcome", "/forgot-password",
  "/reset-password", "/app",
];
// The old account pages on the product site: now the web app's own.
const OLD_PORTAL = { "/dashboard": "/home", "/profile": "/account", "/settings": "/account", "/my-posts": "/account", "/my-communities": "/communities" };

export function isAppPath(path) {
  if (OLD_PORTAL[path]) return true;
  return APP_PREFIXES.some((p) => path === p || path === p.replace(/\/$/, "") || path.startsWith(p.endsWith("/") ? p : `${p}/`));
}

/**
 * Where this page really lives, or null when it's already on the right
 * address. `path` is location.pathname.
 */
export function redirectFor(path, search = "", hash = "") {
  const { root, isApp } = parts();
  if (!root) return null;
  if (isApp) {
    if (path === "/" || path === "") return null; // the app's own home (handled by the router)
    if (OLD_PORTAL[path]) return null; // forwarded inside the app
    return isAppPath(path) ? null : `${mainOrigin()}${path}${search}${hash}`;
  }
  if (OLD_PORTAL[path]) return `${appOrigin()}${OLD_PORTAL[path]}${search}${hash}`;
  return isAppPath(path) ? `${appOrigin()}${path}${search}${hash}` : null;
}

export const oldPortalTarget = (path) => OLD_PORTAL[path] || null;
