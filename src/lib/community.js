import { isValidCoord, placeVisualMeta } from './places.js';

export const SAVED_PLACES_LIMIT = 50;

export function getLocationVisibility(profile) {
  const fromSettings = profile?.settings?.location_visibility;
  if (fromSettings === 'none' || fromSettings === 'neighbourhood' || fromSettings === 'precise') {
    return fromSettings;
  }
  const legacy = profile?.location_visibility;
  if (legacy === 'none' || legacy === 'neighbourhood' || legacy === 'precise') {
    return legacy;
  }
  return profile?.location_sharing ? 'neighbourhood' : 'none';
}

export function getSavedPlaces(profile) {
  const list = profile?.settings?.saved_places;
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
    .slice(0, SAVED_PLACES_LIMIT)
    .map((item) => {
      const categoryGroup = item.categoryGroup || 'essentials';
      const visual = placeVisualMeta(categoryGroup);
      return {
        id: item.id,
        name: item.name,
        rawType: item.rawType || item.category || 'place',
        categoryGroup,
        lat: isValidCoord(Number(item.lat), Number(item.lon)) ? Number(item.lat) : null,
        lon: isValidCoord(Number(item.lat), Number(item.lon)) ? Number(item.lon) : null,
        distanceKm: typeof item.distanceKm === 'number' ? item.distanceKm : null,
        icon: visual.icon,
        color: visual.color,
      };
    });
}

export function toggleSavedPlaceList(currentList, place) {
  const exists = currentList.some((p) => p.id === place.id);
  if (exists) {
    return currentList.filter((p) => p.id !== place.id);
  }
  const compact = {
    id: String(place.id),
    name: String(place.name || 'Saved place').slice(0, 120),
    rawType: String(place.rawType || 'place').slice(0, 60),
    categoryGroup: place.categoryGroup || 'essentials',
    lat: isValidCoord(place.lat, place.lon) ? place.lat : null,
    lon: isValidCoord(place.lat, place.lon) ? place.lon : null,
  };
  return [compact, ...currentList].slice(0, SAVED_PLACES_LIMIT);
}

export function isNeighbourhoodMatch(person, viewerCity) {
  const visibility = getLocationVisibility(person);
  if (visibility !== 'neighbourhood' && visibility !== 'precise') return false;
  if (!person?.city) return false;
  if (!viewerCity) return true;
  return person.city.trim().toLowerCase() === viewerCity.trim().toLowerCase();
}
