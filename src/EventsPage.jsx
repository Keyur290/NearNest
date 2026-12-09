import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CalendarDays, Check, Clock3, MapPin, Plus, RefreshCw, Search, Users, X } from "lucide-react";
import { supabase } from "./lib/supabase";

const CATEGORIES = ["Coffee & food", "Outdoors", "Arts & culture", "Books & study", "Fitness", "Games", "Volunteering", "Other"];

function localDateInput(offsetHours = 24) {
  const date = new Date(Date.now() + offsetHours * 60 * 60 * 1000);
  date.setMinutes(0, 0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function formatEventDate(value) {
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export default function EventsPage({ session, profile }) {
  const [events, setEvents] = useState([]);
  const [rsvps, setRsvps] = useState(new Set());
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [showComposer, setShowComposer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [draft, setDraft] = useState({ title: "", category: CATEGORIES[0], starts_at: localDateInput(), venue_name: "", city: profile?.city || "", neighbourhood: profile?.neighbourhood || "", description: "" });
  const [publicEvents, setPublicEvents] = useState([]);
  const [publicCity, setPublicCity] = useState(profile?.city || "");
  const [publicState, setPublicState] = useState("");
  const [publicCountry, setPublicCountry] = useState("India");
  const [publicWhen, setPublicWhen] = useState("this_weekend");
  const [publicCategory, setPublicCategory] = useState("");
  const [publicFreeOnly, setPublicFreeOnly] = useState(false);
  const [publicBusy, setPublicBusy] = useState(false);
  const [publicError, setPublicError] = useState("");
  const [publicSearched, setPublicSearched] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const composerRef = useRef(null);

  useEffect(() => {
    if (!showComposer) return;
    const frame = window.requestAnimationFrame(() => composerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    return () => window.cancelAnimationFrame(frame);
  }, [showComposer]);

  function openComposer() {
    setFormError("");
    setShowComposer(true);
  }

  const loadEvents = useCallback(async () => {
    setBusy(true);
    setError("");
    const [eventResult, rsvpResult] = await Promise.all([
      supabase.from("community_events").select("id,creator_id,title,description,category,starts_at,venue_name,city,neighbourhood,status,created_at").eq("status", "published").gte("starts_at", new Date(Date.now() - 60 * 60 * 1000).toISOString()).order("starts_at", { ascending: true }).limit(100),
      supabase.from("community_event_attendees").select("event_id").eq("user_id", session.user.id),
    ]);
    if (eventResult.error || rsvpResult.error) {
      setError((eventResult.error || rsvpResult.error).message);
      setEvents([]);
      setRsvps(new Set());
    } else {
      setEvents(eventResult.data || []);
      setRsvps(new Set((rsvpResult.data || []).map((row) => row.event_id)));
    }
    setBusy(false);
  }, [session.user.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadEvents(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadEvents]);

  useEffect(() => {
    const initialClock = window.setTimeout(() => setCurrentTime(Date.now()), 0);
    const clock = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
    return () => {
      window.clearTimeout(initialClock);
      window.clearInterval(clock);
    };
  }, []);

  async function searchPublicEvents(event) {
    event?.preventDefault?.();
    setPublicBusy(true);
    setPublicError("");
    setPublicSearched(true);
    const { data, error: invokeError } = await supabase.functions.invoke("discover-events", {
      body: { city: publicCity.trim(), state: publicState.trim(), country: publicCountry.trim(), when: publicWhen, category: publicCategory, freeOnly: publicFreeOnly, page: 0 },
    });
    setPublicBusy(false);
    if (invokeError || data?.error) {
      const { data: localEvents, error: localError } = await supabase.from("community_events")
        .select("id,title,description,category,starts_at,venue_name,city,status")
        .eq("status", "published").ilike("city", publicCity.trim())
        .gte("starts_at", new Date().toISOString()).order("starts_at", { ascending: true }).limit(30);
      if (localError) {
        setPublicError(`Public listings are unavailable (${invokeError?.message || data?.error || "provider error"}). ${localError.message}`);
        setPublicEvents([]);
      } else {
        setPublicEvents((localEvents || []).map((item) => ({ ...item, id: `community:${item.id}`, source: "NearNest members", event_url: "#community-events", ticket_url: null, image_url: null, price_label: "Free to join" })));
        setPublicError("Public event listings are temporarily unavailable. Showing upcoming NearNest member events instead.");
      }
      return;
    }
    setPublicEvents(data?.events || []);
  }

  const visibleEvents = useMemo(() => {
    const term = query.trim().toLowerCase();
    const interests = (profile?.interests || []).map((value) => String(value).toLowerCase());
    return events
      .filter((event) => category === "All" || event.category === category)
      .filter((event) => !term || `${event.title} ${event.description} ${event.category} ${event.venue_name} ${event.city} ${event.neighbourhood || ""}`.toLowerCase().includes(term))
      .map((event) => ({ ...event, isForYou: interests.some((interest) => interest.length > 2 && `${event.category} ${event.title} ${event.description}`.toLowerCase().includes(interest)) }))
      .sort((a, b) => Number(b.isForYou) - Number(a.isForYou) || new Date(a.starts_at) - new Date(b.starts_at));
  }, [events, category, query, profile?.interests]);

  const hostedEvents = useMemo(
    () => events.filter((event) => event.creator_id === session.user.id),
    [events, session.user.id]
  );
  const upcomingHosted = useMemo(
    () => hostedEvents.filter((event) => new Date(event.starts_at).getTime() > currentTime),
    [hostedEvents, currentTime]
  );

  async function createEvent(event) {
    event.preventDefault();
    setFormError("");
    if (new Date(draft.starts_at).getTime() <= Date.now()) {
      setFormError("Choose a date and time in the future.");
      return;
    }
    setSaving(true);
    const { error: insertError } = await supabase.from("community_events").insert({
      creator_id: session.user.id,
      title: draft.title.trim(),
      description: draft.description.trim(),
      category: draft.category,
      starts_at: new Date(draft.starts_at).toISOString(),
      venue_name: draft.venue_name.trim(),
      city: (draft.city || profile?.city || "").trim(),
      neighbourhood: (draft.neighbourhood || profile?.neighbourhood || "").trim() || null,
    });
    setSaving(false);
    if (insertError) {
      setFormError(insertError.message);
      return;
    }
    setDraft({ title: "", category: CATEGORIES[0], starts_at: localDateInput(), venue_name: "", city: profile?.city || "", neighbourhood: profile?.neighbourhood || "", description: "" });
    setShowComposer(false);
    await loadEvents();
  }

  async function toggleRsvp(item) {
    setError("");
    const alreadyGoing = rsvps.has(item.id);
    const result = alreadyGoing
      ? await supabase.from("community_event_attendees").delete().eq("event_id", item.id).eq("user_id", session.user.id)
      : await supabase.from("community_event_attendees").insert({ event_id: item.id, user_id: session.user.id });
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setRsvps((previous) => {
      const next = new Set(previous);
      if (alreadyGoing) next.delete(item.id); else next.add(item.id);
      return next;
    });
  }

  async function cancelEvent(item) {
    if (!window.confirm(`Cancel “${item.title}”? Neighbours will no longer see it as an upcoming activity.`)) return;
    const { error: updateError } = await supabase.from("community_events").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", item.id).eq("creator_id", session.user.id);
    if (updateError) setError(updateError.message);
    else await loadEvents();
  }

  return (
    <section className="events-page" id="community-events">
      <div className="events-hero">
        <div className="events-hero-copy">
          <div className="eyebrow">Find your next event</div>
          <h1>Find your next <em>good thing.</em></h1>
          <p>Discover member hosted events, meet people with shared interests, or publish a plan of your own.</p>
        </div>
        <button className="primary-button" type="button" onClick={() => showComposer ? setShowComposer(false) : openComposer()}>
          {showComposer ? <X size={17} /> : <Plus size={17} />} {showComposer ? "Close" : "Host an activity"}
        </button>
      </div>

      {session.user.user_metadata?.account_type === "organizer" && (
        <section className="host-dashboard" aria-labelledby="host-dashboard-title">
          <div className="host-dashboard-heading">
            <div><div className="eyebrow">Organizer workspace</div><h2 id="host-dashboard-title">Your host dashboard</h2><p>Manage your upcoming events and see what you’ve joined.</p></div>
            <button type="button" className="primary-button" onClick={openComposer}><Plus size={16}/> Create an event</button>
          </div>
          <div className="host-dashboard-stats">
            <article><span>UPCOMING PLANS</span><strong>{busy ? "—" : upcomingHosted.length}</strong><small>Created by you</small></article>
            <article><span>PLANS YOU JOINED</span><strong>{busy ? "—" : rsvps.size}</strong><small>Your current RSVPs</small></article>
            <article><span>COMMUNITY PLANS</span><strong>{busy ? "—" : events.length}</strong><small>Published near you</small></article>
          </div>
          <div className="host-dashboard-list">
            <div className="host-dashboard-list-heading"><h3>Your upcoming activities</h3><button type="button" className="text-button" onClick={loadEvents} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
            {upcomingHosted.length ? upcomingHosted.map((item) => <article className="host-dashboard-row" key={item.id}><div className="host-dashboard-date"><CalendarDays size={17}/></div><div><strong>{item.title}</strong><span>{formatEventDate(item.starts_at)} · {item.venue_name} · {item.city}</span></div><button type="button" className="text-button event-cancel" onClick={() => cancelEvent(item)}>Cancel</button></article>) : <p className="host-dashboard-empty">{busy ? "Loading your plans…" : "You haven’t published an upcoming activity yet. Start with a small local plan."}</p>}
          </div>
        </section>
      )}

      <section className="public-events-panel" aria-labelledby="public-events-title">
        <div className="public-events-heading">
          <div><div className="eyebrow">Explore public listings</div><h2 id="public-events-title">Big plans, close by.</h2><p>Browse public concerts, workshops, comedy, festivals and more from event partners.</p></div>
          <span className="events-live-label"><span/> Ticket links open with the event provider</span>
        </div>
        <form className="public-event-search" onSubmit={searchPublicEvents}>
          <label>City<input required minLength={2} value={publicCity || profile?.city || ""} onChange={(e) => setPublicCity(e.target.value)} placeholder="e.g. Mumbai" /></label>
          <label>State<input value={publicState} onChange={(e) => setPublicState(e.target.value)} placeholder="e.g. Maharashtra" /></label>
          <label>Country<input required value={publicCountry} onChange={(e) => setPublicCountry(e.target.value)} placeholder="Country" /></label>
          <label>When<select value={publicWhen} onChange={(e) => setPublicWhen(e.target.value)}><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="this_weekend">This weekend</option><option value="this_week">This week</option><option value="this_month">This month</option><option value="next_month">Next month</option></select></label>
          <label>Category<select value={publicCategory} onChange={(e) => setPublicCategory(e.target.value)}><option value="">Any category</option><option value="music">Music & concerts</option><option value="workshops">Workshops</option><option value="sports">Sports</option><option value="arts">Arts & culture</option><option value="comedy">Comedy</option><option value="festivals">Festivals</option><option value="food">Food & drink</option></select></label>
          <label className="public-event-free-filter"><input type="checkbox" checked={publicFreeOnly} onChange={(e) => setPublicFreeOnly(e.target.checked)} /> Free events only</label>
          <button className="primary-button" disabled={publicBusy}>{publicBusy ? "Finding events…" : <><Search size={16}/> Find events</>}</button>
        </form>
        {publicError && <div className="alert-banner" role="alert"><AlertCircle size={17}/><span>{publicError}</span></div>}
        {publicEvents.length > 0 && <div className="public-events-grid">
          {publicEvents.map((item) => <article className="public-event-card" key={item.id}>
            <a className="public-event-image" href={item.event_url || "#community-events"} target={item.event_url ? "_blank" : undefined} rel={item.event_url ? "noreferrer" : undefined} aria-label={`Open ${item.title} event page`}>
              {item.image_url ? <img src={item.image_url} alt="" loading="lazy" /> : <div className="public-event-no-image"><CalendarDays size={30}/><span>{item.category}</span></div>}
              {item.price_label && <span className="public-event-price">{item.price_label}</span>}
            </a>
            <div className="public-event-card-body">
              <span className="public-event-source">{item.source === "NearNest members" ? "NEARNEST MEMBER EVENT" : `PUBLIC EVENT · ${item.source}`}</span>
              <div className="event-meta"><Clock3 size={14}/>{formatEventDate(item.starts_at)}</div>
              <h3>{item.title}</h3>
              {item.description && <p>{item.description}</p>}
              <div className="event-place"><MapPin size={15}/><span>{item.venue_name} · {item.city}</span></div>
              <div className="public-event-actions">{item.event_url ? <a className="secondary-button" href={item.event_url} target="_blank" rel="noreferrer">Event details ↗</a> : <a className="secondary-button" href="#community-events">View member event ↓</a>}{item.ticket_url && <a className="primary-button" href={item.ticket_url} target="_blank" rel="noreferrer">{item.ticket_provider ? `Tickets · ${item.ticket_provider}` : "Tickets"} ↗</a>}</div>
            </div>
          </article>)}
        </div>}
        {!publicEvents.length && !publicBusy && !publicError && <p className="public-events-hint">{publicSearched ? "No public events matched these filters. Try a wider date range or category." : "Search a city for current public events. NearNest community plans stay below."}</p>}
      </section>

      {showComposer && (
        <form className="activity-composer" ref={composerRef} onSubmit={createEvent}>
          <div className="composer-heading"><div><div className="eyebrow">Bring people together</div><h2>Create an event</h2><p>Publish an event for members to discover and RSVP to.</p></div></div>
          {formError && <div className="alert-banner" role="alert"><AlertCircle size={17}/><span>{formError}</span></div>}
          <div className="activity-form-grid">
            <label>Activity name<input required minLength={4} maxLength={100} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="A relaxed Saturday photo walk" /></label>
            <label>Interest<select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>{CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Date and time<input required type="datetime-local" value={draft.starts_at} onChange={(e) => setDraft({ ...draft, starts_at: e.target.value })} /></label>
            <label>Meeting place<input required maxLength={120} value={draft.venue_name} onChange={(e) => setDraft({ ...draft, venue_name: e.target.value })} placeholder="Public venue or meeting point" /></label>
            <label>City<input required maxLength={80} value={draft.city || profile?.city || ""} onChange={(e) => setDraft({ ...draft, city: e.target.value })} placeholder="Your city" /></label>
            <label className="activity-description">What’s the plan?<textarea maxLength={1200} rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="Set expectations, who can join, and anything people should bring." /></label>
          </div>
          <div className="activity-form-actions"><span>Visible to signed-in NearNest members. Share a public meeting point.</span><button className="primary-button publish-event-button" type="submit" disabled={saving}>{saving ? "Publishing…" : "Publish event"}</button></div>
        </form>
      )}

      <div className="events-tools">
        <div className="events-search"><Search size={18}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search activities, interests, or places" aria-label="Search activities"/></div>
        <button type="button" className="secondary-button" onClick={loadEvents} disabled={busy}><RefreshCw size={15}/> Refresh</button>
      </div>
      <div className="events-category-row" role="group" aria-label="Filter activities by interest">
        {["All", ...CATEGORIES].map((item) => <button key={item} type="button" className={`filter-chip ${category === item ? "active" : ""}`} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}
      </div>

      {error && <div className="alert-banner" role="alert"><AlertCircle size={18}/><span>{error}</span></div>}
      <div className="events-section-heading"><div><div className="eyebrow">Member hosted events</div><h2>{visibleEvents.length ? `${visibleEvents.length} upcoming ${visibleEvents.length === 1 ? "event" : "events"}` : "What's happening near you"}</h2></div><span className="events-live-label"><span/> Community hosted</span></div>
      {busy && events.length === 0 ? <div className="empty-card"><RefreshCw size={25}/><h3>Loading local activities</h3></div> : visibleEvents.length ? (
        <div className="events-grid">
          {visibleEvents.map((item) => (
            <article className="event-card" key={item.id}>
              <div className={`event-art event-art-${CATEGORIES.indexOf(item.category) % 4}`}><span className="event-art-date">{new Date(item.starts_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span><CalendarDays size={35}/><span className="event-art-category">{item.category}</span></div>
              <div className="event-card-body">
                <div className="event-meta"><Clock3 size={14}/>{formatEventDate(item.starts_at)}{item.isForYou && <span className="event-match-badge">For your interests</span>}</div>
                <h3>{item.title}</h3>
                {item.description && <p>{item.description}</p>}
                <div className="event-place"><MapPin size={15}/><span>{item.venue_name} · {item.city}</span></div>
                <div className="event-card-actions"><button type="button" className={rsvps.has(item.id) ? "secondary-button going-button" : "primary-button"} onClick={() => toggleRsvp(item)}>{rsvps.has(item.id) ? <><Check size={16}/> You’re going</> : <><Users size={16}/> I’m interested</>}</button>{item.creator_id === session.user.id && <button type="button" className="text-button event-cancel" onClick={() => cancelEvent(item)}>Cancel activity</button>}</div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="events-empty"><div className="events-empty-icon"><CalendarDays size={26}/></div><div className="eyebrow">A fresh start</div><h3>{events.length ? "No events match that search" : "Start with your first event"}</h3><p>{events.length ? "Try another category or search term." : "Create a concert, workshop, meetup, or any plan you’d like to share."}</p>{events.length ? <button className="secondary-button" onClick={() => { setQuery(""); setCategory("All"); }}>Clear filters</button> : <button type="button" className="primary-button host-first-event-button" onClick={openComposer}><Plus size={16}/> Host the first event</button>}</div>
      )}
      <p className="events-footnote">NearNest activities are created by members. Meet in public places and use your own judgement before joining.</p>
    </section>
  );
}
