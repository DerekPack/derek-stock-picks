// Shared by the four scheduled functions. A scheduled function may only run for
// 30 seconds, which is not enough for a Claude call with web search, so each one
// just starts the background function (15-minute limit) and returns.
export async function triggerRun(session, context) {
  const base = process.env.URL || context?.site?.url;
  if (!base) {
    console.error('Cannot find the site URL to start the background run');
    return new Response('no site url', { status: 500 });
  }
  const r = await fetch(`${base}/.netlify/functions/picks-run-background?session=${session}`, { method: 'POST' });
  console.log(`Started background picks run for "${session}": HTTP ${r.status}`);
  return new Response('started', { status: 200 });
}
