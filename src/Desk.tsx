import { useEffect, useState, useRef } from "react";
import {
  Layers3,
  LayoutDashboard,
  Columns3,
  CalendarDays,
  Workflow,
  Inbox,
  ArrowUpRight,
  ArrowLeft,
  Search,
  RefreshCw,
  ChevronRight,
  Users,
  Clock3,
  Check,
  Activity,
  Mail,
  CalendarPlus,
  MapPin,
  Sparkles,
  ArrowRight,
  AlertCircle,
  House,
  CheckCircle2,
  GitBranch,
  Play,
} from "lucide-react";
import { format, type Lead } from "./shared";
import "./desk.css";
type Case = Lead & {
  request: string;
  preferences: Record<string, boolean | number | string>;
  stage: string;
  agent: string | null;
  summary: string;
  model: string;
  draft: string;
  approved: string;
  replied: boolean;
  due: string;
  reminder: string;
  area: string;
  rent: number;
  slot: string;
  title: string;
  synced: string;
  crm_stage: string;
  available: boolean;
  onboarding_id: string | null;
};
type Entry = { id: number; created: string; reference: string };
type Job = Entry & {
  state: string;
  attempts: number;
  error: string;
  kind: string;
  output: Record<string, string> | null;
};
type Data = {
  leads: Case[];
  jobs: Job[];
  messages: (Entry & { channel: string; recipient: string; body: string })[];
  activity: (Entry & { message: string })[];
};
const pages = {
  Overview: LayoutDashboard,
  Pipeline: Columns3,
  Viewings: CalendarDays,
  Automations: Workflow,
  Outbox: Inbox,
};
const stages = ["New", "Contacted", "Viewing", "Application", "Won", "Closed"];
const labels: Record<string, string> = {
  intake: "Inquiry intake",
  crm: "CRM sync",
  assign: "Agent assignment",
  draft: "Follow-up draft",
  calendar: "Viewing calendar",
  reminder: "Unanswered inquiry",
  report: "Daily report",
  recovery: "Failure alert",
  onboarding: "Tenant onboarding",
};
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Manila",
  });
