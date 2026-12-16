import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FiUsers } from "react-icons/fi";
import AppShell from "../AppShell";
import { Spinner } from "../components/Feed";
import { CommunityIcon } from "../components/CommunityIcon";
import { BackHeader } from "./PostPage";
import { previewInvite, redeemInvite } from "../lib/communities";
import { compact } from "../lib/format";
import { useAppSession } from "../AppSession";

const PROBLEMS = {
  invalid: "This invite link isn't valid anymore.",
  expired: "This invite link has expired. Ask for a new one.",
  used_up: "This invite link has been used too many times. Ask for a new one.",
  banned: "You can't join this community.",
};

/** An invite link to a community (/join/<code>): see it, then join. */
export default function JoinCommunityPage() {
  const { code } = useParams();
  const { notify } = useAppSession();
  const navigate = useNavigate();
  const [p, setP] = useState(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    previewInvite(code).then(setP).catch(() => setP({ status: "invalid" }));
  }, [code]);

  async function join() {
    setBusy(true);
    try {
      const id = await redeemInvite(code);
      notify(`Welcome to ${p.name}`);
      navigate(`/communities/${id}`, { replace: true });
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }

  return (
    <AppShell title="Invite">
      <BackHeader title="Community invite" />
      {p === undefined ? <Spinner /> : (
        <div className="flex flex-col items-center px-8 py-12 text-center">
          {p.name && <CommunityIcon src={p.image_url} name={p.name} className="h-24 w-24" />}
          <p className="mt-4 text-sm font-semibold text-flare">You're invited to join</p>
          <h1 className="mt-1 text-2xl font-extrabold text-star">{p.name || "A community"}</h1>
          {p.member_count != null && <p className="mt-1 flex items-center gap-1.5 text-sm text-dust"><FiUsers /> {compact(p.member_count)} members</p>}
          {p.description && <p className="mt-3 max-w-md whitespace-pre-wrap text-mist">{p.description}</p>}
          {p.status === "ok" && <button onClick={join} disabled={busy} className="btn-flare mt-6 !px-8 !py-3">{busy ? "Joining…" : "Join community"}</button>}
          {p.status === "member" && <Link to={`/communities/${p.community_id}`} className="btn-flare mt-6 !px-8 !py-3">Open community</Link>}
          {PROBLEMS[p.status] && <p className="mt-6 text-mist">{PROBLEMS[p.status]}</p>}
        </div>
      )}
    </AppShell>
  );
}
