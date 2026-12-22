import { getStore } from '@netlify/blobs';

export default async (req) => {
  try {
    const store = getStore('stock-picks');
    if (new URL(req.url).searchParams.get('score')) {
      return new Response(JSON.stringify((await store.get('scorecard', { type: 'json' })) || { empty: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    // ?status=1 reports how the last scheduled run went, without the picks themselves.
    if (new URL(req.url).searchParams.get('status')) {
      const last = await store.get('last-attempt', { type: 'json' });
      const latest = await store.get('latest', { type: 'json' });
      return new Response(JSON.stringify({ last_attempt: last || null, latest: latest ? { session: latest.session, cached_at: latest.cached_at, picks: latest.picks?.length ?? 0 } : null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const data = await store.get('latest', { type: 'json' });
    if (!data) {
      return new Response(JSON.stringify({ cached: false }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ cached: false, error: e.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
};

export const config = { path: '/api/picks' };
