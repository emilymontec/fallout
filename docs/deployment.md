# Despliegue

Cuatro formas de poner fallout a correr, de la más simple a la más permanente. Ninguna necesita
configuración previa — `fallout.config.json` ([`configuration.md`](configuration.md)) es opcional en
todas.

## 1 · Local, sin instalar nada

Para probarlo en un proyecto puntual, sin tocar el `PATH` del sistema:
```bash
cd fallout
node bin/guardian.mjs analyze --repo /ruta/a/tu-proyecto
```
Útil para probar un cambio del propio fallout antes de instalarlo globalmente.

## 2 · Instalación local (`npm link`)

Deja los comandos `fallout` y `guardian` disponibles en cualquier carpeta de la máquina, como un paquete
instalado de verdad:
```bash
cd fallout
npm install
npm link
fallout --version
```
```bash
cd /ruta/a/tu-proyecto
fallout analyze
```
`npm link` es local a esta máquina (no requiere publicar en npm — ver el paso 5 si eso es lo que buscás).
Para desinstalar: `npm unlink -g fallout`.

## 3 · Hook de pre-commit (por repositorio)

Bloquea el commit automáticamente si el veredicto es BLOCK, sin que nadie tenga que acordarse de correr
`fallout analyze` a mano. Dos caminos, elegí uno:

**a) El hook propio de fallout** (ningún requisito extra):
```bash
cd tu-proyecto
fallout install-hook
```
**b) El framework [pre-commit](https://pre-commit.com)**, si el equipo ya lo usa para otros hooks:
```yaml
# .pre-commit-config.yaml, en tu-proyecto
repos:
  - repo: https://github.com/emilymontec/fallout
    rev: v0.11.0
    hooks:
      - id: fallout
```
```bash
pre-commit install
```
Detalle de cada opción, incluida la variable para saltarlo una vez (`FALLOUT_SKIP=1`):
[`ci.md`](ci.md) (opción a) y [`pre-commit-framework.md`](pre-commit-framework.md) (opción b).

## 4 · CI/CD — GitHub Actions (por repositorio)

Comenta el resultado en cada Pull Request y puede fallar el check si el veredicto es BLOCK:
```yaml
# .github/workflows/fallout.yml, en tu-proyecto
name: Blast Radius Check
on: [pull_request]
permissions:
  contents: read
  pull-requests: write
jobs:
  fallout:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }   # obligatorio: fallout necesita el historial de la rama base
      - uses: emilymontec/fallout@main
```
Plantilla lista para copiar: [`examples/github-actions/fallout.yml`](../examples/github-actions/fallout.yml).
Inputs disponibles (`fail-on-block`, `compare`, `config`, `run-tests`...), qué pasa en PRs de forks, y cómo
permitir el acceso desde un repo privado: [`ci.md`](ci.md).

## 5 · Publicar el paquete (para distribuirlo a otros, no para usarlo vos)

Esto es distinto a los pasos 1-4: hace falta solo si vas a publicar fallout en el registro de npm para que
cualquiera lo instale con `npm install -g fallout` sin clonar el repo. Hoy el paquete está marcado
`"private": true` a propósito. Checklist completo (elegir licencia, `npm publish`, badges):
[`publishing.md`](publishing.md).

## Comparación rápida

| | Instalación | Dispara en | Requiere |
| --- | --- | --- | --- |
| 2 · `npm link` | por máquina | cuando vos corrés `fallout` | nada |
| 3a · `install-hook` | por repositorio | cada `git commit` | nada |
| 3b · pre-commit.com | por repositorio, declarativo | cada `git commit` | framework `pre-commit` instalado |
| 4 · GitHub Actions | por repositorio | cada Pull Request | repo en GitHub |
| 5 · `npm publish` | global (registro de npm) | — (es solo distribución) | decidir licencia |

Los pasos 2 a 4 se pueden combinar sin conflicto: el hook atrapa el problema antes del commit, el CI lo
confirma en el PR aunque alguien haga `--no-verify`.
