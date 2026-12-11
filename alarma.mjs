// Alarma insistente por Discord: menciona al usuario cada intervalo hasta que reacciona con el check,
// las webs responden bien varias veces seguidas o se llega al tiempo maximo.
// Nunca escribe el token en los registros.
import { pathToFileURL } from 'node:url';

const API = 'https://discord.com/api/v10';
const CHECK_EMOJI = encodeURIComponent('✅');
const MAX_CONTENT = 2000;
const MAX_429_RETRIES = 5;
const WEB_TIMEOUT_MS = 20000;

const realWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanName(name) {
  return String(name ?? '').replace(/[@<>`*_~|\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'desconocido';
}

function message(text, userId) {
  return { content: text.slice(0, MAX_CONTENT), allowed_mentions: { users: [userId] } };
}

function makeDiscord(config, fetchImpl, wait) {
  const headers = {
    Authorization: `Bot ${config.token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'DiscordBot (https://github.com/JorgeQuijano-dev/kd-alarma, 1.0)',
  };
  async function call(path, init = {}) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(`${API}${path}`, { ...init, headers });
      if (res.status === 429 && attempt < MAX_429_RETRIES) {
        const body = await res.json().catch(() => ({}));
        await wait(Math.ceil((Number(body.retry_after) || 1) * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Discord respondio ${res.status} en ${init.method || 'GET'} ${path.replace(/\d{6,}/g, '<id>')}`);
      return res.status === 204 ? null : res.json();
    }
  }
  const channel = `/channels/${config.channelId}/messages`;
  return {
    post: (text) => call(channel, { method: 'POST', body: JSON.stringify(message(text, config.userId)) }),
    addCheck: (id) => call(`${channel}/${id}/reactions/${CHECK_EMOJI}/@me`, { method: 'PUT' }),
    async confirmed(id) {
      const users = await call(`${channel}/${id}/reactions/${CHECK_EMOJI}`);
      return Array.isArray(users) && users.some((u) => u.id === config.userId);
    },
  };
}

async function websOk(urls, fetchImpl) {
  const results = await Promise.all(urls.map(async (url) => {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(WEB_TIMEOUT_MS) });
      return res.status >= 200 && res.status < 400;
    } catch {
      return false;
    }
  }));
  return results.length > 0 && results.every(Boolean);
}

export async function runAlarm(config, deps = {}) {
  const { fetch: fetchImpl = globalThis.fetch, wait = realWait, log = console.log } = deps;
  const sleep = deps.sleep ?? (() => wait(config.intervalSeconds * 1000));
  if (!config.token || !config.channelId || !config.userId) throw new Error('Falta configuracion: DISCORD_TOKEN, DISCORD_CHANNEL_ID o DISCORD_USER_ID');

  const discord = makeDiscord(config, fetchImpl, wait);
  const check = cleanName(config.check);
  const mention = `<@${config.userId}>`;
  const first = await discord.post(`${mention} ALARMA: **${check}** esta caido. Reacciona con ✅ a este mensaje para parar los avisos.`);
  await discord.addCheck(first.id).catch((e) => log(`No se pudo poner el check: ${e.message}`));
  log(`Alarma iniciada para ${check}`);

  const maxRounds = Math.ceil((config.maxMinutes * 60) / config.intervalSeconds);
  let okStreak = 0;
  let reason = 'tiempo-maximo';
  for (let round = 1; round <= maxRounds; round++) {
    await sleep();
    if (await discord.confirmed(first.id).catch(() => false)) { reason = 'confirmada'; break; }
    okStreak = (await websOk(config.urls, fetchImpl)) ? okStreak + 1 : 0;
    if (okStreak >= config.okNeeded) { reason = 'webs-ok'; break; }
    if (round === maxRounds) break;
    const minutes = Math.round((round * config.intervalSeconds) / 60);
    await discord.post(`${mention} Sigue la alarma de **${check}** (${minutes} min). Reacciona con ✅ al primer aviso para pararla.`)
      .catch((e) => log(`Recordatorio no enviado: ${e.message}`));
  }

  const endings = {
    confirmada: 'Alarma parada: confirmada por ti.',
    'webs-ok': 'Alarma parada: las webs vuelven a responder bien.',
    'tiempo-maximo': `Alarma parada sin confirmar tras ${config.maxMinutes} min. Revisa el servidor.`,
  };
  await discord.post(`${endings[reason]} (${check})`).catch((e) => log(`Mensaje final no enviado: ${e.message}`));
  log(`Alarma terminada: ${reason}`);
  return { reason };
}

function configFromEnv(env) {
  return {
    token: env.DISCORD_TOKEN,
    channelId: env.DISCORD_CHANNEL_ID,
    userId: env.DISCORD_USER_ID,
    check: env.CHECK,
    urls: String(env.URLS || '').split(/\s+/).filter(Boolean),
    intervalSeconds: Number(env.INTERVAL_SECONDS) || 60,
    maxMinutes: Number(env.MAX_MINUTES) || 180,
    okNeeded: Number(env.OK_NEEDED) || 2,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runAlarm(configFromEnv(process.env)).catch((e) => {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  });
}
