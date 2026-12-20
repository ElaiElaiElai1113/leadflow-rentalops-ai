import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowUp,
  Building2,
  CalendarDays,
  Check,
  CircleHelp,
  Heart,
  LoaderCircle,
  MessageCircle,
  MessagesSquare,
  PawPrint,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserRound,
  UserRoundPlus,
  UsersRound,
  X,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import {
  Bot,
  HomeCard,
  example,
  type Action,
  type Home,
  type Lead,
  type Result,
  type Turn,
} from "./shared";
import { ActivityPanel } from "./Activity";

import { Desk } from "./Desk";
const nav = {
  Assistant: MessageCircle,
  Properties: Building2,
  Leads: UsersRound,
};
type Page = keyof typeof nav;
const time = () =>
  new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
const detailOptions = [
  "Does it allow pets?",
  "Check viewing times",
  "Register interest",
];
const initialOptions = [
  "Compare pet policies",
  "First home details",
  "Tour the cheapest one",
];

function App() {
  const [profiles, setProfiles] = useState<
    Record<string, { tenant: string; email: string }>
  >({});
  const [contact, setContact] = useState("MR");
  const [request, setRequest] = useState("Viewing");
  useEffect(() => {
    fetch("/api/profiles")
      .then((r) => r.json())
      .then(setProfiles)
      .catch(() => {});
  }, []);
  const [page, setPage] = useState<Page>("Assistant");
  const [activity, setActivity] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [selection, setSelection] = useState<number>();
  const [results, setResults] = useState<Home[]>([]);
  const [filters, setFilters] = useState({});
  const [inventory, setInventory] = useState<Home[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<number[]>(() =>
    JSON.parse(localStorage.getItem("rentalops_favorites") || "[]"),
  );
  const [onlySaved, setOnlySaved] = useState(false);
  const [search, setSearch] = useState("");
  const [cancelled, setCancelled] = useState(false);
  const [reload, setReload] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const last = turns.at(-1);
  const answer = last?.answer;
  const consent = answer?.profile && !cancelled;
  const chips = !turns.length
    ? ["Run sample search", "Studios in Matina", "2 bedrooms under ₱30k"]
    : answer?.unavailable
      ? ["Show all properties", "Studios in Matina"]
      : selection
        ? detailOptions
        : results.length >= 3
          ? initialOptions
          : results.length
            ? initialOptions.slice(0, 2)
            : ["Show all properties", "Studios in Matina"];

  async function ask(
    query: string,
    action?: Action,
    id?: number,
    retry = false,
    profileId = contact,
  ) {
    if (!query.trim() || pending) return;
    setPending(true);
    setCancelled(false);
    setActivity(false);
    setPage("Assistant");
    const turn: Turn = { query, time: time(), action, id, profileId };
    const history = retry ? turns.slice(0, -1) : turns;
    setTurns([...history, turn]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: query,
          contact: profileId,
          request,
          action,
          selected: id ?? selection,
          proposal:
            action === "confirm" ? history.at(-1)?.answer?.proposal : undefined,
          matches: results.map((x) => x.id),
          filters,
        }),
        signal: AbortSignal.timeout(35000),
      });
      const data = await res.json();
      if (!res.ok) {
        setTurns([
          ...history,
          {
            ...turn,
            error: data.error || "Please check your input.",
            trace: data.trace,
          },
        ]);
        return;
      }
      const reply: Result = data;
      setTurns([...history, { ...turn, answer: reply }]);
      if (reply.homes) {
        setResults(reply.homes);
        setFilters(reply.filters || {});
        setSelection(undefined);
      } else if (reply.selected) setSelection(reply.selected);
    } catch {
      setTurns([
        ...history,
        {
          ...turn,
          error: "Couldn’t reach RentalOps. Check the local server and retry.",
        },
      ]);
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    void ask(example);
  }, []);
  useEffect(() => {
    if (page === "Assistant") return;
    let stopped = false;
    setLoading(true);
    setError("");
    fetch(page === "Properties" ? "/api/homes" : "/api/leads")
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!stopped)
          page === "Properties" ? setInventory(data) : setLeads(data);
      })
      .catch(() => {
        if (!stopped) setError("Unable to load local data.");
      })
      .finally(() => {
        if (!stopped) setLoading(false);
      });
    return () => {
      stopped = true;
    };
  }, [page, reload]);
  useEffect(() => {
    const box = feed.current;
    if (!box) return;
    const end = box.lastElementChild as HTMLElement | null;
    box.scrollTop =
      turns.length <= 1
        ? 0
        : Math.min(
            box.scrollHeight - box.clientHeight,
            (end?.offsetTop ?? 0) - 12,
          );
  }, [turns, page, activity]);
  function reset() {
    setTurns([]);
    setSelection(undefined);
    setResults([]);
    setFilters({});
    setCancelled(false);
    setDraft("");
    input.current?.focus();
  }
  function cards(homes: Home[]) {
    return (
      <div className="cards">
        {homes.map((h) => (
          <HomeCard
            key={h.id}
            home={h}
            saved={saved.includes(h.id)}
            show={() => void ask("Tell me about " + h.name, "details", h.id)}
            toggle={() => {
              const updated = saved.includes(h.id)
                ? saved.filter((id) => id !== h.id)
                : [...saved, h.id];
              setSaved(updated);
              localStorage.setItem(
                "rentalops_favorites",
                JSON.stringify(updated),
              );
            }}
          />
        ))}
      </div>
    );
  }
  function submit() {
    if (draft.trim() && !pending) {
      void ask(draft.trim());
      setDraft("");
    }
  }
  const visible = inventory.filter(
    (h) =>
      (!onlySaved || saved.includes(h.id)) &&
      (h.name + " " + h.area).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="top">
        <div className="bar">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            RentalOps <span>AI</span>
          </div>
          <nav>
            {Object.entries(nav).map(([name, Icon]) => (
              <button
                key={name}
                aria-current={page === name ? "page" : undefined}
                onClick={() => {
                  setPage(name as Page);
                  setActivity(false);
                }}
              >
                <Icon />
                {name}
              </button>
            ))}
          </nav>
          <div className="info">
            <a className="lfOpen" href="/leadflow">
              LeadFlow ↗
            </a>
            <button
              aria-label="Demo guide"
              onClick={() => dialog.current?.showModal()}
            >
              <CircleHelp />
            </button>
          </div>
        </div>
      </div>
      {page === "Assistant" ? (
        <main className={activity ? "showActivity" : ""}>
          <div className="mobile">
            <button onClick={() => setActivity(false)} aria-pressed={!activity}>
              <MessagesSquare />
              Chat
            </button>
            <button onClick={() => setActivity(true)} aria-pressed={activity}>
              <Activity />
              Agent activity
            </button>
          </div>
          <section className="panel chat">
            <header>
              <MessagesSquare />
              Tenant chat
              <button disabled={pending} onClick={reset} className="new">
                <Plus />
                New chat
              </button>
            </header>
            <div
              className="messages"
              ref={feed}
              role="log"
              aria-label="Conversation"
            >
              {!turns.length && (
                <div className="empty">
                  <Bot />
                  <h2>Where would you like to live?</h2>
                  <p>Tell me your budget and must-haves in Davao City.</p>
                </div>
              )}
              {turns.map((t, index) => (
                <div className="turn" key={index}>
                  <div className="user">
                    <div>{t.query}</div>
                    <span>
                      <UserRound size={18} />
                    </span>
                  </div>
                  <div className="reply">
                    <Bot />
                    <div className="content">
                      <div className="by">
                        RentalOps AI <time>{t.time}</time>
                      </div>
                      {t.error ? (
                        <div className="error" role="alert">
                          {t.error}
                          {last === t && (
                            <button
                              onClick={() =>
                                ask(t.query, t.action, t.id, true, t.profileId)
                              }
                            >
                              <RefreshCw />
                              Retry
                            </button>
                          )}
                        </div>
                      ) : !t.answer ? (
                        <div className="working">
                          <LoaderCircle className="spin" size={16} />
                          Working on your request…
                        </div>
                      ) : (
                        <>
                          <p>{t.answer.text}</p>
                          {!!t.answer.homes?.length && cards(t.answer.homes)}
                          {t.answer.detail && (
                            <div className="actions">
                              <button
                                disabled={pending}
                                onClick={() =>
                                  ask(
                                    "Check viewing times for " + t.answer!.name,
                                    "view",
                                    t.answer!.selected,
                                  )
                                }
                              >
                                <CalendarDays />
                                Viewing times
                              </button>
                              <button
                                disabled={pending}
                                onClick={() =>
                                  ask(
                                    "Register interest in " + t.answer!.name,
                                    "lead",
                                    t.answer!.selected,
                                  )
                                }
                              >
                                <UserRoundPlus />
                                Register interest
                              </button>
                            </div>
                          )}
                          {t.answer.slots?.map((s) => (
                            <div className="slot" key={s}>
                              <CalendarDays size={16} />
                              {s}
                            </div>
                          ))}
                          {t.answer.profile && (
                            <div className="consent">
                              {last === t && consent && (
                                <div className="lfChoose">
                                  <label>
                                    Sample renter
                                    <select
                                      value={contact}
                                      disabled={pending}
                                      onChange={(e) => {
                                        setContact(e.target.value);
                                        void ask(
                                          "Preview this sample renter",
                                          "lead",
                                          t.answer!.selected,
                                          true,
                                          e.target.value,
                                        );
                                      }}
                                    >
                                      {Object.entries(profiles).map(
                                        ([id, p]) => (
                                          <option value={id} key={id}>
                                            {p.tenant}
                                          </option>
                                        ),
                                      )}
                                    </select>
                                  </label>
                                  <label>
                                    Inquiry
                                    <select
                                      value={request}
                                      onChange={(e) =>
                                        setRequest(e.target.value)
                                      }
                                    >
                                      {[
                                        "Viewing",
                                        "Details",
                                        "Lease terms",
                                      ].map((s) => (
                                        <option key={s}>{s}</option>
                                      ))}
                                    </select>
                                  </label>
                                </div>
                              )}
                              <strong>{t.answer.profile.tenant}</strong> ·{" "}
                              {t.answer.profile.email}
                              {last === t && consent ? (
                                <div className="actions">
                                  <button
                                    className="primary"
                                    onClick={() =>
                                      ask(
                                        "Confirm and save the inquiry",
                                        "confirm",
                                        t.answer!.selected,
                                      )
                                    }
                                  >
                                    <Check />
                                    Confirm & save
                                  </button>
                                  <button
                                    onClick={() => {
                                      setCancelled(true);
                                      setTurns([
                                        ...turns.slice(0, -1),
                                        {
                                          ...t,
                                          answer: {
                                            ...t.answer!,
                                            trace: {
                                              ...t.answer!.trace,
                                              proposal: undefined,
                                            },
                                          },
                                        },
                                      ]);
                                    }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                last === t && <p>Cancelled. No lead saved.</p>
                              )}
                            </div>
                          )}
                          {t.answer.receipt && (
                            <div className="actions">
                              <a
                                className="lfOpen"
                                href={"/leadflow#" + t.answer.receipt.reference}
                              >
                                Open LeadFlow ↗
                              </a>
                              <button onClick={() => setPage("Leads")}>
                                <UsersRound />
                                View leads
                              </button>
                              <button
                                disabled={pending}
                                onClick={() =>
                                  ask(
                                    "Check viewing times",
                                    "view",
                                    t.answer!.selected,
                                  )
                                }
                              >
                                <CalendarDays />
                                Viewing times
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="composer">
              {!pending &&
                !consent &&
                !answer?.detail &&
                !answer?.receipt &&
                !last?.error && (
                  <div className="suggestions">
                    {chips.map((c, i) => {
                      const Icon = selection
                        ? [PawPrint, CalendarDays, UserRoundPlus][i]
                        : [Sparkles, Building2, CalendarDays][i];
                      return (
                        <button
                          key={c}
                          onClick={() =>
                            ask(c === "Run sample search" ? example : c)
                          }
                        >
                          <Icon />
                          {c}
                        </button>
                      );
                    })}
                  </div>
                )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <textarea
                  ref={input}
                  rows={1}
                  maxLength={500}
                  placeholder="Ask about a rental…"
                  aria-label="Message"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                <button
                  aria-label="Send message"
                  disabled={pending || !draft.trim()}
                >
                  <ArrowUp />
                </button>
              </form>
            </div>
          </section>
          <ActivityPanel turns={turns} />
        </main>
      ) : (
        <section className="directory panel">
          <header>
            {page === "Leads" ? <UsersRound /> : <Building2 />}
            {page}
          </header>
          {loading ? (
            <div className="empty">Loading…</div>
          ) : error ? (
            <div className="error">
              {error}
              <button onClick={() => setReload((x) => x + 1)}>Retry</button>
            </div>
          ) : page === "Properties" ? (
            <>
              <div className="toolbar">
                <label>
                  <Search size={17} />
                  <input
                    aria-label="Find a property"
                    placeholder="Search by name or area"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <button
                  aria-pressed={onlySaved}
                  onClick={() => setOnlySaved(!onlySaved)}
                >
                  <Heart />
                  Saved ({saved.length})
                </button>
              </div>
              {visible.length ? (
                cards(visible)
              ) : (
                <div className="empty">
                  No matching homes. Change your search or saved filter.
                </div>
              )}
            </>
          ) : (
            <>
              <p>
                Local lead sheet · Synthetic inquiries only ·{" "}
                <a className="lfOpen" href="/leadflow">
                  Open LeadFlow ↗
                </a>
              </p>
              {!leads.length ? (
                <div className="empty">
                  <UsersRound />
                  No leads yet. Select a property to register interest.
                </div>
              ) : (
                leads.map((l) => (
                  <div className="row" key={l.reference}>
                    <code>{l.reference}</code>
                    <a className="lfOpen" href={"/leadflow#" + l.reference}>
                      {l.name}
                    </a>
                    <span>{l.tenant}</span>
                    <span>{l.email}</span>
                    <time>{new Date(l.created).toLocaleString()}</time>
                  </div>
                ))
              )}
            </>
          )}
        </section>
      )}
      <dialog ref={dialog} aria-label="Demo guide">
        <button
          className="close"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <Bot />
        <h2>Try the rental assistant</h2>
        <p>
          This local demo uses fictional homes and a sample tenant. Keep real
          contact details out of the chat.
        </p>
        <ol>
          <li>
            Ask for homes in Davao City by area, rent, bedrooms, pets or
            parking.
          </li>
          <li>Open a property, check the lease or compare pet policies.</li>
          <li>
            Register interest and confirm the sample lead. Check Leads for the
            saved row.
          </li>
          <li>Request viewing times. These are suggestions only.</li>
        </ol>
        <p>
          Agent activity shows local model decisions and tool results. Leads
          stay in local PostgreSQL. No messages are sent.
        </p>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  location.pathname === "/leadflow" ? <Desk /> : <App />,
);
