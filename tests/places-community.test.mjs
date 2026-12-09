import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOsmMapUrl,
  categorizeOsmTag,
  fetchNearbyPlaces,
  formatDistance,
  geocodeLocation,
  isValidCoord,
  kmBetween,
} from '../src/lib/places.js';
import {
  SAVED_PLACES_LIMIT,
  getLocationVisibility,
  getSavedPlaces,
  isNeighbourhoodMatch,
  toggleSavedPlaceList,
} from '../src/lib/community.js';

test('coordinate validation and distance helpers', () => {
  assert.equal(isValidCoord(51.5074, -0.1278), true);
  assert.equal(isValidCoord(91, 0), false);
  assert.equal(isValidCoord(0, -181), false);
  assert.equal(isValidCoord(NaN, 10), false);

  const km = kmBetween(51.5074, -0.1278, 51.5155, -0.1419);
  assert.ok(km > 1.0 && km < 1.5);
  assert.equal(formatDistance(1.26), '1.3 km');
  assert.equal(formatDistance(1.0, 'mi'), '0.6 mi');

  assert.equal(categorizeOsmTag('cafe'), 'food');
  assert.equal(categorizeOsmTag('park'), 'outdoors');
  assert.equal(categorizeOsmTag('library'), 'culture');
  assert.equal(categorizeOsmTag('pharmacy'), 'essentials');

  assert.equal(
    buildOsmMapUrl(51.5, -0.12),
    'https://www.openstreetmap.org/?mlat=51.500000&mlon=-0.120000#map=17/51.500000/-0.120000'
  );
  assert.equal(buildOsmMapUrl(999, 0), null);
});

test('geocodeLocation caches valid results and handles 429 / empty responses', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = async (url) => {
    calls += 1;
    if (String(url).includes('BusyTown')) {
      return new Response('Too many requests', { status: 429 });
    }
    if (String(url).includes('NowhereLand')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    return new Response(
      JSON.stringify([{ lat: '43.6532', lon: '-79.3832', display_name: 'Toronto, Ontario, Canada' }]),
      { status: 200 }
    );
  };

  try {
    const first = await geocodeLocation('Toronto');
    assert.deepEqual(first, { lat: 43.6532, lon: -79.3832, label: 'Toronto, Ontario' });
    const cached = await geocodeLocation('toronto');
    assert.deepEqual(cached, first);
    assert.equal(calls, 1);

    await assert.rejects(() => geocodeLocation('BusyTown'), /temporarily busy/i);
    await assert.rejects(() => geocodeLocation('NowhereLand'), /Could not find/);
    await assert.rejects(() => geocodeLocation(' '), /Enter a city/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchNearbyPlaces falls back across Overpass mirrors, deduplicates, and sorts', async () => {
  const originalFetch = globalThis.fetch;
  const hitUrls = [];

  globalThis.fetch = async (url) => {
    hitUrls.push(String(url));
    if (String(url).includes('overpass-api.de')) {
      return new Response('Gateway timeout', { status: 504 });
    }
    return new Response(
      JSON.stringify({
        elements: [
          { type: 'node', id: 1, lat: 43.66, lon: -79.39, tags: { name: 'Far Park', leisure: 'park' } },
          { type: 'node', id: 2, lat: 43.6535, lon: -79.3835, tags: { name: 'Near Cafe', amenity: 'cafe' } },
          { type: 'node', id: 2, lat: 43.6535, lon: -79.3835, tags: { name: 'Near Cafe', amenity: 'cafe' } },
          { type: 'node', id: 3, lat: 43.654, lon: -79.384, tags: { amenity: 'bench' } },
          { type: 'node', id: 4, lat: 999, lon: 0, tags: { name: 'Invalid Coord', amenity: 'cafe' } },
        ],
      }),
      { status: 200 }
    );
  };

  try {
    const places = await fetchNearbyPlaces(43.6532, -79.3832);
    assert.equal(hitUrls.length, 2);
    assert.equal(places.length, 2);
    assert.equal(places[0].name, 'Near Cafe');
    assert.equal(places[0].categoryGroup, 'food');
    assert.equal(places[1].name, 'Far Park');
    assert.equal(places[1].categoryGroup, 'outdoors');
    assert.ok(places[0].distanceKm < places[1].distanceKm);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('community privacy and saved places helpers enforce visibility and limits', () => {
  assert.equal(
    getLocationVisibility({ settings: { location_visibility: 'neighbourhood' } }),
    'neighbourhood'
  );
  assert.equal(getLocationVisibility({ location_sharing: true }), 'neighbourhood');
  assert.equal(getLocationVisibility({}), 'none');

  assert.equal(
    isNeighbourhoodMatch({ city: 'Toronto', settings: { location_visibility: 'neighbourhood' } }, 'toronto'),
    true
  );
  assert.equal(
    isNeighbourhoodMatch({ city: 'Toronto', settings: { location_visibility: 'none' } }, 'Toronto'),
    false
  );

  let list = [];
  for (let i = 0; i < SAVED_PLACES_LIMIT + 5; i += 1) {
    list = toggleSavedPlaceList(list, {
      id: `osm-node-${i}`,
      name: `Place ${i}`,
      rawType: 'cafe',
      categoryGroup: 'food',
      lat: 43.65,
      lon: -79.38,
    });
  }
  assert.equal(list.length, SAVED_PLACES_LIMIT);
  const hydrated = getSavedPlaces({ settings: { saved_places: list } });
  assert.equal(hydrated.length, SAVED_PLACES_LIMIT);
  const removed = toggleSavedPlaceList(hydrated, hydrated[0]);
  assert.equal(removed.length, SAVED_PLACES_LIMIT - 1);
});
