// Grades every server pick against SPY. Rules, fixed in advance:
//   - buy at the first regular-session open after the picks were generated
//   - measure at the close of trading day 1, 5 and 10, minus SPY over the same window
//   - a ticker picked by several runs for the same open counts once (the first run)
//   - "Watch only" picks are tracked separately; stops and targets are ignored
const HORIZONS = [1, 5, 10];

export function nyParts(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}

export function addRun(ledger, run) {
  const { day, minutes } = nyParts(new Date(run.cached_at));
  const from = minutes < 570 ? day : null;           // before 9:30am ET the same day's open is still ahead
  for (const p of run.picks || []) {
    if (!p.ticker) continue;
    const id = `${run.cached_at}|${p.ticker}`;
    if (ledger.some(e => e.id === id)) continue;
    ledger.push({ id, ticker: String(p.ticker).toUpperCase(), made: run.cached_at, session: run.session, onOrAfter: from, after: from ? null : day,
      signal: p.signal || '', confidence: p.confidence || '', sector: p.sector || '', watch: p.signal === 'Watch only' });
  }
  return ledger;
}

async function bars(ticker, start, end, key) {
  const r = await fetch(`https://api.massive.com/v2/aggs/ticker/${encodeURIComponent(ticker)}/range/1/day/${start}/${end}?adjusted=true&sort=asc&limit=500`, { headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`Massive HTTP ${r.status}`);
  return new Map(((await r.json()).results || []).map(b => [new Date(b.t).toISOString().slice(0, 10), b]));
}

export async function gradeLedger(ledger, key, now = new Date()) {
  const open = ledger.filter(e => !e.done);
  if (!open.length) return { graded: 0, errors: [] };
  const ny = nyParts(now), errors = [];
  const start = open.map(e => e.onOrAfter || e.after).sort()[0];
  const spy = await bars('SPY', start, ny.day, key);
  // Leave out today's bar until the session is over (quotes are 15 minutes delayed).
  const days = [...spy.keys()].filter(d => d < ny.day || ny.minutes >= 980);
  const cache = new Map(); let graded = 0;
  const tickers = [...new Set(open.map(e => e.ticker))];
  for (let i = 0; i < tickers.length; i += 5) {
    await Promise.all(tickers.slice(i, i + 5).map(async t => { try { cache.set(t, await bars(t, start, ny.day, key)); } catch (e) { errors.push(`${t}: ${e.message}`); } }));
  }
  for (const e of open) {
    const b = cache.get(e.ticker); if (!b) continue;
    const i = days.findIndex(d => (e.onOrAfter ? d >= e.onOrAfter : d > e.after)); if (i < 0) continue;
    const first = b.get(days[i]);
    if (!first) { if (days.length > i + 1) { e.done = true; e.note = 'no price data'; } continue; }
    e.entry_day = days[i]; e.entry = first.o;
    for (const h of HORIZONS) {
      const d = days[i + h - 1]; if (!d || e[`r${h}`] != null || !b.get(d)) continue;
      e[`r${h}`] = +((b.get(d).c / first.o - 1) * 100).toFixed(3);
      e[`x${h}`] = +(e[`r${h}`] - (spy.get(d).c / spy.get(days[i]).o - 1) * 100).toFixed(3);
      graded++;
    }
    if (days.length >= i + 10) e.done = true;
  }
  return { graded, errors };
}

const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
function stats(rows) {
  const out = { picks: rows.length };
  for (const h of HORIZONS) {
    const g = rows.filter(e => e[`x${h}`] != null); if (!g.length) continue;
    out[`d${h}`] = { n: g.length, days: new Set(g.map(e => e.entry_day)).size, up: Math.round(g.filter(e => e[`r${h}`] > 0).length / g.length * 100), beat: Math.round(g.filter(e => e[`x${h}`] > 0).length / g.length * 100),
      ret: +avg(g.map(e => e[`r${h}`])).toFixed(2), vs: +avg(g.map(e => e[`x${h}`])).toFixed(2) };
  }
  return out;
}

export function summarize(ledger) {
  const seen = new Set(), uniq = [];
  for (const e of [...ledger].sort((a, b) => a.made.localeCompare(b.made))) {
    const k = `${e.ticker}|${e.entry_day || e.onOrAfter || 'after ' + e.after}|${e.watch}`;
    if (!seen.has(k)) { seen.add(k); uniq.push(e); }
  }
  const buys = uniq.filter(e => !e.watch), by = f => Object.fromEntries([...new Set(buys.map(e => e[f]).filter(Boolean))].map(v => [v, stats(buys.filter(e => e[f] === v))]));
  return { all: stats(buys), watch: stats(uniq.filter(e => e.watch)), confidence: by('confidence'), signal: by('signal'), session: by('session'), recent: uniq.slice(-60).reverse() };
}

export async function updateScorecard(store, key, run) {
  const ledger = (await store.get('score-ledger', { type: 'json' })) || [];
  if (!ledger.length) {                               // first use: pick up runs saved before scoring existed
    for (const h of ((await store.get('history-index', { type: 'json' })) || []).reverse()) {
      const old = await store.get(h.key, { type: 'json' }); if (old) addRun(ledger, old);
    }
  }
  if (run) addRun(ledger, run);
  let result = { graded: 0, errors: ['MASSIVE_API_KEY is not set in the Netlify site environment'] };
  if (key) { try { result = await gradeLedger(ledger, key); } catch (e) { result = { graded: 0, errors: [e.message] }; } }
  await store.setJSON('score-ledger', ledger);
  await store.setJSON('scorecard', { updated: new Date().toISOString(), errors: result.errors.slice(0, 10), ...summarize(ledger) });
  return result;
}
