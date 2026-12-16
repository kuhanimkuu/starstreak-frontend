import { Link } from "react-router-dom";
import AuthShell from "../components/ui/AuthShell";
import { SignInOptions } from "./Login";

/**
 * Joining works like the phone app: an email code (or Google) creates the
 * account, then /welcome asks for name, username, date of birth and the terms.
 */
export default function Signup() {
  return (
    <AuthShell title="Join Starstreak" subtitle="Create your free account">
      <SignInOptions mode="signup" />
      <p className="mt-8 text-center text-sm text-mist">
        Already have an account?{" "}
        <Link to={`/login${window.location.search}`} className="font-semibold text-accent hover:text-gold">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
