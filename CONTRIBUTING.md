# Contribuir a fallout

## Flujo de ramas
- `main`: siempre verde y listo para usar.
- `develop`: integración. Las ramas de trabajo salen de `develop` (`feat/...`, `fix/...`) y vuelven por Pull Request.

## Antes de abrir un PR
```bash
npm ci
npm test            # node --test, sin dependencias de testing
node bin/guardian.mjs --help
```
Checklist:
- [ ] Hay tests nuevos o actualizados (`tests/*.test.mjs`). Lo que toca git se prueba con un repo temporal real (ver `tests/helpers.mjs`), sin mocks de git.
- [ ] No se agregó ninguna dependencia de ejecución sin discutirlo: el motor es local, determinístico y casi sin dependencias (hoy solo `commander` y `yaml`).
- [ ] El motor de análisis no llama a ningún servicio externo. Todo lo que dependa de un modelo de IA vive en `src/agents/` y es intercambiable de proveedor.
- [ ] Si cambia el JSON de salida, se actualiza `src/output/schema.mjs` y se sube `schemaVersion` si el cambio rompe a quien lo consume.
- [ ] Si cambia un flag o una clave de config, se actualiza `docs/configuration.md` y el README.
- [ ] Node 18 sigue funcionando (módulos ES nativos, sin build).

## Dónde va cada cosa
| Carpeta | Contenido |
| --- | --- |
| `bin/` | el CLI (solo parseo de flags y orquestación) |
| `src/core/` | análisis determinístico: git, lenguajes, grafo, riesgo, config |
| `src/output/` | formatos de salida (`OutputFactory`) |
| `src/agents/` | agentes de IA (en construcción) |
| `tests/` | unitarios y e2e |