const href = (s: string) => "#" + s;
const route = () => location.hash.slice(1) || "Overview";
function Face({ l }: { l: Case }) {
  return (
    <span className={"lfFace tint" + (l.home_id % 5)}>
      {l.tenant
        .split(" ")
        .map((w) => w[0])
        .join("")}
    </span>
  );
}
function Photo({ l }: { l: Case }) {
  return (
    <div
      className="lfPhoto"
      role="img"
      aria-label={l.name}
      style={{
        backgroundPosition:
          ((l.home_id - 1) % 3) * 50 +
          "% " +
          (Math.floor((l.home_id - 1) / 3) * 100) / 3 +
          "%",
      }}
    />
  );
}
function Badge({ value }: { value: string }) {
  return <span className={"lfBadge lf" + value}>{value}</span>;
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="lfEmpty">{children}</p>;
}
async function read(path = "", body?: unknown) {
  const r = await fetch(
    "/api/flow" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok) {
    const msg = await r.json().catch(() => null);
    throw Error(
      typeof msg?.detail === "string"
        ? msg.detail
        : "Check the local services and retry.",
    );
  }
  return r.json();
}
type Status = {
  offline?: boolean;
  phase: string;
  invite: string;
  completed: number;
  total: number;
  pending: number;
};
function MoveIn({
  lead,
  job,
  retry,
  busy,
}: {
  lead: Case;
  job?: Job;
  retry: () => void;
  busy: boolean;
}) {
  const [status, set] = useState<Status | null>();
  const project = lead.onboarding_id;
  useEffect(() => {
    if (!project) return;
    let alive = true;
    let timer: number;
    async function poll() {
      const value = await read("/onboarding/" + lead.reference).catch(
        () => null,
      );
      if (alive) {
        set(value);
        timer = window.setTimeout(poll, 3000);
      }
    }
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [project, lead.reference]);
  const phases: Record<string, string> = {
    Intake: "Waiting for tenant",
    Planning: "Preparing move-in plan",
    Review: "Plan ready for approval",
    Setup: "Setting up checklist",
    Active: "Move-in in progress",
    Ready: "Ready for move-in",
  };
  const failed = !project && job?.state === "failed";
  const offline = status === null || status?.offline;
  return (
    <section className="lfPanel lfMove">
      <div role="status">
        <small>ONBOARDNOW · TENANT MOVE-IN</small>
        <h2>
          {failed
            ? "Onboarding needs a retry"
            : !project
              ? "Starting onboarding…"
              : offline
                ? "Progress unavailable"
                : status
                  ? phases[status.phase] || status.phase
                  : "Checking move-in progress…"}
        </h2>
        <p>
          {failed
            ? "Check OnboardNow and n8n, then retry. The lead stays Won."
            : !project
              ? "Creating a tenant portal and queuing the invitation."
              : offline
                ? "Check the local OnboardNow service. Reconnecting automatically."
                : status &&
                  [
                    status.invite === "done"
                      ? "Invite captured in Mailpit"
                      : status.invite === "failed"
                        ? "Retry the invite in OnboardNow"
                        : "Invitation pending",
                    status.completed + " of " + status.total + " tasks done",
                    status.pending
                      ? status.pending + " tenant items left"
                      : "Tenant items submitted",
                  ].join(" · ")}
        </p>
      </div>
      {failed && (
        <button disabled={busy} onClick={retry}>
          Retry onboarding
        </button>
      )}
      {project && (
        <a
          href={"http://127.0.0.1:8260/#" + project}
          target="_blank"
          rel="noreferrer"
        >
          Open OnboardNow <ArrowUpRight />
        </a>
      )}
    </section>
  );
}
export function Desk() {
  const [page, setPage] = useState(route),
    [data, setData] = useState<Data>(),
    [error, setError] = useState(""),
    [feedback, setFeedback] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All"),
    [slots, setSlots] = useState<string[]>([]),
    [slotError, setSlotError] = useState(false),
    [recheck, setRecheck] = useState(0);
  const generation = useRef(0);
  const [outage, setOutage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  async function refresh() {
    const id = ++generation.current;
    try {
      const next = await read();
      if (id === generation.current) {
        setData(next);
        setError("");
      }
    } catch {
      if (id === generation.current)
        setError("Connection lost. Check RentalOps and retry.");
    }
  }
  useEffect(() => {
    document.title = "LeadFlow · Leasing desk";
    const go = () => {
      setPage(route());
      setFilter("All");
      setQuery("");
      setFeedback("");
      window.scrollTo(0, 0);
      heading.current?.focus();
    };
    window.addEventListener("hashchange", go);
    void refresh();
    const timer = setInterval(refresh, 2500);
    return () => {
      clearInterval(timer);
      window.removeEventListener("hashchange", go);
    };
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setFeedback(""), 5200);
    return () => clearTimeout(t);
  }, [feedback]);
  const { leads = [], jobs = [], activity = [], messages = [] } = data || {};
  const lead = leads.find((l) => l.reference === page);
  const conversion = jobs.find(
    (j) => j.reference === page && j.kind === "onboarding",
  );
  const appointments = leads
    .filter((l) => l.slot)
    .sort((a, b) => a.slot.localeCompare(b.slot));
  useEffect(() => {
    let alive = true;
    setSlots([]);
    setSlotError(false);
    if (
      lead?.agent &&
      !lead.slot &&
      lead.stage !== "Closed" &&
      lead.stage !== "Won"
    )
      read("/slots/" + page)
        .then((x) => {
          if (alive) setSlots(x);
        })
        .catch(() => {
          if (alive) setSlotError(true);
        });
    return () => {
      alive = false;
    };
  }, [page, lead?.agent, lead?.slot, lead?.stage, recheck]);
  async function act(
    action: string,
    reference?: string,
    extra: Record<string, unknown> = {},
  ) {
    if (busy) return;
    setBusy(true);
    setFeedback("");
    try {
      const msg = await read("", { action, reference, ...extra });
      setFeedback(msg);
      await refresh();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : "Please retry");
      setRecheck((v) => v + 1);
    } finally {
      setBusy(false);
    }
  }
  function change(l: Case, stage: string) {
    if (stage === l.stage || l.stage === "Won") return;
    if (stage === "Won") {
      if (!l.available) {
        setFeedback("This property is unavailable.");
        return;
      }
      if (
        !window.confirm(
          "Mark " +
            l.tenant +
            " as Won? This locks the stage, " +
            (l.slot ? "removes the viewing, " : "") +
            "starts move-in onboarding and sends a sample invitation to Mailpit.",
        )
      )
        return;
      void act("stage", l.reference, { stage });
      location.hash = l.reference;
      return;
    }
    if (stage === "Viewing") {
      location.hash = l.reference;
      setFeedback("Choose a time to reserve a viewing.");
      return;
    }
    if (
      l.slot &&
      !window.confirm("Remove the calendar reservation and change the stage?")
    )
      return;
    void act("stage", l.reference, { stage });
  }
  const failed = jobs.filter((j) => j.state === "failed");
  const visible = leads.filter(
    (l) =>
      (filter === "All" ||
        l.stage === filter ||
        (filter === "Overdue" && !!l.reminder)) &&
      [l.tenant, l.name, l.agent, l.reference, l.email]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  const title = lead ? lead.tenant : page in pages ? page : "Inquiry";
  const name = (ref: string) =>
    leads.find((l) => l.reference === ref)?.tenant || "Leasing desk";
  const timeline = (ref?: string) => (
    <section className="lfPanel lfTimeline">
      <h2>
        <Activity /> {ref ? "Inquiry history" : "Recent activity"}
      </h2>
      {activity
        .filter((x) => !ref || x.reference === ref)
        .slice(0, ref ? 14 : 7)
        .map((x) => (
          <a href={href(x.reference || "Automations")} key={x.id}>
            <span className="lfDot" />
            <div>
              <b>{!ref && name(x.reference)}</b>
              <p>{x.message}</p>
              <small>{stamp(x.created)}</small>
            </div>
          </a>
        ))}
      {!activity.length && (
        <Empty>Activity will appear here after the first inquiry.</Empty>
      )}
    </section>
  );
  const tools = (
    <div className="lfTools">
      <label>
        <Search />
        <input
          aria-label="Search inquiries"
          placeholder="Search inquiries"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {page === "Overview" && (
        <select
          aria-label="Filter stage"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {["All", "Overdue", ...stages].map((x) => (
            <option key={x} value={x}>
              {x === "All" ? "All stages" : x}
            </option>
          ))}
        </select>
      )}
    </div>
  );
  const stageControl = (l: Case) => (
    <select
      disabled={busy || !l.agent || l.stage === "Won"}
      value={l.stage}
      aria-label={"Stage for " + l.tenant}
      onChange={(e) => change(l, e.target.value)}
    >
      {stages.map((x) => (
        <option
          disabled={
            (x === "Won" && !l.available) ||
            (x === "New" && !!(l.approved || l.replied))
          }
          key={x}
        >
          {x}
        </option>
      ))}
    </select>
  );
  const run = (j: Job) => (
    <div key={j.id} className="lfRun">
      <details>
        <summary>
          <span className="lfRunIcon">
            <GitBranch />
          </span>
          <span>
            <b>{labels[j.kind]}</b>
            <small>
              #{j.id} · {name(j.reference)} · {stamp(j.created)}
            </small>
          </span>
          <span className="lfAttempts">
            {j.output?.execution && "n8n #" + j.output.execution + " · "}
            {j.attempts} {j.attempts === 1 ? "attempt" : "attempts"}
          </span>
          <Badge value={j.state} />
        </summary>
        {j.reference && <a href={href(j.reference)}>Open inquiry ↗</a>}
        {j.output && (
          <div className="lfPath">
            <span>Webhook</span>
            <ArrowRight />
            <span>{labels[j.kind]}</span>
            <ArrowRight />
            <span>PostgreSQL</span>
          </div>
        )}
        <pre>
          {j.output
            ? JSON.stringify(j.output, null, 2)
            : j.error || "Waiting for the worker"}
        </pre>
      </details>
      {j.state === "failed" && (
        <button
          className="lfPrimary"
          disabled={busy}
          onClick={() => act("replay", undefined, { job: j.id })}
        >
          <Play />
          Replay
        </button>
      )}
    </div>
  );
  const queued = jobs.filter(
    (j) => j.state === "queued" || j.state === "running",
  ).length;
  return (
    <div className="lf">
      <aside className="lfSide">
        <a href="#Overview" className="lfBrand">
          <i>
            <Layers3 />
          </i>
          LeadFlow
        </a>
        <small>Workspace</small>
        <div className="lfNav">
          {Object.entries(pages).map(([p, Icon]) => (
            <a
              key={p}
              aria-current={
                p === page || (p === "Overview" && lead) ? "page" : undefined
              }
              href={href(p)}
            >
              <Icon />
              {p}
              {p === "Automations" && !!failed.length && (
                <em>{failed.length}</em>
              )}
            </a>
          ))}
        </div>
        <div className="lfFoot">
          <a href="/">
            <House /> RentalOps <ArrowUpRight />
          </a>
          <p>
            Local demo · Davao City
            <br />
            Synthetic data only
          </p>
        </div>
      </aside>
      <div className="lfBody">
        <header>
          <div>
            {lead ? (
              <a href="#Overview" className="lfBack">
                <ArrowLeft />
                All inquiries
              </a>
            ) : (
              <span className="lfKicker">
                Davao City &nbsp;/&nbsp; Leasing desk
              </span>
            )}
            <h1 ref={heading} tabIndex={-1}>
              {title}
              {lead && <Badge value={lead.stage} />}
            </h1>
          </div>
          <div className="lfRight">
            <span className={error ? "lfStatus offline" : "lfStatus"}>
              <i />
              {error ? "Offline" : "Local demo"}
            </span>
            <button
              aria-label="Refresh workspace"
              onClick={() => {
                void refresh();
                setRecheck((v) => v + 1);
              }}
            >
              <RefreshCw />
            </button>
            {page === "Overview" ? (
              <a className="lfPrimary" href="/">
                RentalOps <ArrowUpRight />
              </a>
            ) : lead ? (
              stageControl(lead)
            ) : null}
          </div>
        </header>
        {feedback && (
          <div role="status" className="lfToast">
            {feedback}
          </div>
        )}
        {error && (
          <div role="alert" className="lfWarn">
            {error}
            <button onClick={refresh}>Retry</button>
          </div>
        )}
        {!!failed.length && page !== "Automations" && (
          <a className="lfWarn" href="#Automations">
            <AlertCircle />
            {failed.length} failed run{failed.length === 1 ? "" : "s"} · Review
            and replay <ArrowRight />
          </a>
        )}
        {!data ? (
          !error && <Empty>Loading inquiries…</Empty>
        ) : page === "Overview" ? (
          <>
            <div className="lfStats">
              {[
                {
                  icon: Users,
                  text: "Total inquiries",
                  n: leads.length,
                  to: "All",
                },
                {
                  icon: Mail,
                  text: "New inquiries",
                  n: leads.filter((l) => l.stage === "New").length,
                  to: "New",
                },
                {
                  icon: CalendarDays,
                  text: "Upcoming viewings",
                  n: appointments.filter((l) => Date.parse(l.slot) > Date.now())
                    .length,
                  to: "Viewings",
                },
                {
                  icon: Clock3,
                  text: "Follow-ups due",
                  n: leads.filter((l) => l.reminder).length,
                  to: "Overdue",
                },
              ].map(({ icon: Icon, text, n, to }, i) => (
                <button
                  key={text}
                  onClick={() => {
                    setQuery("");
                    if (to === "Viewings") location.hash = to;
                    else setFilter(to);
                  }}
                >
                  <i className={"tint" + i}>
                    <Icon />
                  </i>
                  <span>
                    {text}
                    <b>{n}</b>
                  </span>
                </button>
              ))}
            </div>
            <div className="lfGrid">
              <section className="lfPanel lfList">
                <h2>
                  Inquiries{" "}
                  <a href="#Pipeline">
                    View pipeline <ArrowRight />
                  </a>
                </h2>
                {tools}
                <div className="lfTable">
                  <div className="lfRow lfLabels">
                    <span>Renter</span>
                    <span>Property</span>
                    <span>Stage</span>
                    <span>Agent</span>
                  </div>
                  {visible.map((l) => (
                    <a
                      key={l.reference}
                      className="lfRow"
                      href={href(l.reference)}
                    >
                      <span className="lfPerson">
                        <Face l={l} />
                        <span>
                          <b>{l.tenant}</b>
                          <small>
                            {l.reminder ? "Reply overdue" : l.request}
                          </small>
                        </span>
                      </span>
                      <span>{l.name}</span>
                      <span>
                        <Badge value={l.stage} />
                      </span>
                      <span>{l.agent || "Pending"}</span>
                      <ChevronRight />
                    </a>
                  ))}
                </div>
                {!visible.length && (
                  <Empty>
                    {leads.length
                      ? "No matches. Change the search or stage."
                      : "Confirm a sample inquiry in RentalOps to get started."}
                  </Empty>
                )}
              </section>
              {timeline()}
            </div>
          </>
        ) : page === "Pipeline" ? (
          <>
            {tools}
            <div className="lfBoard">
              {stages.map((s) => (
                <section
                  key={s}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const item = leads.find(
                      (l) =>
                        l.reference === e.dataTransfer.getData("text/plain"),
                    );
                    if (item?.agent) change(item, s);
                  }}
                >
                  <h2>
                    <Badge value={s} />
                    {visible.filter((l) => l.stage === s).length}
                  </h2>
                  {visible
                    .filter((l) => l.stage === s)
                    .map((l) => (
                      <div
                        key={l.reference}
                        className="lfTicket"
                        draggable={!!l.agent && l.stage !== "Won"}
                        onDragStart={(e) =>
                          e.dataTransfer.setData("text/plain", l.reference)
                        }
                      >
                        <a href={href(l.reference)}>
                          <Photo l={l} />
                          <b>{l.tenant}</b>
                          <p>{l.name}</p>
                          <small>{l.agent || "Assigning…"}</small>
                        </a>
                        {stageControl(l)}
                      </div>
                    ))}
                </section>
              ))}
            </div>
          </>
        ) : page === "Viewings" ? (
          <section className="lfPanel">
            <h2>Local calendar · Philippine time</h2>
            {appointments.map((l) => (
              <a
                className="lfBooking"
                key={l.reference}
                href={href(l.reference)}
              >
                <Photo l={l} />
                <div>
                  <b>{stamp(l.slot)}</b>
                  <p>
                    {l.name} · {l.tenant}
                  </p>
                  <small>
                    {l.agent} ·{" "}
                    {l.title ? "Invitation prepared" : "Preparing invitation"}
                  </small>
                </div>
                <ChevronRight />
              </a>
            ))}
            {!appointments.length && (
              <Empty>Choose a time on an inquiry to book a viewing.</Empty>
            )}
          </section>
        ) : page === "Outbox" ? (
          <section className="lfPanel">
            <h2>Local previews · Nothing sent</h2>
            {messages.map((m) => (
              <details className="lfMessage" key={m.id}>
                <summary>
                  {m.channel} · {m.recipient} <small>{stamp(m.created)}</small>
                </summary>
                <p>{m.body}</p>
                {m.reference && <a href={href(m.reference)}>Open inquiry ↗</a>}
              </details>
            ))}
            {!messages.length && <Empty>No messages yet.</Empty>}
          </section>
        ) : page === "Automations" ? (
          <>
            <div className="lfGrid">
              <section className="lfPanel lfRuns">
                <h2>
                  Workflow runs{" "}
                  <small>
                    {queued} pending · {failed.length} failed
                  </small>
                </h2>
                {jobs.filter((j, i) => i < 80 || j.state !== "done").map(run)}
                {!jobs.length && <Empty>No runs yet.</Empty>}
              </section>
              <div className="lfStack lfControls">
                <section className="lfPanel">
                  <h2>
                    <Workflow />
                    Local n8n
                  </h2>
                  <p>
                    Nine workflows process synthetic data. Expand any run for
                    its execution receipt.
                  </p>
                  <button onClick={() => act("report")} disabled={busy}>
                    Run daily report
                  </button>
                  <p>{messages.find((m) => m.channel === "Report")?.body}</p>
                </section>
                <section className="lfPanel">
                  <h2>Test CRM recovery</h2>
                  <p>
                    Simulate three failed attempts on a new sync. Replay it to
                    restore the local connection.
                  </p>
                  <select
                    value={outage}
                    aria-label="Test inquiry"
                    onChange={(e) => setOutage(e.target.value)}
                  >
                    <option value="">Select inquiry</option>
                    {leads.map((l) => (
                      <option key={l.reference} value={l.reference}>
                        {l.tenant} · {l.name}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={!outage || busy}
                    onClick={() => act("simulate", outage)}
                  >
                    Simulate outage
                  </button>
                </section>
              </div>
            </div>
          </>
        ) : lead ? (
          <div className="lfGrid lfDetail">
            <div className="lfStack">
              {lead.stage === "Won" && (
                <MoveIn
                  key={page}
                  lead={lead}
                  job={conversion}
                  busy={busy}
                  retry={() =>
                    void act("replay", page, { job: conversion?.id })
                  }
                />
              )}
              <section className="lfPanel">
                <div className="lfHome">
                  <Photo l={lead} />
                  <div>
                    <small>{lead.reference} · RentalOps</small>
                    <h2>{lead.name}</h2>
                    <p>
                      <MapPin />
                      {lead.area} · {format(lead.rent)}/month
                    </p>
                    <p>{lead.email}</p>
                  </div>
                </div>
                <div className="lfBrief">
                  <b>
                    <Sparkles />
                    Inquiry summary
                  </b>
                  <p>{lead.summary || "Waiting for intake…"}</p>
                  <div className="lfTags">
                    {Object.entries(lead.preferences).map(([k, v]) => (
                      <span key={k}>
                        {k === "rent"
                          ? "Budget " + format(Number(v))
                          : typeof v === "boolean"
                            ? (v ? "" : "No ") + k
                            : k + " " + v}
                      </span>
                    ))}
                    <span>{lead.request}</span>
                  </div>
                  <small>{lead.model}</small>
                </div>
              </section>
              {lead.stage !== "Won" && (
                <section className="lfPanel">
                  <h2>
                    <Mail />
                    Follow-up {lead.approved && <Badge value="Approved" />}
                  </h2>
                  {lead.reminder && <p className="lfWarn">{lead.reminder}</p>}
                  <p className="lfLetter">
                    {lead.draft || "Waiting for the draft workflow…"}
                  </p>
                  <div className="lfInline">
                    {lead.stage === "New" && !lead.replied && (
                      <button
                        disabled={busy || !lead.draft}
                        className="lfPrimary"
                        onClick={() => act("approve", page)}
                      >
                        <Check />
                        Approve preview
                      </button>
                    )}
                    {lead.due && !lead.reminder && (
                      <button
                        disabled={busy}
                        onClick={() => act("overdue", page)}
                      >
                        Simulate overdue
                      </button>
                    )}
                    {!lead.replied && lead.stage === "Contacted" && (
                      <button
                        disabled={busy}
                        onClick={() => act("reply", page)}
                      >
                        Log reply
                      </button>
                    )}
                    <small>
                      {lead.replied
                        ? "Reply logged · reminders stopped"
                        : lead.approved
                          ? "Saved to local outbox · nothing sent"
                          : "Local preview only"}
                    </small>
                  </div>
                </section>
              )}
              {lead.stage !== "Closed" && lead.stage !== "Won" && (
                <section className="lfPanel">
                  <h2>
                    <CalendarPlus />
                    Viewing · Philippine time
                  </h2>
                  {lead.slot ? (
                    <p>
                      Booked for {stamp(lead.slot)} · {lead.agent}
                    </p>
                  ) : slotError ? (
                    <button onClick={() => setRecheck((v) => v + 1)}>
                      Retry loading times
                    </button>
                  ) : (
                    <>
                      <p>Choose a slot to book on the local calendar.</p>
                      <div className="lfInline">
                        {slots.map((s) => (
                          <button
                            key={s}
                            disabled={busy}
                            onClick={() => act("book", page, { slot: s })}
                          >
                            {stamp(s)}
                          </button>
                        ))}
                        {!slots.length && (
                          <small>
                            {lead.agent
                              ? "No open times found"
                              : "Awaiting assignment"}
                          </small>
                        )}
                      </div>
                    </>
                  )}
                </section>
              )}
              <section className="lfPanel lfRuns">
                <h2>
                  <GitBranch />
                  Workflow runs
                </h2>
                {jobs.filter((j) => j.reference === page).map(run)}
              </section>
            </div>
            <div className="lfStack">
              <section className="lfPanel">
                <h2>Assigned agent</h2>
                <p className="lfPerson">
                  <Face l={{ ...lead, tenant: lead.agent || "Pending" }} />
                  {lead.agent || "Assigning…"}
                </p>
                <p>
                  {lead.crm_stage === lead.stage ? (
                    <>
                      <CheckCircle2 />
                      Local CRM synced
                    </>
                  ) : (
                    "CRM sync pending"
                  )}
                </p>
                <button disabled={busy} onClick={() => act("sync", page)}>
                  Sync again
                </button>
              </section>
              {timeline(page)}
            </div>
          </div>
        ) : (
          <Empty>
            Inquiry unavailable. <a href="#Overview">Return to overview</a>
          </Empty>
        )}
      </div>
    </div>
  );
}
