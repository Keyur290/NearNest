const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "private, max-age=300" },
});

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);

  const apiKey = Deno.env.get("ALLEVENTS_API_KEY");
  if (!apiKey) return json({ error: "Public event search is not configured yet. NearNest member-hosted activities remain available." }, 503);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }

  const city = typeof body.city === "string" ? body.city.trim().slice(0, 80) : "";
  const country = typeof body.country === "string" ? body.country.trim().slice(0, 80) : "";
  const state = typeof body.state === "string" ? body.state.trim().slice(0, 80) : "";
  const page = Number.isInteger(body.page) ? Math.max(0, Math.min(99, Number(body.page))) : 0;
  const whenOptions = new Set(["today", "tomorrow", "this_weekend", "this_week", "next_week", "this_month", "next_month"]);
  const categoryOptions = new Set(["music", "workshops", "sports", "arts", "comedy", "food", "nightlife", "festivals"]);
  const when = typeof body.when === "string" && whenOptions.has(body.when) ? body.when : "this_month";
  const category = typeof body.category === "string" && categoryOptions.has(body.category) ? body.category : "";
  const freeOnly = body.freeOnly === true;
  if (city.length < 2 || country.length < 2) return json({ error: "Enter a city and country to search public events." }, 400);

  const params = new URLSearchParams({ city, country, when, sort: "date", reqRows: "10", page: String(page), shortDesc: "1" });
  if (state) params.set("state", state);
  if (category) params.set("category", category);
  if (freeOnly) params.set("price", "free");

  try {
    const response = await fetch(`https://developer.allevents.in/v1/events/list_es?${params}`, {
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
    });
    const payload = await response.json();
    if (!response.ok) return json({ error: payload?.message || "The public events provider is temporarily unavailable." }, response.status === 429 ? 429 : 502);
    if (payload?.error && payload.error !== 0) return json({ error: payload?.message || "No public event results were returned." });

    const events = (Array.isArray(payload?.data) ? payload.data : []).map((event: any) => ({
      id: `allevents:${String(event.event_id || "")}`,
      source: "AllEvents",
      title: String(event.eventname || "Event"),
      starts_at: event.start_at || (event.start_ts ? new Date(Number(event.start_ts) * 1000).toISOString() : null),
      venue_name: event.venue?.name || "Venue to be confirmed",
      city: event.venue?.city || city,
      country: event.venue?.country || country,
      category: Array.isArray(event.categories) ? event.categories[0] || "Events" : "Events",
      description: event.description?.short || "",
      image_url: event.thumb_url || event.banner_url || null,
      event_url: event.event_url || null,
      ticket_url: event.tickets?.ticket_url || event.event_url || null,
      ticket_provider: event.tickets?.provider || null,
      price_label: event.price?.label || (event.price?.is_free ? "Free" : null),
      is_free: event.price?.is_free ?? null,
    })).filter((event: any) => event.id !== "allevents:" && event.starts_at && event.event_url);

    return json({ events, page, hasMore: events.length === 10 });
  } catch {
    return json({ error: "Could not reach the public events provider. Try again shortly." }, 502);
  }
});
