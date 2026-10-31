# Contribuir a fallout

## Flujo de ramas
- `main`: siempre verde y listo para usar.
- `develop`: integración. Las ramas de trabajo salen de `develop` (`feat/...`, `fix/...`) y vuelven por Pull Request.

## Cómo hacer un PR

1. Rama desde `develop`: `git checkout develop && git checkout -b feat/mi-cambio`.
2. Hacé el cambio con sus tests (ver el checklist abajo) y corré `npm test` hasta que pase todo.
3. Si tu propio cambio toca `src/core/`, `src/agents/` o `src/output/`, corré fallout sobre **este
   mismo repo** antes de abrir el PR — es la mejor forma de notar un falso positivo o negativo nuevo:
   ```bash
   node bin/guardian.mjs analyze --base develop
   ```
4. Commits chicos y descriptivos (`feat: ...`, `fix: ...`, `docs: ...`, `test: ...`). Si el PR toca el
   CLI, pegá en la descripción la salida de `--help` del comando que cambiaste.
5. Abrí el PR contra `develop`, no contra `main`. El workflow `.github/workflows/fallout.yml` corre
   fallout sobre tu propio PR — revisá su comentario además del resultado de `npm test`.
6. Un PR que toca `src/output/schema.mjs`, un flag de la CLI, o la forma de `fallout.config.json` necesita
   el doc correspondiente actualizado en el mismo PR (ver el checklist).

## Antes de abrir un PR
```bash
npm ci
npm test            # node --test, sin dependencias de testing
node bin/guardian.mjs --help
```

### Testing checklist
- [ ] Hay tests nuevos o actualizados (`tests/*.test.mjs`). Lo que toca git, un worktree o el CLI se
      prueba contra un repo temporal real (ver `tests/helpers.mjs`), nunca con mocks de git.
- [ ] Un flag o comando nuevo de la CLI tiene al menos un test de extremo a extremo que invoca
      `bin/guardian.mjs` como proceso hijo (patrón `spawnSync` en `tests/*.cli.e2e.test.mjs`), no solo un
      test unitario de la función interna.
- [ ] Una llamada de red (proveedor de IA, API de GitHub) se prueba con un `fetch` simulado inyectado
      (`fetchImpl`), nunca contra la red real — ver `tests/providers.test.mjs` o `tests/ci.test.mjs`.
- [ ] `npm test` pasa limpio, sin tests saltados salvo los que ya declaran `{ skip: ... }` por una razón
      de plataforma explícita.
- [ ] Si tocaste algo que hace `spawnSync` de un comando del proyecto analizado (tests, `npm install`),
      usá `cleanSpawnEnv()` (`src/utils/util.mjs`) — correrlo desde dentro de `npm test`/`node --test`
      filtra variables (`npm_*`, `NODE_TEST_CONTEXT`) que confunden al proceso hijo. Ver el bug real
      documentado en `docs/ROADMAP.md` (Fase 9) si querés el porqué exacto.

### Checklist general
- [ ] No se agregó ninguna dependencia de ejecución sin discutirlo: el motor es local, determinístico y
      casi sin dependencias (hoy solo `commander` y `yaml`).
- [ ] El motor de análisis (`src/core/`) no importa nada de `src/agents/` ni llama a ningún servicio
      externo. Todo lo que dependa de un modelo de IA vive en `src/agents/`, recibe datos planos, y es
      intercambiable de proveedor (`src/agents/providers/`).
- [ ] Si cambia el JSON de salida, se actualiza `src/output/schema.mjs` y se sube `schemaVersion` si el
      cambio rompe a quien lo consume.
- [ ] Si cambia un flag, un comando, o una clave de `fallout.config.json`, se actualiza el doc
      correspondiente en el mismo PR: `README.md`, `docs/configuration.md`, `docs/agents.md`,
      `docs/history-and-dashboard.md` o `docs/api.md` según lo que toques.
- [ ] Si agregás una exportación nueva pensada para uso programático, se agrega también a `src/index.mjs`
      y a la lista `EXPECTED_EXPORTS` de `tests/api.test.mjs`.
- [ ] Node 18 sigue funcionando (módulos ES nativos, sin build). Si usás una API de Node más nueva,
      confirmá que existe desde la 18.
- [ ] Un patch o un worktree de git que creés en un test se limpia siempre, incluso si el test falla
      (`try/finally`, como en `tests/fix-verifier.e2e.test.mjs`) — nunca debe quedar un `git worktree`
      huérfano en `/tmp`.

## Dónde va cada cosa
| Carpeta | Contenido |
| --- | --- |
| `bin/` | el CLI (solo parseo de flags y orquestación) |
| `src/core/` | análisis determinístico: git, lenguajes, grafo, riesgo, config, historial, hook |
| `src/output/` | formatos de salida (`OutputFactory`) y el dashboard |
| `src/agents/` | Context Digester, Test Oracle, Fix Verifier y los proveedores de IA intercambiables |
| `src/index.mjs` | superficie pública para usar fallout como librería (ver `docs/api.md`) |
| `tests/` | unitarios y e2e (sufijo `.e2e.test.mjs` para los que usan un repo git real o el CLI como proceso) |
| `examples/` | proyectos de práctica autocontenidos, sin riesgo para un repo real |
| `docs/` | guías de uso, arquitectura, API y roadmap |
