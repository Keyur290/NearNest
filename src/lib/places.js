export const OSM_ATTRIBUTION = 'Map data © OpenStreetMap contributors (ODbL)';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';

export const PLACE_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'food', label: 'Cafes & Food' },
  { id: 'outdoors', label: 'Parks & Outdoors' },
  { id: 'culture', label: 'Culture & Study' },
  { id: 'essentials', label: 'Community & Essentials' },
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.nchc.org.tw/api/interpreter',
];

const geocodeCache = new Map();
const placesCache = new Map();
let lastNominatimRequestAt = 0;

const GEOCODE_TTL_MS = 5 * 60 * 1000;
const PLACES_TTL_MS = 3 * 60 * 1000;

export function isValidCoord(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

export function kmBetween(aLat, aLon, bLat, bLon) {
  const rad = (n) => (n * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLon = rad(bLon - aLon);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function formatDistance(km, unit = 'km') {
  if (typeof km !== 'number' || !Number.isFinite(km)) return '';
  if (unit === 'mi') {
    const miles = km * 0.621371;
    return `${miles.toFixed(1)} mi`;
  }
  return `${km.toFixed(1)} km`;
}

export function categorizeOsmTag(rawType) {
  const t = String(rawType || '').toLowerCase();
  if (/cafe|restaurant|bakery|pub|bar|fast_food|ice_cream|biergarten|food_court|tea/.test(t)) {
    return 'food';
  }
  if (/park|garden|playground|nature|pitch|sports_centre|viewpoint|picnic|dog_park/.test(t)) {
    return 'outdoors';
  }
  if (/library|museum|gallery|theatre|cinema|arts_centre|community_centre|social_centre|book/.test(t)) {
    return 'culture';
  }
  return 'essentials';
}

export function placeVisualMeta(categoryGroup) {
  switch (categoryGroup) {
    case 'food':
      return { icon: '☕', color: '#F2E5D7' };
    case 'outdoors':
      return { icon: '🌳', color: '#DCECD9' };
    case 'culture':
      return { icon: '📚', color: '#E3DFF5' };
    default:
      return { icon: '📍', color: '#E5E8F4' };
  }
}

export function buildOsmMapUrl(lat, lon) {
  if (!isValidCoord(lat, lon)) return null;
  const latStr = lat.toFixed(6);
  const lonStr = lon.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${latStr}&mlon=${lonStr}#map=17/${latStr}/${lonStr}`;
}

function linkAbortSignals(outerSignal, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);

  const onOuterAbort = () => {
    controller.abort(outerSignal?.reason || new Error('Cancelled'));
  };

  if (outerSignal) {
    if (outerSignal.aborted) {
      onOuterAbort();
    } else {
      outerSignal.addEventListener('abort', onOuterAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener('abort', onOuterAbort);
    },
  };
}

function cleanText(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  let cleaned = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 32 && code !== 127) cleaned += value[i];
  }
  return cleaned.trim() || fallback;
}

/**
 * Geocode a user-entered city, neighbourhood, or landmark using Nominatim.
 * Respects Nominatim's 1 req/sec policy with an in-memory cache and cooldown.
 * @param {string} rawQuery
 * @param {{ signal?: AbortSignal, userAgent?: string }} [options]
 */
export async function geocodeLocation(rawQuery, { signal, userAgent } = {}) {
  const query = cleanText(rawQuery);
  if (!query) {
    throw new Error('Enter a city, neighbourhood, or landmark first.');
  }
  if (query.length < 2) {
    throw new Error('Enter at least 2 characters to search a location.');
  }

  const cacheKey = query.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < GEOCODE_TTL_MS) {
    return cached.value;
  }

  const elapsed = Date.now() - lastNominatimRequestAt;
  if (elapsed < 1100) {
    await new Promise((resolve) => setTimeout(resolve, 1100 - elapsed));
  }
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  lastNominatimRequestAt = Date.now();
  const headers = { Accept: 'application/json' };
  if (userAgent) headers['User-Agent'] = userAgent;

  const { signal: reqSignal, cleanup } = linkAbortSignals(signal, 12000);
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`,
      { headers, signal: reqSignal }
    );
    if (response.status === 429) {
      throw new Error('Location search is temporarily busy. Please wait a few seconds and try again.');
    }
    if (!response.ok) {
      throw new Error(`Location search returned HTTP ${response.status}. Please try again.`);
    }
    const results = await response.json();
    if (!Array.isArray(results) || !results.length) {
      throw new Error(`Could not find "${query}". Try a city, postal area, or neighbourhood name.`);
    }

    const first = results[0];
    const lat = Number(first.lat);
    const lon = Number(first.lon);
    if (!isValidCoord(lat, lon)) {
      throw new Error('Location search returned invalid coordinates. Try a more specific place name.');
    }

    const displayName = cleanText(first.display_name, query);
    const label = displayName.split(',').slice(0, 2).map((s) => s.trim()).filter(Boolean).join(', ') || query;
    const value = { lat, lon, label };
    geocodeCache.set(cacheKey, { ts: Date.now(), value });
    return value;
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (signal?.aborted) throw err;
      throw new Error('Location search timed out. Check your connection and try again.', { cause: err });
    }
    throw err;
  } finally {
    cleanup();
  }
}

/**
 * Fetch mapped nearby places around valid coordinates using sequential Overpass mirrors.
 * @param {number} lat
 * @param {number} lon
 * @param {{ signal?: AbortSignal, radiusMeters?: number, userAgent?: string }} [options]
 */
export async function fetchNearbyPlaces(lat, lon, { signal, radiusMeters = 4000, userAgent } = {}) {
  if (!isValidCoord(lat, lon)) {
    throw new Error('Invalid coordinates provided for nearby search.');
  }

  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)},${radiusMeters}`;
  const cached = placesCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < PLACES_TTL_MS) {
    return cached.value;
  }

  const query = `[out:json][timeout:20];(node(around:${radiusMeters},${lat},${lon})[name][amenity];way(around:${radiusMeters},${lat},${lon})[name][amenity];node(around:${radiusMeters},${lat},${lon})[name][leisure];way(around:${radiusMeters},${lat},${lon})[name][leisure];node(around:${radiusMeters},${lat},${lon})[name][tourism];way(around:${radiusMeters},${lat},${lon})[name][tourism];);out center 80;`;

  const headers = { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' };
  if (userAgent) headers['User-Agent'] = userAgent;

  let lastMessage = 'Map service is busy. Please retry shortly.';
  let payload = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const { signal: reqSignal, cleanup } = linkAbortSignals(signal, 16000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: `data=${encodeURIComponent(query)}`,
        signal: reqSignal,
      });

      if (response.status === 429) {
        lastMessage = 'Public map server is rate-limited right now';
        continue;
      }
      if (!response.ok) {
        lastMessage = `Map service returned HTTP ${response.status}`;
        continue;
      }

      const json = await response.json();
      if (json && Array.isArray(json.elements)) {
        payload = json;
        break;
      }
      lastMessage = 'Map service returned an unexpected response';
    } catch (err) {
      if (err?.name === 'AbortError' && signal?.aborted) {
        cleanup();
        throw err;
      }
      lastMessage =
        err?.name === 'AbortError'
          ? 'Map service timed out'
          : err?.message || 'Network error reaching map service';
    } finally {
      cleanup();
    }
  }

  if (!payload) {
    throw new Error(`${lastMessage}. Public OpenStreetMap servers can be busy; please try again shortly.`);
  }

  const seenIds = new Set();
  const normalized = [];

  for (const el of payload.elements) {
    const pLat = Number(el?.lat ?? el?.center?.lat);
    const pLon = Number(el?.lon ?? el?.center?.lon);
    if (!isValidCoord(pLat, pLon)) continue;

    const tags = el?.tags || {};
    const name = cleanText(tags.name);
    if (!name) continue;

    const id = `osm-${el.type}-${el.id}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const rawType = cleanText(tags.amenity || tags.leisure || tags.tourism, 'place');
    const categoryGroup = categorizeOsmTag(rawType);
    const visual = placeVisualMeta(categoryGroup);
    const distanceKm = kmBetween(lat, lon, pLat, pLon);

    normalized.push({
      id,
      name,
      rawType: rawType.replaceAll('_', ' '),
      categoryGroup,
      distanceKm,
      lat: pLat,
      lon: pLon,
      icon: visual.icon,
      color: visual.color,
    });
  }

  normalized.sort((a, b) => a.distanceKm - b.distanceKm);
  const sliced = normalized.slice(0, 60);
  placesCache.set(cacheKey, { ts: Date.now(), value: sliced });
  return sliced;
}
