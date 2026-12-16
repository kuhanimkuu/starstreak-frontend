import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import FlarelyMark from "../../components/FlarelyMark";
import { useAppSession } from "../AppSession";

/**
 * The app's "Join Starstreak" sheet (AuthGuard): shown when a guest tries to
 * do something that needs an account. Buttons elsewhere keep their own text.
 */
export default function JoinSheet() {
  const { joinPrompt, closeJoinPrompt } = useAppSession();
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);

  useEffect(() => {
    if (!joinPrompt) return;
    const esc = (e) => e.key === "Escape" && closeJoinPrompt();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [joinPrompt, closeJoinPrompt]);

  if (!joinPrompt) return null;
  return (
    <div className="fixed inset-0 z-[96] flex items-end justify-center bg-black/60 sm:items-center" onMouseDown={closeJoinPrompt}
         role="dialog" aria-modal aria-labelledby="join-title">
      <div onMouseDown={(e) => e.stopPropagation()}
           className="w-full max-w-md rounded-t-3xl border border-line bg-night-850 p-6 text-center shadow-night sm:rounded-3xl">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-flare/10"><FlarelyMark size={40} /></div>
        <h2 id="join-title" className="mt-4 text-2xl font-extrabold text-star">Join Starstreak</h2>
        <p className="mt-2 text-mist">Create a free account to {joinPrompt} and unlock the full Starstreak experience.</p>
        <Link to={`/signup?next=${next}`} onClick={closeJoinPrompt} className="btn-flare mt-6 w-full !py-3">Create Account</Link>
        <p className="mt-4 text-sm text-mist">
          Already have an account?{" "}
          <Link to={`/login?next=${next}`} onClick={closeJoinPrompt} className="font-bold text-flare hover:underline">Sign In</Link>
        </p>
        <button onClick={closeJoinPrompt} className="mt-3 text-sm text-dust hover:text-star">Continue browsing</button>
      </div>
    </div>
  );
}
