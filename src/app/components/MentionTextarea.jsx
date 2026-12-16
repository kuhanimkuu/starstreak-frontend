import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { MdVerified } from "react-icons/md";
import Avatar from "./Avatar";
import { hashtagSuggestions, mentionCandidates } from "../lib/api";
import { useAppSession } from "../AppSession";

// The word being typed right before the caret: @name or #tag.
const TOKEN = /(^|[\s(])([@#])([\p{L}\p{N}_]{1,30})$/u;

/**
 * A textarea that suggests people for @mentions (mention_candidates, the
 * people you follow first) and tags for #hashtags, as the app's composer.
 * Ctrl/⌘+Enter calls onSubmit.
 */
const MentionTextarea = forwardRef(function MentionTextarea({ value, onChange, onSubmit, className = "", autoGrow = false, ...rest }, outer) {
  const { isGuest } = useAppSession();
  const area = useRef(null);
  const [token, setToken] = useState(null); // { kind, query, start }
  const [items, setItems] = useState([]);
  const [active, setActive] = useState(0);
  const seq = useRef(0);
  useImperativeHandle(outer, () => area.current);

  useEffect(() => {
    if (!autoGrow) return;
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value, autoGrow]);

  useEffect(() => {
    if (!token || isGuest) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const list = token.kind === "@"
        ? (await mentionCandidates(token.query)).map((u) => ({ key: u.id, insert: `@${u.username}`, user: u }))
        : (await hashtagSuggestions(token.query)).map((tag) => ({ key: tag, insert: `#${tag}`, tag }));
      if (n === seq.current) {
        setItems(list);
        setActive(0);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [token, isGuest]);

  function track(text, caret) {
    const m = text.slice(0, caret).match(TOKEN);
    if (!m) {
      setToken(null);
      setItems([]);
      return;
    }
    setToken({ kind: m[2], query: m[3], start: caret - m[3].length - 1 });
  }

  function pick(item) {
    const el = area.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, token.start);
    const after = value.slice(caret);
    const next = `${before}${item.insert} ${after}`;
    onChange(next);
    setToken(null);
    setItems([]);
    requestAnimationFrame(() => {
      const pos = before.length + item.insert.length + 1;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  }

  function onKeyDown(e) {
    if (items.length && token) {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % items.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + items.length) % items.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(items[active]); return; }
      if (e.key === "Escape") { e.preventDefault(); setItems([]); setToken(null); return; }
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") onSubmit?.();
  }

  return (
    <div className="relative">
      <textarea ref={area} value={value} {...rest}
                onChange={(e) => { onChange(e.target.value); track(e.target.value, e.target.selectionStart); }}
                onKeyDown={onKeyDown}
                onClick={(e) => track(value, e.target.selectionStart)}
                onBlur={() => setTimeout(() => setItems([]), 150)}
                className={className} />
      {token && items.length > 0 && (
        <ul role="listbox" className="absolute left-0 right-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-2xl border border-line bg-night-800 py-1 shadow-night">
          {items.map((it, i) => (
            <li key={it.key} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(it); }}
                      className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm ${i === active ? "bg-night-700" : "hover:bg-night-700"}`}>
                {it.user ? (
                  <>
                    <Avatar size="xs" src={it.user.avatar_url} name={it.user.display_name} />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-semibold text-star">{it.user.display_name || it.user.username}</span>
                      <span className="ml-1.5 text-dust">@{it.user.username}</span>
                    </span>
                    {it.user.is_verified && <MdVerified className="text-sky-500" />}
                  </>
                ) : (
                  <span className="font-semibold text-accent">#{it.tag}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

export default MentionTextarea;
