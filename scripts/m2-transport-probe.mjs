import http from 'node:http';
import { chromium } from 'playwright';

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<!doctype html><title>local M-2 transport probe</title>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  for (const [keepalive, status] of [[true, 204], [false, 204], [true, 200], [false, 200], [true, 'abort']]) {
    const context = await browser.newContext();
    const events = [];
    context.on('request', request => { if (!request.url().startsWith(base)) events.push(['request', request.url()]); });
    context.on('requestfinished', request => { if (!request.url().startsWith(base)) events.push(['finished', request.url()]); });
    context.on('requestfailed', request => { if (!request.url().startsWith(base)) events.push(['failed', request.url(), request.failure()?.errorText]); });
    await context.route('**/*', async route => {
      if (route.request().url().startsWith(base)) return route.continue();
      events.push(['route', route.request().url()]);
      if (status === 'abort') return route.abort();
      return route.fulfill({ status, contentType: 'text/plain', body: status === 200 ? 'ok' : '' });
    });
    const page = await context.newPage();
    await page.goto(base);
    const url = `https://www.google-analytics.com/g/collect?v=2&tid=G-M7ZMBBB3WB&en=page_view&_probe=${keepalive}-${status}`;
    const fetchResult = await page.evaluate(async ({ url, keepalive }) => {
      try {
        const response = await fetch(url, { mode: 'no-cors', cache: 'no-store', keepalive });
        return { resolved: true, type: response.type };
      } catch (error) { return { resolved: false, name: error.name }; }
    }, { url, keepalive });
    await page.waitForTimeout(500);
    results.push({ keepalive, status, fetchResult, events: events.map(([kind, address, error]) => [kind, address.split('&_probe=')[1] || '', error]) });
    await context.close();
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
