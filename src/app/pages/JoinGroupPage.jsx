import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FiUsers } from "react-icons/fi";
import AppShell from "../AppShell";
import Avatar from "../components/Avatar";
import { Spinner } from "../components/Feed";
import { BackHeader } from "./PostPage";
import { joinGroupByLink, previewGroupInvite } from "../lib/messaging";
import { useAppSession } from "../AppSession";

/** A group chat invite link (/join-group/<code>): see the group, then join. */
export default function JoinGroupPage() {
  const { code } = useParams();
  const { notify } = useAppSession();
  const navigate = useNavigate();
  const [p, setP] = useState(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    previewGroupInvite(code).then(setP).catch(() => setP(null));
  }, [code]);

  async function join() {
    setBusy(true);
    try {
      const id = await joinGroupByLink(code);
      notify(`You joined ${p.group_name || "the group"}`);
      navigate(`/messages/${id}`, { replace: true });
    } catch (e) {
      notify(e.message, "error");
      setBusy(false);
    }
  }

  const expired = p?.expires_at && new Date(p.expires_at) < new Date();
  const full = p && p.max_uses != null && p.used_count >= p.max_uses;
  return (
    <AppShell title="Group invite">
      <BackHeader title="Group invite" />
      {p === undefined ? <Spinner /> : !p ? (
        <p className="px-8 py-16 text-center text-mist">This invite link isn't valid anymore. Ask for a new one.</p>
      ) : (
        <div className="flex flex-col items-center px-8 py-12 text-center">
          <Avatar size="lg" name={p.group_name} />
          <p className="mt-4 text-sm font-semibold text-flare">You're invited to join</p>
          <h1 className="mt-1 text-2xl font-extrabold text-star">{p.group_name || "A group chat"}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-dust"><FiUsers /> {p.member_count} members</p>
          {p.is_member ? (
            <Link to={`/messages/${p.conversation_id}`} className="btn-flare mt-6 !px-8 !py-3">Open chat</Link>
          ) : expired ? (
            <p className="mt-6 text-mist">This invite link has expired. Ask for a new one.</p>
          ) : full ? (
            <p className="mt-6 text-mist">This invite link has been used too many times. Ask for a new one.</p>
          ) : (
            <button onClick={join} disabled={busy} className="btn-flare mt-6 !px-8 !py-3">{busy ? "Joining…" : "Join group"}</button>
          )}
        </div>
      )}
    </AppShell>
  );
}
