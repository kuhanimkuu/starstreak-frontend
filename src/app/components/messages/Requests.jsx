import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FiArrowLeft, FiUsers } from "react-icons/fi";
import { MdVerified } from "react-icons/md";
import Avatar from "../Avatar";
import { Spinner } from "../Feed";
import { supabase } from "../../../lib/supabase";
import { timeAgo } from "../../lib/format";
import { acceptDmRequest, declineDmRequest, fetchRequests, respondGroupInvite } from "../../lib/messaging";
import { useAppSession } from "../../AppSession";

/** Message requests and group invites waiting for you (the app's DmRequestsScreen). */
export default function Requests({ onCount }) {
  const { me, myId, notify } = useAppSession();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    fetchRequests(myId).then((d) => { setData(d); onCount?.(d.dms.length + d.groups.length); })
      .catch((e) => { setData((cur) => cur || { dms: [], groups: [] }); notify(e.message, "error"); });
  }, [myId, notify, onCount]);

  useEffect(() => {
    load();
    const ch = supabase.channel(`web-dm-requests:${myId}:${Date.now()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "dm_requests", filter: `to_user_id=eq.${myId}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [myId, load]);

  async function run(key, fn) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(null);
      load();
    }
  }

  const accept = (r) => run(`a${r.id}`, async () => {
    const id = await acceptDmRequest(r);
    notify(`You can now chat with ${r.from_user_name || "them"}`);
    navigate(`/messages/${id}`);
  });
  const decline = (r) => window.confirm(`Decline the request from ${r.from_user_name || "this person"}? They won't be told.`)
    && run(`d${r.id}`, async () => { await declineDmRequest(r); notify("Request declined"); });
  const join = (g) => run(`j${g.invite_id}`, async () => {
    const id = await respondGroupInvite(g, true, me?.display_name);
    notify(`You joined ${g.group_name || "the group"}`);
    navigate(`/messages/${id}`);
  });
  const ignore = (g) => run(`i${g.invite_id}`, async () => { await respondGroupInvite(g, false); notify("Invite declined"); });

  const btn = "rounded-full px-4 py-1.5 text-sm font-semibold disabled:opacity-50";
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line px-3 py-2">
        <Link to="/messages" className="grid h-9 w-9 place-items-center rounded-full hover:bg-night-700" aria-label="Back to chats"><FiArrowLeft size={20} /></Link>
        <h1 className="text-lg font-extrabold">Requests</h1>
      </div>
      <div className="flex-1 overflow-y-auto">
        {!data ? <Spinner /> : !data.dms.length && !data.groups.length ? (
          <div className="px-8 py-14 text-center">
            <p className="text-xl font-extrabold">No requests</p>
            <p className="mt-2 text-sm text-mist">Message requests and group invites from people you don't follow back show up here.</p>
          </div>
        ) : (
          <>
            {data.groups.length > 0 && <h2 className="px-4 pb-1 pt-4 text-sm font-bold text-mist">Group invites</h2>}
            {data.groups.map((g) => (
              <div key={g.invite_id} className="border-b border-line px-4 py-3">
                <div className="flex items-center gap-3">
                  <Avatar src={g.group_avatar} name={g.group_name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-star">{g.group_name || "Group chat"}</p>
                    <p className="truncate text-sm text-dust"><FiUsers className="mr-1 inline" />{g.member_count} members · invited by {g.invited_by_name || "someone"} · {timeAgo(g.created_at)}</p>
                  </div>
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  <button disabled={!!busy} onClick={() => ignore(g)} className={`${btn} border border-line text-mist hover:text-star`}>Decline</button>
                  <button disabled={!!busy} onClick={() => join(g)} className={`${btn} bg-flare text-night-950`}>{busy === `j${g.invite_id}` ? "Joining…" : "Join"}</button>
                </div>
              </div>
            ))}
            {data.dms.length > 0 && <h2 className="px-4 pb-1 pt-4 text-sm font-bold text-mist">Message requests</h2>}
            {data.dms.map((r) => (
              <div key={r.id} className="border-b border-line px-4 py-3">
                <div className="flex items-center gap-3">
                  {r.from_username ? (
                    <Link to={`/profile/${r.from_username}`}><Avatar src={r.from_user_avatar} name={r.from_user_name} /></Link>
                  ) : <Avatar src={r.from_user_avatar} name={r.from_user_name} />}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 truncate font-bold text-star">
                      {r.from_user_name || "Starstreak user"} {r.from_user_verified && <MdVerified className="text-accent" aria-label="Verified" />}
                    </p>
                    <p className="truncate text-sm text-dust">
                      {r.from_username ? `@${r.from_username} · ` : ""}{timeAgo(r.created_at)}
                      {r.mutual_communities_count > 0 ? ` · ${r.mutual_communities_count} communities in common` : ""}
                    </p>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-wrap rounded-2xl bg-night-800 px-3.5 py-2.5 text-[15px] text-star">{r.initial_message}</p>
                <div className="mt-3 flex justify-end gap-2">
                  <button disabled={!!busy} onClick={() => decline(r)} className={`${btn} border border-line text-mist hover:text-star`}>Decline</button>
                  <button disabled={!!busy} onClick={() => accept(r)} className={`${btn} bg-flare text-night-950`}>{busy === `a${r.id}` ? "Accepting…" : "Accept"}</button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
