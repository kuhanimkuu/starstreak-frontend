import { useCallback, useEffect, useState } from "react";
import { FiBarChart2, FiPlus, FiTrash2, FiX } from "react-icons/fi";
import { Spinner } from "../Feed";
import Poll from "../Poll";
import { createCommunityPoll, deleteCommunityPoll, fetchCommunityPolls, voteCommunityPoll } from "../../lib/communities";
import { timeAgo } from "../../lib/format";
import { useAppSession } from "../../AppSession";

const DURATIONS = [
  { label: "No end", hours: 0 },
  { label: "1 day", hours: 24 },
  { label: "3 days", hours: 72 },
  { label: "7 days", hours: 168 },
];

const toPoll = (row) => ({ ...row, expiresAt: row.expires_at || null, options: row.options || [] });

function PollForm({ community, onDone, onCancel }) {
  const { myId, notify } = useAppSession();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const filled = options.filter((o) => o.trim());

  async function submit(e) {
    e.preventDefault();
    if (!question.trim() || filled.length < 2 || busy) return;
    setBusy(true);
    try {
      await createCommunityPoll(community, myId, { question, options: filled, expiresAt: hours ? new Date(Date.now() + hours * 3600000) : null });
      notify("Poll created");
      onDone();
    } catch (err) {
      notify(err.message, "error");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-2xl border border-line bg-night-850 p-4">
      <div className="flex items-center justify-between">
        <p className="font-bold text-star">New poll</p>
        <button type="button" onClick={onCancel} className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-night-700" aria-label="Close"><FiX /></button>
      </div>
      <input className="field" maxLength={100} placeholder="Ask a question..." value={question} onChange={(e) => setQuestion(e.target.value)} />
      {options.map((o, i) => (
        <div key={i} className="flex gap-2">
          <input className="field" maxLength={50} placeholder={`Option ${i + 1}`} value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} />
          {i > 1 && <button type="button" onClick={() => setOptions(options.filter((_, j) => j !== i))} className="grid w-10 place-items-center text-dust" aria-label="Remove option"><FiX /></button>}
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {options.length < 6 ? <button type="button" onClick={() => setOptions([...options, ""])} className="flex items-center gap-1 text-sm font-semibold text-accent"><FiPlus /> Add option</button> : <span />}
        <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="rounded-lg border border-night-600 bg-night-850 px-2 py-1 text-sm text-star" aria-label="Poll length">
          {DURATIONS.map((d) => <option key={d.hours} value={d.hours}>{d.label}</option>)}
        </select>
      </div>
      <button type="submit" disabled={busy || !question.trim() || filled.length < 2} className="btn-flare w-full !py-2.5 disabled:opacity-50">{busy ? "Creating…" : "Create poll"}</button>
    </form>
  );
}

/** A community's own polls (community_polls), as the app's PollsScreen. */
export default function PollsTab({ community, canCreate, canVote }) {
  const { myId, notify, requireAccount } = useAppSession();
  const [list, setList] = useState(null);
  const [writing, setWriting] = useState(false);
  const load = useCallback(() => fetchCommunityPolls(community.id).then(setList).catch(() => setList([])), [community.id]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {canCreate && !writing && <button onClick={() => setWriting(true)} className="btn-ghost w-full !py-2.5 text-sm"><FiPlus /> New poll</button>}
      {writing && <PollForm community={community} onCancel={() => setWriting(false)} onDone={() => { setWriting(false); load(); }} />}
      {!list && <Spinner />}
      {list?.length === 0 && (
        <div className="px-6 py-12 text-center">
          <FiBarChart2 className="mx-auto text-3xl text-dust" />
          <p className="mt-3 text-mist">No polls yet.</p>
        </div>
      )}
      {list?.map((row) => (
        <article key={row.id} className="rounded-2xl border border-line bg-night-800 p-4">
          <div className="mb-2 flex items-center justify-between text-xs text-dust">
            <span>{timeAgo(row.created_at)}</span>
            {(canCreate || row.created_by === myId) && (
              <button onClick={() => window.confirm("Delete this poll?") && deleteCommunityPoll(row.id).then(load).catch((e) => notify(e.message, "error"))}
                      className="flex items-center gap-1 hover:text-red-400"><FiTrash2 /> Delete</button>
            )}
          </div>
          <Poll poll={toPoll(row)}
                canVote={() => requireAccount("vote in polls") && (canVote || (notify("Join the community to vote.", "error"), false))}
                vote={async (optionId) => toPoll(await voteCommunityPoll(community.id, row.id, optionId, myId))} />
        </article>
      ))}
    </div>
  );
}
