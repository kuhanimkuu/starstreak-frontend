import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { AppSessionProvider } from "./AppSession";
import ErrorBoundary from "./ErrorBoundary";

function Spinner() {
  return (
    <div className="grid min-h-screen place-items-center bg-night-900">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-night-600 border-t-flare" />
    </div>
  );
}

// What guests (signed out) can browse, as in the app: the feed, communities
// and Flashes (and the posts in them). Anything about people needs an account.
const GUEST_PATHS = [
  /^\/home\/?$/,
  /^\/post\/[^/]+\/?$/,
  /^\/videos\/?$/,
  /^\/hashtag\/[^/]+\/?$/,
  /^\/communities(\/[^/]+(\/post\/[^/]+)?)?\/?$/,
  /^\/flashes(\/[^/]+(\/post\/[^/]+)?)?\/?$/,
];
const guestCanSee = (path) => !/\/new\/?$/.test(path) && GUEST_PATHS.some((re) => re.test(path));

/**
 * Layout route for the web app, with one shared session for all its pages.
 * Guests can browse the feed, communities and Flashes; other pages send them
 * to /login and back afterwards.
 * Accounts that haven't finished set-up (new email-code or Google sign-ins)
 * go to /welcome first, like the phone app's needsProfile state.
 */
export default function AppRoute() {
  const { user, authLoading, profileLoading, needsProfile } = useAuth();
  const location = useLocation();
  const here = encodeURIComponent(location.pathname + location.search);
  if (authLoading) return <Spinner />;
  if (!user && !guestCanSee(location.pathname)) return <Navigate to={`/login?next=${here}`} replace />;
  if (profileLoading) return <Spinner />;
  if (needsProfile) return <Navigate to={`/welcome?next=${here}`} replace />;
  return (
    <AppSessionProvider>
      <ErrorBoundary resetKey={location.pathname}>
        <Outlet />
      </ErrorBoundary>
    </AppSessionProvider>
  );
}
