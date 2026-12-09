import { useState } from "react";
import { AlertCircle, CalendarDays, Clock3, MapPin, Search, SlidersHorizontal, Ticket, X } from "lucide-react";
import { supabase } from "./lib/supabase";

const CATEGORIES = [["", "Any category"], ["music", "Music & concerts"], ["workshops", "Workshops"], ["sports", "Sports"], ["arts", "Arts & culture"], ["comedy", "Comedy"], ["festivals", "Festivals"], ["food", "Food & drink"]];
const VIBES = ["Any vibe", "Solo friendly", "First timer OK", "Wholesome", "Underground", "Chill", "Creative", "Fitness", "Wellness"];
const VIBE_CATEGORIES = { "Solo friendly": "workshops", "First timer OK": "workshops", Wholesome: "arts", Underground: "music", Chill: "food", Creative: "arts", Fitness: "sports", Wellness: "sports" };
function formatEventDate(value) {
  if (!value) return "Date to be announced";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date to be announced" : new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

export default function PublicDiscoverPage({ profile }) {
  const [city, setCity] = useState(profile?.city || "Ahmedabad");
  const [state, setState] = useState("");
  const [country, setCountry] = useState("India");
  const [when, setWhen] = useState("this_weekend");
  const [category, setCategory] = useState("");
  const [freeOnly, setFreeOnly] = useState(false);
  const [vibe, setVibe] = useState("Any vibe");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState("wall");
  const [events, setEvents] = useState([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function searchEvents(event) {
    event.preventDefault();
    setBusy(true); setError(""); setSearched(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("discover-events", { body: { city: city.trim(), state: state.trim(), country: country.trim(), when, category: category || VIBE_CATEGORIES[vibe] || "", freeOnly, page: 0 } });
      if (invokeError || data?.error) throw new Error(data?.error || invokeError?.message || "We couldn’t load events right now. Please try again shortly.");
      setEvents(data?.events || []);
    } catch (err) {
      const { data: memberEvents, error: memberError } = await supabase.from("community_events").select("id,title,description,category,starts_at,venue_name,city,status").eq("status", "published").ilike("city", city.trim()).gte("starts_at", new Date().toISOString()).order("starts_at", { ascending: true }).limit(30);
      if (memberError) {
        setError("Public event listings are unavailable right now. Sign in to browse member hosted events, or try public listings again later.");
        setEvents([]);
      } else {
        setEvents((memberEvents || []).map((item) => ({ ...item, id: `community:${item.id}`, source: "NearNest members", event_url: null, ticket_url: null, price_label: "Free to join" })));
        setError(err?.message || "Public listings are temporarily unavailable. Showing upcoming NearNest member events instead.");
      }
    } finally { setBusy(false); setFiltersOpen(false); }
  }

  return <section className="public-discovery-results" aria-label="Discover events">
    <header className="discover-hero">
      <div><div className="public-kicker">YOUR CITY, YOUR PLANS</div><h1>What&apos;s on in <em>{city || "your city"}</em></h1><p>Find live events, good people, and your next reason to get out.</p></div>
      <button type="button" className="discover-refine-button" onClick={() => setFiltersOpen(true)}><SlidersHorizontal size={17}/> Refine <span>{[category, freeOnly && "Free", vibe !== "Any vibe" && vibe].filter(Boolean).length || ""}</span></button>
    </header>
    <form className="discover-search-form" onSubmit={searchEvents}>
      <label><span>City</span><input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ahmedabad" required minLength={2}/></label>
      <label><span>State</span><input value={state} onChange={(e) => setState(e.target.value)} placeholder="e.g. Gujarat"/></label>
      <label><span>Country</span><input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="India" required minLength={2}/></label>
      <label><span>When</span><select value={when} onChange={(e) => setWhen(e.target.value)}><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="this_weekend">This weekend</option><option value="this_week">This week</option><option value="this_month">This month</option><option value="next_month">Next month</option></select></label>
      <label><span>Category</span><select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map(([value, label]) => <option value={value} key={value || "all"}>{label}</option>)}</select></label>
      <label className="discover-free-toggle"><input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)}/> Free events only</label>
      <button className="discover-search-button" type="submit" disabled={busy}><Search size={17}/>{busy ? "Finding events…" : "Find events"}</button>
    </form>

    <div className="discover-toolbar public-discovery-toolbar"><div><span className="public-kicker">LIVE EVENTS · {city.toUpperCase()}</span><p>{searched ? `${events.length} events found` : "Find something worth leaving home for"}</p></div><div className="public-view-switch" aria-label="Event layout"><button type="button" aria-pressed={view === "lineup"} className={view === "lineup" ? "active" : ""} onClick={() => setView("lineup")}><CalendarDays size={15}/>Lineup</button><button type="button" aria-pressed={view === "wall"} className={view === "wall" ? "active" : ""} onClick={() => setView("wall")}>▦ Wall</button></div></div>
    {error && <div className="public-discovery-error" role="alert"><AlertCircle size={18}/><span>{error}</span></div>}
    {events.length ? <div className={`public-discovery-grid ${view === "lineup" ? "lineup" : ""}`}>{events.map((item) => <article className="public-discovery-card" key={item.id}><div className="public-discovery-image">{item.image_url ? <img src={item.image_url} alt="" loading="lazy"/> : <div className="public-discovery-image-fallback"><CalendarDays size={28}/><span>{item.category || "Local event"}</span></div>}{item.price_label && <span className="public-discovery-price">{item.price_label}</span>}</div><div className="public-discovery-card-body"><span className="public-discovery-source">{item.source === "NearNest members" ? "NEARNEST MEMBER EVENT" : item.category || "LOCAL EVENT"}</span><div className="public-discovery-meta"><Clock3 size={14}/>{formatEventDate(item.starts_at)}</div><h2>{item.title}</h2><p><MapPin size={14}/>{[item.venue_name, item.city].filter(Boolean).join(" · ")}</p>{item.event_url ? <a className="public-discovery-details" href={item.event_url} target="_blank" rel="noreferrer">Event details <span>↗</span></a> : <a className="public-discovery-details" href="/auth?mode=signup">Join NearNest to RSVP <span>↗</span></a>}{item.ticket_url && <a className="public-discovery-ticket" href={item.ticket_url} target="_blank" rel="noreferrer"><Ticket size={14}/>Tickets</a>}</div></article>)}</div> : <div className="public-discovery-empty"><div className="public-empty-mark"><CalendarDays size={23}/></div><div><h2>{busy ? "Looking for something good…" : searched && !error ? "No matches this time." : "Your next plan starts here."}</h2><p>{busy ? "Checking current listings from event partners." : searched && !error ? "Try a wider date range, another category, or a nearby city." : "Choose your filters and search current public events, from workshops and live music to festivals."}</p></div></div>}
    <p className="public-discovery-note">Event details and ticket availability are provided by external organizers. Confirm details with the event host before attending.</p>
    {filtersOpen && <div className="refine-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setFiltersOpen(false); }}><aside className="refine-drawer" role="dialog" aria-modal="true" aria-label="Refine event results"><header><h2>Refine</h2><button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)}><X size={19}/></button></header><div className="refine-section"><h3>Vibe</h3><div className="refine-chips">{VIBES.map((item) => <button key={item} type="button" aria-pressed={vibe === item} className={vibe === item ? "selected" : ""} onClick={() => setVibe(item)}>{item}</button>)}</div></div><div className="refine-section"><h3>Price</h3><label className="refine-check"><input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)}/> Free entry only</label></div><div className="refine-section"><h3>Dates</h3><select value={when} onChange={(e) => setWhen(e.target.value)}><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="this_weekend">This weekend</option><option value="this_week">This week</option><option value="this_month">This month</option><option value="next_month">Next month</option></select></div><div className="refine-section"><h3>Category</h3><select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map(([value, label]) => <option value={value} key={value || "all"}>{label}</option>)}</select></div><footer><button type="button" className="secondary-button" onClick={() => { setCategory(""); setFreeOnly(false); setVibe("Any vibe"); setWhen("this_weekend"); }}>Clear all</button><button type="button" className="discover-search-button" onClick={searchEvents} disabled={busy}>{busy ? "Finding…" : "Show results"}</button></footer></aside></div>}
  </section>;
}
