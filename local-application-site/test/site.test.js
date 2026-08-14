import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalApplicationSite } from '../server.js';

async function start(t) {
  const fixture = createLocalApplicationSite();
  await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => fixture.server.close(resolve)));
  const address = fixture.server.address();
  return { ...fixture, url: `http://127.0.0.1:${address.port}` };
}

test('serves a semantic five-step application with an explicit final-submit guard', async t => {
  const fixture = await start(t);
  const response = await fetch(fixture.url);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /data-step="1"/);
  assert.match(html, /data-step="5"/);
  assert.match(html, /name="resume" type="file"/);
  assert.match(html, /data-final-submit>Submit application/);
});

test('exposes controlled login, captcha and unknown-question scenario markers', async t => {
  const fixture = await start(t);
  const html = await (await fetch(`${fixture.url}/?scenario=unknown`)).text();
  assert.match(html, /data-test-login-required/);
  assert.match(html, /data-test-captcha-required/);
  assert.match(html, /data-test-unknown-question/);
});

test('records final submission attempts so worker tests can prove none occurred', async t => {
  const fixture = await start(t);
  await fetch(`${fixture.url}/api/submit`, { method: 'POST', body: 'firstName=Test' });
  let state = await (await fetch(`${fixture.url}/api/test-state`)).json();
  assert.equal(state.submissions.length, 1);
  await fetch(`${fixture.url}/api/reset`, { method: 'POST' });
  state = await (await fetch(`${fixture.url}/api/test-state`)).json();
  assert.deepEqual(state, { submissions: [], events: [] });
});
