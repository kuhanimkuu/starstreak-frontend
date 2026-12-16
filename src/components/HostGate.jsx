import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { oldPortalTarget, onAppHost, redirectFor } from "../lib/hosts";

/**
 * Keeps each page on its own address: web-app pages on app.<domain>, the
 * product site on <domain>. A page opened on the wrong one is forwarded with
 * its path and query kept (sign-in "?next=" links still work).
 */
export default function HostGate({ children }) {
  const { pathname, search, hash } = useLocation();
  const target = redirectFor(pathname, search, hash);

  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);

  if (target) return <div className="min-h-screen bg-night-950" aria-busy="true" />;
  if (onAppHost()) {
    if (pathname === "/") return <Navigate to={`/home${search}`} replace />;
    const old = oldPortalTarget(pathname);
    if (old) return <Navigate to={old} replace />;
  }
  return children;
}
