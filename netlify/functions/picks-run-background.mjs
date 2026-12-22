import { getStore } from '@netlify/blobs';
import { runPicks } from './picks-core.mjs';
import { updateScorecard } from './picks-score.mjs';

// Background function (the "-background" suffix gives it up to 15 minutes).
// Started by the scheduled functions. Its URL is public, so it refuses to run
// more often than the schedule needs: that caps what a stranger could cost you.
const SESSIONS = { 'early-morning': false, 'pre-market': false, 'at-close': false, evening: true };
const MIN_GAP_MS = 20 * 60 * 1000;          // no two runs within 20 minutes
const RETRY_GAP_MS = 5 * 60 * 1000;         // after a failed run, allow a retry sooner
const SAME_SESSION_GAP_MS = 3 * 60 * 60 * 1000; // no repeat of the same session within 3 hours

async function score(store, run) {
  try { console.log('Scorecard:', JSON.stringify(await updateScorecard(store, process.env.MASSIVE_API_KEY, run))); }
  catch (e) { console.error('Scorecard failed:', e); }
}

export default async (req) => {
  const session = new URL(req.url).searchParams.get('session');
  const store = getStore('stock-picks');
  const now = new Date();
  const note = (extra) => store.setJSON('last-attempt', { at: now.toISOString(), session, ...extra });

  if (!(session in SESSIONS)) return;
  try {
    const last = await store.get('last-attempt', { type: 'json' });
    const latest = await store.get('latest', { type: 'json' });
    const sinceAttempt = last?.at ? now - new Date(last.at) : Infinity;
    const sinceSame = latest?.session === session && latest?.cached_at ? now - new Date(latest.cached_at) : Infinity;
    if (sinceAttempt < (last?.ok === false ? RETRY_GAP_MS : MIN_GAP_MS) || sinceSame < SAME_SESSION_GAP_MS) {
      console.log(`Skipping "${session}": ran too recently`);
      return;
    }

    // Grade earlier picks first, so scoring still happens on a day when generating new ones fails.
    await score(store);

    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (!anthropicKey) {
      await note({ ok: false, error: 'ANTHROPIC_API_KEY is not set in the Netlify site environment' });
      return;
    }
    await note({ ok: null, status: 'running' });
    const picks = await runPicks({ sessionLabel: session, anthropicKey, massiveKey: process.env.MASSIVE_API_KEY, now, isEvening: SESSIONS[session] });
    await note({ ok: true, picks: picks.picks?.length ?? 0, finished_at: new Date().toISOString() });
    await score(store, picks);
  } catch (e) {
    console.error(`"${session}" picks failed:`, e);
    await note({ ok: false, error: String(e?.message || e).slice(0, 500), finished_at: new Date().toISOString() });
  }
};
