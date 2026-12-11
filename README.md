# kd-alarma

Alarma insistente de KD Developers por Discord. Cuando Healthchecks.io marca como caido un check critico,
lanza el workflow `Alarma`, que menciona al usuario en el canal de avisos cada minuto hasta que:

- reacciona con el check (U+2705) al primer aviso,
- las webs (`ALARMA_URLS`) responden bien 2 veces seguidas, o
- pasan 3 horas.

Al parar publica un ultimo mensaje, sin mencion, con el motivo.

Repositorio publico para tener minutos de GitHub Actions ilimitados. No contiene datos sensibles: el token y los
identificadores van como secretos de GitHub y nunca se escriben en los registros.

## Configuracion

- Secretos: `DISCORD_TOKEN` (bot), `DISCORD_CHANNEL_ID`, `DISCORD_USER_ID`.
- Variables opcionales: `ALARMA_URLS`, `ALARMA_INTERVALO` (segundos, 60), `ALARMA_MAX_MIN` (180).
- Healthchecks.io: integracion webhook solo en DOWN, `POST https://api.github.com/repos/JorgeQuijano-dev/kd-alarma/dispatches`,
  cabeceras `Authorization: Bearer <token>` y `Accept: application/vnd.github+json`, cuerpo
  `{"event_type":"alarma","client_payload":{"check":"$NAME"}}`. El token es de grano fino, solo para este
  repositorio, con permiso Contents: lectura y escritura (necesario para repository_dispatch).
- Prueba manual: pestaña Actions, workflow Alarma, Run workflow.

## Tests

`node --test alarma.test.mjs`
