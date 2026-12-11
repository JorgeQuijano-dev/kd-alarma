// Tests de la alarma con Discord y webs simulados (sin red).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAlarm } from './alarma.mjs';

const USER = '111';
function fakeWorld({ webs = [], reactAt = Infinity, failPostOnce = false } = {}) {
  const posts = [];
  const reactions = [];
  let minute = 0;
  let webCall = 0;
  let rateLimited = !failPostOnce;
  const fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://web')) {
      const ok = webs[webCall++] ?? false;
      return { ok, status: ok ? 200 : 503, json: async () => ({}) };
    }
    if (u.endsWith('/messages') && init.method === 'POST') {
      if (!rateLimited) { rateLimited = true; return { ok: false, status: 429, json: async () => ({ retry_after: 0.01 }) }; }
      posts.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ id: `m${posts.length}` }) };
    }
    if (u.includes('/reactions/') && init.method === 'PUT') { reactions.push(u); return { ok: true, status: 204, json: async () => ({}) }; }
    if (u.includes('/reactions/') && (!init.method || init.method === 'GET')) {
      const users = [{ id: 'bot' }];
      if (minute >= reactAt) users.push({ id: USER });
      return { ok: true, status: 200, json: async () => users };
    }
    throw new Error('peticion inesperada ' + u);
  };
  const sleep = async () => { minute++; };
  return { fetch, sleep, posts, reactions, get minute() { return minute; } };
}
const config = (over = {}) => ({ token: 't', channelId: 'c', userId: USER, check: 'kd-web', urls: ['https://web/a', 'https://web/b'], intervalSeconds: 60, maxMinutes: 180, okNeeded: 2, ...over });
const deps = (w, extra = {}) => ({ fetch: w.fetch, sleep: w.sleep, wait: async () => {}, log: () => {}, ...extra });

test('menciona cada minuto y para cuando el usuario reacciona con el check', async () => {
  const w = fakeWorld({ reactAt: 3 });
  const r = await runAlarm(config(), deps(w));
  assert.equal(r.reason, 'confirmada');
  const mentions = w.posts.filter(p => p.content.includes(`<@${USER}>`));
  assert.equal(mentions.length, 3, 'primer aviso y dos recordatorios antes de confirmar');
  assert.ok(w.posts.every(p => JSON.stringify(p.allowed_mentions) === JSON.stringify({ users: [USER] })), 'solo puede mencionar al usuario');
  assert.match(w.posts.at(-1).content, /parada/i);
  assert.ok(!w.posts.at(-1).content.includes('<@'), 'el mensaje final no vuelve a sonar');
  assert.equal(w.reactions.length, 1, 'el bot deja el check puesto en el primer aviso');
});

test('para sola cuando las webs responden bien dos veces seguidas', async () => {
  // Cada comprobacion mira 2 webs: (fallo, fallo), (ok, fallo), (ok, ok), (ok, ok)
  const w = fakeWorld({ webs: [false, false, true, false, true, true, true, true] });
  const r = await runAlarm(config(), deps(w));
  assert.equal(r.reason, 'webs-ok');
  assert.equal(w.minute, 4);
});

test('para al llegar al maximo de tiempo sin confirmacion', async () => {
  const w = fakeWorld();
  const r = await runAlarm(config({ maxMinutes: 5 }), deps(w));
  assert.equal(r.reason, 'tiempo-maximo');
  assert.equal(w.minute, 5);
  assert.match(w.posts.at(-1).content, /sin confirmar/);
});

test('respeta el limite de Discord (429) y reintenta', async () => {
  const w = fakeWorld({ reactAt: 1, failPostOnce: true });
  const r = await runAlarm(config(), deps(w));
  assert.equal(r.reason, 'confirmada');
  assert.ok(w.posts.length >= 2);
});

test('el nombre del check no puede mencionar a nadie mas ni pasar del limite de Discord', async () => {
  const w = fakeWorld({ reactAt: 1 });
  await runAlarm(config({ check: '@everyone <@999> ' + 'x'.repeat(3000) }), deps(w));
  const first = w.posts[0];
  assert.ok(first.content.length <= 2000);
  assert.deepEqual(first.allowed_mentions, { users: [USER] });
  assert.ok(!first.content.includes('@everyone'));
  assert.ok(!first.content.includes('<@999>'));
});

test('sin configuracion obligatoria no arranca', async () => {
  await assert.rejects(runAlarm(config({ token: '' }), { fetch: async () => { throw new Error('no'); }, sleep: async () => {}, log: () => {} }), /Falta configuracion/);
});
