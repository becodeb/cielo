// Rough magnetic declination from a degree-4 spherical-harmonic model
// (IGRF-13 main field for 2020 plus linear secular variation to 2025).
// Good to a couple of degrees, which is plenty for aiming a phone: the phone's
// own compass is no better. Declination is east-positive: true = magnetic + D.
const DEG = Math.PI / 180;

// [n, m, g, h, gSV, hSV] in nT and nT/year
const COEF = [
  [1, 0, -29404.8, 0, 5.7, 0],
  [1, 1, -1450.9, 4652.5, 7.4, -25.9],
  [2, 0, -2499.6, 0, -11.0, 0],
  [2, 1, 2982.0, -2991.6, -7.0, -30.2],
  [2, 2, 1677.0, -734.6, -2.1, -22.4],
  [3, 0, 1363.2, 0, 2.2, 0],
  [3, 1, -2381.2, -82.1, -5.9, 6.0],
  [3, 2, 1236.2, 241.9, 3.1, -1.1],
  [3, 3, 525.7, -543.4, -12.0, 0.5],
  [4, 0, 903.0, 0, -1.2, 0],
  [4, 1, 809.5, 281.9, -1.6, -0.1],
  [4, 2, 86.3, -158.4, -5.9, 6.5],
  [4, 3, -309.4, 199.7, 5.2, 3.6],
  [4, 4, 48.0, -349.7, -5.1, -5.0],
];
const N_MAX = 4;

/** Schmidt semi-normalised associated Legendre functions P[n][m] at colatitude theta. */
function legendre(theta) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const P = Array.from({ length: N_MAX + 1 }, () => new Array(N_MAX + 1).fill(0));
  P[0][0] = 1;
  for (let m = 0; m <= N_MAX; m++) {
    if (m > 0) {
      let df = 1;
      for (let k = 2 * m - 1; k > 1; k -= 2) df *= k;
      P[m][m] = df * s ** m;
    }
    if (m + 1 <= N_MAX) P[m + 1][m] = c * (2 * m + 1) * P[m][m];
    for (let n = m + 2; n <= N_MAX; n++) {
      P[n][m] = ((2 * n - 1) * c * P[n - 1][m] - (n + m - 1) * P[n - 2][m]) / (n - m);
    }
  }
  // Schmidt normalisation
  const fact = (k) => (k <= 1 ? 1 : k * fact(k - 1));
  for (let n = 1; n <= N_MAX; n++) {
    for (let m = 1; m <= n; m++) P[n][m] *= Math.sqrt((2 * fact(n - m)) / fact(n + m));
  }
  return P;
}

/** Magnetic potential at the Earth's surface (units of nT * a). */
function potential(theta, phi, dt) {
  const P = legendre(theta);
  let v = 0;
  for (const [n, m, g, h, gs, hs] of COEF) {
    const gg = g + gs * dt;
    const hh = h + hs * dt;
    v += (gg * Math.cos(m * phi) + hh * Math.sin(m * phi)) * P[n][m];
  }
  return v;
}

/**
 * Magnetic declination in degrees (east positive) at a place and date.
 * Geodetic latitude is treated as geocentric (error well under 0.5 deg here).
 */
export function declination(latDeg, lonDeg, date = new Date()) {
  const year = 2020 + (date.getTime() - Date.UTC(2020, 0, 1)) / (365.25 * 86400000);
  const dt = Math.max(-5, Math.min(10, year - 2020)); // clamp extrapolation
  const theta = (90 - Math.max(-89.9, Math.min(89.9, latDeg))) * DEG;
  const phi = lonDeg * DEG;
  const e = 1e-5;
  // X (north) = dV/dtheta, Y (east) = -(1/sin theta) dV/dphi
  const X = (potential(theta + e, phi, dt) - potential(theta - e, phi, dt)) / (2 * e);
  const Y = -(potential(theta, phi + e, dt) - potential(theta, phi - e, dt)) / (2 * e) / Math.sin(theta);
  return Math.atan2(Y, X) / DEG;
}
