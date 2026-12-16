import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FaApple, FaGooglePlay } from "react-icons/fa";
import { STORE_LINKS } from "../lib/storeLinks";
import { appUrl } from "../lib/hosts";
import Starfield from "./ui/Starfield";
import Mascot from "./ui/Mascot";

// App-internal identifiers — the app registers these, so they must not change with the rebrand.
const APP_SCHEME = "nexora:/";

const COPY = {
  post: { pose: "chat", title: "Someone shared a post with you", body: "Open it in Starstreak to read, react and join the conversation." },
  community: { pose: "wave", title: "You’re invited to a community", body: "Open Starstreak to see what’s happening and join in." },
  profile: { pose: "wave", title: "Check out this profile", body: "Open Starstreak to see their posts and connect." },
  invite: { pose: "celebrate", title: "You’ve been invited!", body: "Someone wants you in their group on Starstreak." },
  communityInvite: { pose: "celebrate", title: "You’re invited to join a community", body: "Open Starstreak to see it and join." },
  chat: { pose: "chat", title: "Continue the conversation", body: "Your chat is waiting in the Starstreak app." },
};
const FALLBACK = { pose: "main", title: "Open in Starstreak", body: "This link opens in the Starstreak app." };

function isMobileUA() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

// `preview` (optional): the shared post or community, drawn like the app.
// webPath: where this link lives in the web app (/flashes/<id>); shows
// "Join on the web" (quick sign-up, then straight there) for people without
// the app, e.g. a friend's link opened on a laptop or before installing.
export default function DeepLinkHandler({ type, preview = null, title = null, webPath = null }) {
  const location = useLocation();
  const schemeUrl = `${APP_SCHEME}${location.pathname}`;
  const [mobile] = useState(isMobileUA);
  const [trying, setTrying] = useState(mobile);
  const copy = COPY[type] || FALLBACK;

  useEffect(() => {
    // On a computer, a shared post / community / Flash / profile opens
    // straight in the web app (guests can browse it there).
    if (!isMobileUA()) {
      if (webPath) window.location.replace(appUrl(webPath));
      return;
    }
    window.location.href = schemeUrl;

    // If the app didn't take over, send people to the store — but only once a
    // real listing exists; until then they stay here and see "coming soon".
    const timeout = setTimeout(() => {
      setTrying(false);
      const store = /Android/i.test(navigator.userAgent) ? STORE_LINKS.android : STORE_LINKS.ios;
      if (store && document.visibilityState === "visible") window.location.href = store;
    }, 2000);
    return () => clearTimeout(timeout);
  }, [schemeUrl, webPath]);

  const anyStore = STORE_LINKS.android || STORE_LINKS.ios;

  return (
    <section className="relative overflow-hidden bg-night-gradient pt-32 pb-24 md:pt-40">
      <Starfield density={55} />
      <div className="glow-flare absolute -top-40 left-1/2 h-[480px] w-[780px] -translate-x-1/2 opacity-60" />
      <div className="container-ss relative flex max-w-xl flex-col items-center text-center">
        {preview ? (
          <>
            <h1 className="h-display text-3xl text-star md:text-4xl">{title || copy.title}</h1>
            <div className="mt-8 w-full">{preview}</div>
            <p className="mt-6 text-mist">{copy.body}</p>
          </>
        ) : (
          <>
            <Mascot pose={copy.pose} className="w-36" />
            <h1 className="h-display mt-6 text-4xl text-star md:text-5xl">{copy.title}</h1>
            <p className="mt-4 text-lg text-mist">{copy.body}</p>
          </>
        )}

        {trying ? (
          <div className="mt-10 flex items-center gap-3 text-mist">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-night-600 border-t-flare" />
            Opening Starstreak…
          </div>
        ) : (
          mobile && (
            <a href={schemeUrl} className="btn-flare mt-10">
              Open in the app
            </a>
          )
        )}

        {webPath && (
          <div className="mt-6 flex w-full flex-col items-center gap-2">
            <a href={appUrl(webPath)} className={mobile ? "btn-ghost w-full max-w-xs justify-center" : "btn-flare w-full max-w-xs justify-center"}>
              Open on the web
            </a>
            <p className="text-sm text-mist">No app needed — see it in your browser at {appUrl("").replace(/^https?:\/\//, "")}.</p>
          </div>
        )}

        <div className="card-night mt-12 w-full p-6">
          <p className="font-semibold text-star">Don’t have Starstreak yet?</p>
          {anyStore ? (
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {STORE_LINKS.android && (
                <a href={STORE_LINKS.android} className="btn-ghost !py-2.5 text-sm">
                  <FaGooglePlay /> Google Play
                </a>
              )}
              {STORE_LINKS.ios && (
                <a href={STORE_LINKS.ios} className="btn-ghost !py-2.5 text-sm">
                  <FaApple /> App Store
                </a>
              )}
            </div>
          ) : (
            <p className="mt-2 text-sm text-mist">
              The app is landing on Android and iOS soon.{" "}
              <Link to="/download" className="font-semibold text-accent hover:text-gold">
                Find out more
              </Link>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
