import {
  Activity,
  ArrowDownToLine,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Database,
  LoaderCircle,
  MessageSquare,
  Sparkles,
  Timer,
  Zap,
} from "lucide-react";
import type { Turn, Trace } from "./shared";

const ms = (n: number) =>
  n < 1000 ? Math.max(Math.round(n), 1) + " ms" : (n / 1000).toFixed(2) + " s";
function Args({ data }: { data: Record<string, unknown> }) {
  let keys = Object.keys(data);
  return (
    <pre className="args">
      {"{"}
      {keys.map((k, i) => (
        <div key={k}>
          {" "}
          <span>"{k}"</span>:{" "}
          <b className={typeof data[k]}>{JSON.stringify(data[k])}</b>
          {i < keys.length - 1 ? "," : ""}
        </div>
      ))}
      {"}"}
    </pre>
  );
}

function Tool({ t }: { t: Trace }) {
  const count = Array.isArray(t.output) ? t.output.length : 0;
  const summary: Record<string, string> = {
    search_properties:
      count + " " + (count === 1 ? "property" : "properties") + " found",
    get_property_details: "Details retrieved",
    create_lead: "Lead verified",
    check_viewing_availability: count + " viewing times",
  };
  return (
    <div className="step exec">
      <span className="node">
        <Database />
      </span>
      <details open className="tool">
        <summary>
          <code>{t.tool}</code>
          <ChevronDown size={15} />
        </summary>
        <div className="toolbody">
          <div className="meta">
            <span className={t.failed ? "bad" : "ok"}>
              {t.failed ? <CircleAlert /> : <Check />}
              {t.failed ? "Failed" : "Success"}
            </span>
            <span>
              <Timer />
              {ms(t.duration ?? t.total)}
            </span>
          </div>
          <label>Input</label>
          <Args data={t.args ?? {}} />
          {t.output !== undefined && (
            <>
              <label>Output</label>
              <details className="output">
                <summary>
                  <ArrowDownToLine size={14} />
                  {(t.output as { available?: boolean }).available === false
                    ? "Unavailable"
                    : summary[t.tool!] || "Result"}
                  <ChevronDown size={14} />
                </summary>
                <pre>{JSON.stringify(t.output, null, 2)}</pre>
              </details>
            </>
          )}
        </div>
      </details>
    </div>
  );
}

function Steps({ turn }: { turn: Turn }) {
  const t = turn.answer?.trace ?? turn.trace;
  return (
    <div className="steps">
      <div className="step">
        <span className="node">
          <MessageSquare />
        </span>
        <div>
          <strong>Message received</strong>
          <small>{turn.time}</small>
        </div>
      </div>
      {t?.decision && (
        <div className="step">
          <span className="node">
            <Sparkles />
          </span>
          <div>
            <strong>
              {t.source === "Interface" ? "Action selected" : "Intent analyzed"}
            </strong>
            <small>
              {t.source}
              {t.decision_ms > 0.5 ? " · " + ms(t.decision_ms) : ""}
            </small>
          </div>
        </div>
      )}
      {t?.tool && <Tool t={t} />}
      <div
        className={"step " + (turn.error ? "failed" : t ? "done" : "pending")}
      >
        <span className="node">
          {turn.error ? (
            <CircleAlert />
          ) : t ? (
            <CheckCircle2 />
          ) : (
            <LoaderCircle className="spin" />
          )}
        </span>
        <div>
          <strong>
            {turn.error
              ? "Request failed"
              : t?.proposal
                ? "Awaiting confirmation"
                : t
                  ? "Response ready"
                  : "Processing request"}
          </strong>
          {t && <small>{ms(t.total)} total</small>}
        </div>
      </div>
    </div>
  );
}

export function ActivityPanel({ turns }: { turns: Turn[] }) {
  const latest = turns.at(-1);
  const calls = turns.filter(
    (t) => t.answer?.trace.tool || t.trace?.tool,
  ).length;
  return (
    <aside className="panel activity">
      <header>
        <Activity />
        Agent activity
        <span className="live">
          <i />
          Live
        </span>
      </header>
      <div className="timeline" key={turns.length}>
        {latest ? (
          <Steps turn={latest} />
        ) : (
          <div className="empty">
            <Braces />
            Tool calls will appear here.
          </div>
        )}
        {turns
          .slice(0, -1)
          .reverse()
          .map((turn, index) => (
            <details className="history" key={index}>
              <summary>
                <ChevronDown size={15} />
                <span>{turn.query}</span>
              </summary>
              <Steps turn={turn} />
            </details>
          ))}
      </div>
      <footer>
        <Zap size={15} />
        {calls} tool call{calls !== 1 && "s"}
        <span>Session total</span>
      </footer>
    </aside>
  );
}
