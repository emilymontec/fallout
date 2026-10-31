# Automatización: hook local y GitHub Actions

## 1. Hook de pre-commit (Fase 4)

```bash
cd mi-proyecto
fallout install-hook            # instala .git/hooks/pre-commit (respeta core.hooksPath y worktrees)
fallout install-hook --uninstall
```

Antes de cada `git commit` el hook corre `fallout analyze --working --exit-code` sobre lo que estás por confirmar:

| Veredicto | Qué pasa |
| --- | --- |
| OK / REVIEW | el commit sigue (REVIEW no bloquea) |
| BLOCK | el commit se rechaza y se imprime la evidencia `archivo:línea` |
| fallout falla (config rota, instalación movida) | **avisa y deja pasar**: un problema de la herramienta nunca atrapa al desarrollador |

Saltarlo una vez: `FALLOUT_SKIP=1 git commit ...` (o el estándar `git commit --no-verify`).
Si ya tienes otro hook de pre-commit, `install-hook` se niega a pisarlo; con `--force` lo reemplaza y
guarda el tuyo como `pre-commit.fallout-backup` (`--uninstall` lo restaura).
El umbral que bloquea se ajusta con `blockingRisk` en `fallout.config.json` ([configuración](configuration.md)).

## 2. Comparar contra una rama (Fase 4)

```bash
fallout analyze --compare main            # alias explícito de --base; cae a origin/main si no hay main local
fallout analyze --compare main --exit-code   # exit 0 = OK/REVIEW, 2 = BLOCK, 1 = error de la herramienta
```
Solo se lee el diff contra el punto de ancestro común (`merge-base`), así que el costo depende del tamaño del
cambio, no del historial. Si la rama no existe, el error dice cómo arreglarlo (`fetch-depth: 0` en CI).

## 3. GitHub Actions (Fase 5)

Copia [`examples/github-actions/fallout.yml`](../examples/github-actions/fallout.yml) a
`.github/workflows/fallout.yml` del repo que quieras proteger:

```yaml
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
        with: { fetch-depth: 0 }        # obligatorio
      - uses: emilymontec/fallout@main
```

Qué hace la action (`action.yml` en la raíz de este repo):
1. Instala fallout (solo `commander` y `yaml`) y analiza el PR contra `origin/<rama base>`.
2. Escribe el informe en el **resumen del job** y lo publica como **un único comentario del PR**; en los
   siguientes pushes edita ese mismo comentario (lo reconoce por un marcador oculto).
3. Falla el check si el veredicto es BLOCK (`fail-on-block: "false"` para solo informar).

| Input | Defecto | Para qué |
| --- | --- | --- |
| `compare` | `origin/<base del PR>` | otra rama o ref |
| `fail-on-block` | `true` | fallar el job en BLOCK |
| `comment` | `true` | publicar/actualizar el comentario |
| `config` | — | otro `fallout.config.json` |
| `run-tests` | `false` | correr también los tests del proyecto |
| `github-token` | `github.token` | token para comentar |
| `node-version` | `20` | versión de Node |

Outputs: `verdict` (`OK`/`REVIEW`/`BLOCK`) y `risk`.

### Limitaciones a tener en cuenta
- **PRs desde forks:** el token es de solo lectura y el comentario no se puede publicar. fallout lo avisa y
  el informe queda en el resumen del job; el check sigue funcionando.
- **Este repositorio es privado:** para usar `emilymontec/fallout@main` desde otro repo, en este repo ve a
  *Settings → Actions → General → Access* y permite el acceso desde repositorios de tu cuenta.
- Para fijar una versión estable, usa un tag o un SHA en lugar de `@main`.
- El comentario por API está probado con un servidor simulado; la acción completa solo se puede verificar de
  verdad en GitHub (ver `examples/ci-demo`).

### Comentar desde tu propio pipeline
```bash
fallout analyze --compare origin/main --output github --quiet > report.md
GITHUB_TOKEN=... fallout pr-comment --file report.md --pr 42 --repo dueño/repo
```
