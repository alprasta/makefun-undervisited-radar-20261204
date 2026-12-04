// Undervisited Radar: rank the next Roblox breakout.
// Reads every *.in snapshot in MAKEFUN_INPUT_DIR (default /input) and writes
// {"ranked": [...]} to MAKEFUN_OUTPUT_DIR (default /output) per case.
// Plain JavaScript (Node 22); only node:fs and node:path; no network,
// no randomness, no clock, deterministic output.
const fs = require('node:fs');
const path = require('node:path');

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR || '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function median(values) {
  if (!values || values.length === 0) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const n = s.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function clamp(x, lo, hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

// Log-linear slope of log(clean[i]) on i over days with clean value > 0.
// Ordinary least squares; 0 when fewer than 3 positive days.
function logSlope(clean) {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = clean[i];
    if (v > 0) {
      const y = Math.log(v);
      n++;
      sx += i;
      sy += y;
      sxx += i * i;
      sxy += i * y;
    }
  }
  if (n < 3) return 0;
  const denom = n * sxx - sx * sx;
  if (denom === 0) return 0;
  return (n * sxy - sx * sy) / denom;
}

function rankSnapshot(snapshot) {
  const games = Array.isArray(snapshot.games) ? snapshot.games : [];

  // Week-type gate: platform momentum over the whole snapshot.
  let first3 = 0;
  let last3 = 0;
  for (const g of games) {
    const d = Array.isArray(g.daily_visits) ? g.daily_visits : [];
    for (let i = 0; i < 3 && i < d.length; i++) first3 += d[i];
    for (let i = Math.max(0, d.length - 3); i < d.length; i++) last3 += d[i];
  }
  const plat = first3 === 0 ? 1.0 : (last3 / 3) / (first3 / 3);
  if (plat < 1.09) return [];

  const scored = [];
  for (const g of games) {
    const visits = Number(g.visits) || 0;
    if (!(visits < 25000)) continue;
    const d = (Array.isArray(g.daily_visits) ? g.daily_visits : []).map(Number);
    const m = median(d);
    const clean = d.map((v) => (v > 2 * m ? 2 * m : v));
    let nz = 0;
    for (const v of d) if (v > 0) nz++;
    const level = nz === 0 ? 0 : median(clean.slice(-3));
    const slope = logSlope(clean);
    const fav = (Number(g.favorites) || 0) / Math.max(1, visits);
    const sess = (g.avg_session_min === undefined || g.avg_session_min === null)
      ? 10 : Number(g.avg_session_min) || 0;
    const gr = nz <= 3 ? 1.05 : Math.exp(slope);
    const persist = clamp(0.3 + 4 * fav + 0.02 * sess, 0, 1);
    let geff = gr > 1 ? 1 + (Math.min(gr, 1.2) - 1) * persist : gr;
    geff = Math.max(geff, 0.85);
    let proj;
    if (Math.abs(geff - 1) < 1e-9) {
      proj = level * 30;
    } else {
      proj = level * geff * (Math.pow(geff, 30) - 1) / (geff - 1);
    }
    scored.push({ id: String(g.id), total: visits + proj });
  }

  scored.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
  const ranked = [];
  for (const c of scored) {
    if (ranked.length >= 10) break;
    if (c.total >= 120000) ranked.push(c.id);
  }
  return ranked;
}

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const files = fs.readdirSync(INPUT_DIR)
    .filter((f) => f.endsWith('.in'))
    .sort();
  for (const file of files) {
    const id = file.slice(0, -3);
    let ranked = [];
    try {
      const snapshot = JSON.parse(fs.readFileSync(path.join(INPUT_DIR, file), 'utf8'));
      ranked = rankSnapshot(snapshot);
    } catch (e) {
      process.stderr.write('error processing ' + file + ': ' + e.message + '\n');
      ranked = [];
    }
    fs.writeFileSync(path.join(OUTPUT_DIR, id + '.out'), JSON.stringify({ ranked: ranked }));
  }
}

main();
