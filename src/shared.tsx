import { useState } from "react";
import {
  ArrowUpRight,
  BedDouble,
  Heart,
  MapPin,
  Maximize,
  Sparkles,
} from "lucide-react";

export type Home = {
  id: number;
  name: string;
  area: string;
  rent: number;
  beds: number;
  sqm: number;
  pets: boolean;
  parking: boolean;
  available: boolean;
  lease: number;
  notes: string;
};
export type Lead = {
  reference: string;
  home_id: number;
  tenant: string;
  email: string;
  created: string;
  name: string;
};
export type Trace = {
  source: string;
  decision?: string;
  decision_ms: number;
  tool?: string;
  args?: Record<string, unknown>;
  output?: unknown;
  duration: number;
  total: number;
  failed?: boolean;
  proposal?: string;
};
export type Action = "view" | "details" | "lead" | "confirm";
export type Result = {
  text: string;
  trace: Trace;
  selected?: number;
  unavailable?: boolean;
  name?: string;
  homes?: Home[];
  filters?: Record<string, unknown>;
  detail?: Home;
  slots?: string[];
  proposal?: string;
  profile?: { tenant: string; email: string };
  receipt?: { reference: string };
};
export type Turn = {
  query: string;
  profileId?:string;
  answer?: Result;
  error?: string;
  trace?: Trace;
  action?: Action;
  id?: number;
  time: string;
};
export const format = (n: number) => "₱" + n.toLocaleString("en-US");
export const example =
  "I need a pet-friendly apartment in Davao City with parking. My budget is ₱20,000 a month.";
export function Bot() {
  return (
    <span className="bot">
      <Sparkles size={19} strokeWidth={1.9} />
    </span>
  );
}

export function HomeCard({
  home,
  show,
  saved,
  toggle,
}: {
  home: Home;
  show: () => void;
  saved: boolean;
  toggle: () => void;
}) {
  const { id, name, beds, rent, sqm, area, available } = home;
  const [broken, setBroken] = useState(false);
  return (
    <article className="card">
      <button className="cardbody" onClick={show} aria-label={"View " + name}>
        <div className="picture">
          {!broken && (
            <svg
              aria-hidden="true"
              viewBox={[
                ((id - 1) % 3) * 512 + 4,
                Math.floor((id - 1) / 3) * 256 + 4,
                504,
                248,
              ].join(" ")}
              preserveAspectRatio="xMidYMid slice"
            >
              <image
                href="/homes.png"
                width="1536"
                height="1024"
                onError={() => setBroken(true)}
              />
            </svg>
          )}
          {!available && <span>Unavailable</span>}
        </div>
        <div className="cardinfo">
          <strong>{name}</strong>
          <div className="location">
            <MapPin size={13} />
            {area}, Davao City
          </div>
          <div className="stats">
            <BedDouble size={15} />
            {beds ? beds + " BR" : "Studio"}
            <i />
            <Maximize size={13} />
            {sqm} m²
          </div>
          <div className="price">
            {format(rent)}
            <small>/mo</small>
            <ArrowUpRight size={16} />
          </div>
        </div>
      </button>
      <button
        aria-label={(saved ? "Unsave " : "Save ") + name}
        aria-pressed={saved}
        className="heart"
        onClick={toggle}
      >
        <Heart size={15} fill={saved ? "currentColor" : "none"} />
      </button>
    </article>
  );
}
