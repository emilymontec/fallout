# Publicar en npm (Fase 15)

Estado actual: `package.json` tiene `"private": true` y `"license": "UNLICENSED"` — **a propósito**: no
es algo que yo deba decidir por vos. Esta página deja listo todo lo demás para publicar, y marca
explícitamente los dos pasos que te tocan a vos antes de que `npm publish` funcione de verdad.

## Lo que ya está listo

- **`main`/`exports`/`files`** en `package.json` (Fase 12): el paquete publicado solo lleva `bin/`, `src/`
  y `README.md` — nada de `tests/`, `docs/`, `examples/` ni `.github/`. Verificado con `npm pack --dry-run`
  (sin tocar la red: arma el tarball local y muestra qué entraría).
  ```bash
  $ npm pack --dry-run
  npm notice package size: 57.4 kB
  npm notice unpacked size: 168.5 kB
  npm notice total files: 32
  ```
- **`bin`** registra dos comandos (`fallout` y `guardian`) — `npm install -g fallout` deja ambos
  disponibles.
- **`engines.node`** (`>=18`) hace que `npm install` avise si alguien intenta instalarlo con una versión
  vieja.
- **`repository`/`keywords`/`description`** ya están completos para que la página de npm quede bien.
- **CI en 3 versiones de Node** (18, 20, 22) — ver badge sugerido abajo.

## Lo que falta decidir (vos, no yo)

1. **Licencia.** `UNLICENSED` bloquea la instalación por npm para cualquiera fuera de los permisos
   explícitos del `repository`. Para publicar como paquete público hace falta elegir una licencia (MIT es
   la más común para un CLI de este tipo) y agregar el archivo `LICENSE` correspondiente — y recién ahí
   cambiar `"license"` en `package.json`.
2. **`"private": true` → quitarlo.** Es el seguro que impide un `npm publish` accidental. Sacalo solo
   cuando decidas publicar de verdad.

## Checklist de publicación

```bash
# 1. Elegir licencia + agregar LICENSE, y sacar "private": true (ver arriba)
npm whoami                        # confirmá que estás logueada en el registro correcto
npm test                          # 169+ tests en verde
npm pack --dry-run                # revisar una vez más qué se publicaría
npm version 1.0.0 -m "release: v1.0.0"   # crea el tag git además de subir la versión
npm publish --access public       # scoped packages necesitan --access public; "fallout" a secas no
git push --follow-tags
```

Después de publicar:
```bash
npm install -g fallout
fallout --version
```

## Badges sugeridos para el README

Una vez publicado (y con el repo en GitHub), estos badges reflejan estado real en vez de texto fijo:

```markdown
[![npm version](https://img.shields.io/npm/v/fallout.svg)](https://www.npmjs.com/package/fallout)
[![CI](https://github.com/emilymontec/fallout/actions/workflows/ci.yml/badge.svg)](https://github.com/emilymontec/fallout/actions/workflows/ci.yml)
[![node](https://img.shields.io/node/v/fallout.svg)](package.json)
```
No los agrego todavía al README principal porque antes de publicar apuntarían a un paquete que no existe
en el registro — agregalos en el mismo commit donde saques `"private": true`.

## Repo de demostración

`examples/ci-demo/setup.sh` (Fase 5) ya arma un repo mínimo con un escenario BLOCK conocido y el workflow
de GitHub Actions instalado — es el candidato natural para convertirlo en un repositorio público aparte
("mirá fallout en acción") una vez que el paquete esté publicado y el link de instalación funcione.
