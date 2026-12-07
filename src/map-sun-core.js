// Чиста логіка сонця 3D-карти: положення сонця на небі за датою, часом і місцем (спрощений алгоритм NOAA, точність
// ~0,5°, якої досить для світла й тіней) і підпис для повзунка. Без DOM, three.js і мережі: перевіряється в node --test.

const RAD = Math.PI / 180;
const wrap360 = x => ((x % 360) + 360) % 360;

/**
 * Положення сонця для моменту date (Date) у точці lat, lon (градуси): азимут — від півночі за годинниковою стрілкою,
 * висота — над обрієм (від'ємна вночі), обидва в градусах.
 */
export function solarPosition(date, lat, lon) {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;   // доби від J2000.0
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;   // екліптична довгота
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = wrap360(280.46061837 + 360.98564736629 * d);   // зоряний час у Гринвічі, °
  const H = (gmst + lon) * RAD - ra, phi = lat * RAD;
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  return { azimuth: wrap360(az / RAD), elevation: el / RAD };
}

/** Найнижче сонце для освітлення рельєфу: вночі карту освітлюємо низьким сонцем, щоб рельєф лишався видимим. */
export const MIN_LIGHT_ELEVATION = 6;

/** Висота сонця для освітлення: реальна, але не нижче MIN_LIGHT_ELEVATION. */
export function lightElevation(elevation) {
  return Math.max(MIN_LIGHT_ELEVATION, Number.isFinite(elevation) ? elevation : MIN_LIGHT_ELEVATION);
}

/** Підпис біля повзунка «Сонце» в режимі «Зараз»: азимут і висота або «за обрієм». */
export function sunLabel(pos) {
  const az = Math.round(pos.azimuth) % 360;
  if (pos.elevation < -0.8) return `${az}° · за обрієм`;
  return `${az}° · ↑${Math.max(0, Math.round(pos.elevation))}°`;
}
