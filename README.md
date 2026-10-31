# fallout

Guardián de blast-radius y arquitectura para pull requests. Hace el análisis determinístico por su cuenta y se lo entrega a **cualquier agente de IA que uses** (Claude Code, Cursor, Copilot, Aider, Codex CLI...) — incluido **IBM Bob**, con quien nació en su hackathon, pero no es exclusivo de él. Es un proyecto de uso privado: no se despliega ni se publica en ningún servicio externo.

Una revisión de código normal solo mira el diff. El daño de un cambio casi siempre vive fuera de él: otros módulos que importan lo que cambió, documentación y especificaciones OpenAPI que siguen describiendo el comportamiento anterior, configuración, y decisiones de arquitectura que el cambio contradice sin que nadie lo note. `fallout` encuentra esos candidatos con evidencia concreta (archivo y línea), en cualquier proyecto local con git, sin necesidad de configurarlo antes. A partir de ahí, tu agente de IA hace lo que un script no puede: lee la documentación de arquitectura, reparte el trabajo en tres roles especializados (en paralelo, si tu agente lo soporta), escribe las pruebas que faltan y propone la corrección.

```
fallout scan <carpeta>     ->  tabla de riesgo para cada proyecto de la carpeta
fallout prompt             ->  análisis + mensaje listo para pegar en tu agente de IA
tu agente de IA             ->  3 roles (en paralelo si se puede) -> veredicto + rama con la corrección
```
`fallout prompt` genera un mensaje agnóstico de agente por defecto. `fallout prompt --agent bob` da la
redacción exacta y la convención de ramas de IBM Bob; `fallout install-modes` instala los modos nativos de
Bob (`--target bob`, por defecto) o una sección en `AGENTS.md` que cualquier agente puede leer
(`--target agents-md`) — ver [`agents.md`](docs/agents.md#entrega-a-un-agente-de-ia-prompt-e-install-modes).

## Qué detecta (JavaScript/TypeScript y Python, cualquier estructura de carpetas)
- Exportaciones eliminadas y funciones cuya firma cambió, si algún otro archivo todavía las usa (incluso a través de reexportaciones tipo barrel o `__init__`).
- Campos de modelos eliminados (Django, SQLAlchemy, Prisma) que aún se referencian en otro lugar.
- Valores que el cambio quitó (ids, prefijos, claves) y que la documentación, las especificaciones, la configuración o el código de otros archivos todavía dan por hechos.
- Diferencias entre el código y su especificación OpenAPI: rutas que se quitaron pero siguen documentadas, rutas nuevas que no se documentaron.
- Variables de entorno nuevas que faltan en `.env.example`.
- Módulos que cambiaron y a los que ningún test llega; opcionalmente corre los tests del propio proyecto con `--run-tests`.

## Instalación

`fallout` es de uso privado — no está publicado en el registro de npm — pero se instala como
comando global igual que cualquier paquete:

```bash
git clone https://github.com/emilymontec/fallout.git
cd fallout
npm install
npm link              # deja disponibles los comandos `fallout` y `guardian` en cualquier carpeta
```

Para actualizar más adelante: `git pull` dentro de la carpeta `fallout` (el link se mantiene).

## Primeros pasos
```bash
fallout install-modes                  # una vez: deja los modos de Bob listos (o --target agents-md para cualquier otro agente)
fallout scan "/ruta/a/tus/proyectos"
fallout prompt --repo "/ruta/a/tu-proyecto" --copy
```
`fallout` y `guardian` son el mismo comando — usa el que prefieras.
Si no corriste `npm link`, cualquier comando funciona igual anteponiendo `node bin/guardian.mjs` desde la carpeta del proyecto.

Guía completa, paso a paso: [`docs/GUIA_DE_USO.md`](docs/GUIA_DE_USO.md). Roadmap del proyecto: [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Comandos
```
fallout analyze [--repo DIR] [--base RAMA | --working | --last N] [--run-tests]
                [--compare RAMA] [--project-type TIPO] [--cascade-depth N] [--with-ai]
                [--output text|markdown|json|html|github] [--quiet] [--exit-code]
fallout scan DIR [--depth 2] [--run-tests]
fallout prompt [--repo DIR] [--copy]
fallout install-modes [--project DIR]
fallout install-hook [--repo DIR] [--force | --uninstall]
fallout pr-comment [--file informe.md] [--pr N] [--repo dueño/repo]
fallout context [--repo DIR] [--with-ai] [--ai-provider claude|ollama|none] [--output text|json]
fallout generate-tests [--repo DIR] [--with-ai] [--apply] [--limit N]
fallout verify-fix --patch fix.patch [--repo DIR] [--base REF] [--skip-tests] [--keep]
fallout history [--repo DIR] [--window N] [--clear] [--output text|json]
fallout dashboard [--repo DIR] [--window N] [--open]
```
`analyze`, `scan` y `prompt` aceptan además los flags de configuración (`--config`, `--no-config`,
`--ignore-patterns`, `--languages`, `--blocking-risk`). Ayuda de cualquier comando: `fallout <comando> --help`.

## Agentes de IA (opcionales)
El motor es siempre local y determinístico. El **Context Digester** clasifica el proyecto
(`library`/`api`/`cli`/`webapp`/`monorepo`) y, si lo detecta como `library`, trata todo export como API
pública; si es `monorepo`, un cambio que cruza paquetes sube a HIGH.
```bash
fallout context --repo .              # heurística, sin red, siempre disponible
fallout analyze --with-ai             # + un proveedor de IA (claude o ollama local), opt-in
fallout analyze --project-type library  # o decláralo tú mismo
```
El proveedor es intercambiable (`--ai-provider claude|ollama|none`, o `ai.provider` en la config) y el
motor de análisis nunca lo importa directamente. Si falla, avisa y sigue con la heurística. Más allá del
primer nivel, `--cascade-depth` controla cuántos saltos de consumidores indirectos se rastrean y se
ponderan en el riesgo (Fase 7).

`fallout generate-tests` propone tests para lo que quedó sin cobertura (sin IA: un prompt listo para
pegar; con `--with-ai`: código real, en el framework que ya usa el proyecto). `fallout verify-fix` aplica
un patch en un `git worktree` temporal —tu checkout nunca se toca—, corre los tests y vuelve a analizar
para confirmar que no deja un BLOCK nuevo (Fases 8 y 9). Detalles: [`docs/agents.md`](docs/agents.md).

## Historial y dashboard
Cada `analyze` (salvo `--no-history`) guarda un resumen en `.guardian/history.json`. `fallout history`
muestra razones y archivos que se repiten; `fallout dashboard` genera `.guardian/dashboard.html` —un
archivo navegable, sin red ni scripts, con la tendencia de veredictos a lo largo del tiempo. Detalles:
[`docs/history-and-dashboard.md`](docs/history-and-dashboard.md).

## Documentación completa
[`docs/architecture.md`](docs/architecture.md) (componentes y flujo), [`docs/api.md`](docs/api.md) (usar
fallout como librería), [`docs/examples/`](docs/examples/) (API REST, librería, monorepo, full-stack con
salida real). Extras: [`vscode-extension/`](vscode-extension/) (status bar + vista de árbol para VS Code,
sin probar en vivo en este entorno), [`.pre-commit-hooks.yaml`](docs/pre-commit-framework.md)
(integración con el framework pre-commit), [`docs/publishing.md`](docs/publishing.md) (checklist para
publicar en npm).

## Automatización
```bash
fallout install-hook                       # bloquea el commit si el veredicto es BLOCK (FALLOUT_SKIP=1 para saltarlo)
fallout analyze --compare main --exit-code # exit 2 si BLOCK: úsalo en cualquier pipeline
```
En GitHub, `uses: emilymontec/fallout@main` comenta el resultado en cada Pull Request (un solo comentario que se
actualiza) y falla el check si hay BLOCK. Detalles, inputs y limitaciones: [`docs/ci.md`](docs/ci.md).
Ejemplo listo para practicar: [`examples/ci-demo`](examples/ci-demo).

## Formatos de salida
`--output` elige lo que se imprime; `--json` sigue funcionando como atajo de `--output json`. Además del
formato pedido, siempre quedan `report.md` y `report.json` en `.guardian/` (y `report.html` / `report.github.md`
si ese fue el formato).

| `--output` | Qué es |
| --- | --- |
| `text` (defecto) / `markdown` | informe en Markdown para leer en la terminal |
| `json` | resultado completo + `schemaVersion`, `summary` y una lista plana `findings` con evidencia `archivo:línea` (contrato: `src/output/schema.mjs`) |
| `html` | un solo archivo navegable (veredicto, hallazgos, blast radius, tests). Sin scripts ni recursos externos |
| `github` | comentario listo para un Pull Request, con un marcador oculto para actualizar el mismo comentario |

```bash
fallout analyze --output json --quiet > resultado.json     # --quiet: solo el resultado, sin líneas de estado
fallout analyze --output html --quiet > informe.html
fallout analyze --base main --output github --quiet | gh pr comment 42 --body-file -
```

Ejemplo (`--output github`):
```
**Verdict:** 🔴 **BLOCK** · **Risk:** HIGH
| | Finding | Where |
| 🔴 | Signature of `calculateTotal` changed: (items) → (items, currency) | `src/checkout.js:1`<br>`src/checkout.js:3` |
| 🟠 | No test reaches `src/pricing.js` (`calculateTotal`) | `src/pricing.js` |
```

## Configuración (opcional)
Sin configuración funciona igual. Para ajustar un proyecto, crea `fallout.config.json` en su raíz:
```json
{ "ignorePatterns": ["dist", "*.snap"], "languages": ["javascript", "python"], "blockingRisk": "HIGH",
  "customRules": { "apiFiles": ["src/api/*"], "coreFiles": ["src/core/*"] } }
```
Prioridad: **flags de la CLI > archivo > valores por defecto**. Un archivo inválido detiene la ejecución con un
mensaje claro. Todas las claves, la sintaxis de patrones y ejemplos por tipo de proyecto: [`docs/configuration.md`](docs/configuration.md).

## Desarrollo
```bash
npm test          # corre la suite de tests (node --test, sin dependencias extra)
npm run test:watch
```
Guía para contribuir: [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Cómo está pensado
El programa nunca escribe dentro de los proyectos que analiza salvo por una carpeta oculta, `.guardian/`, que se ignora automáticamente para git; `scan` ni siquiera toca eso, guarda todo en la carpeta `reports/` de este mismo repositorio. Los cuatro roles (para cualquier agente, no solo Bob) siguen el mismo principio de mínimo privilegio que el resto del diseño: el analista solo lee y ejecuta comandos, el guardián de documentación edita únicamente docs y especificaciones, el sintetizador de pruebas edita únicamente archivos de test, y el código de producción nunca se modifica directamente — solo se propone como un parche que una persona decide aplicar o no (verificable antes con `fallout verify-fix`, Fase 9). Las correcciones tampoco tocan la rama original: siempre quedan en una rama nueva, `fallout/fix/<rama>` (`bob/guardian-fix/<rama>` con `--agent bob`).

## Estructura
```
bin/            el comando de línea de comandos (fallout / guardian)
src/core/       el motor de análisis (git, lenguajes, config, reporte, hook, entrega a un agente de IA)
src/ci/         cliente de la API de GitHub para el comentario del PR
action.yml      GitHub Action reutilizable
src/agents/     Context Digester, Test Oracle, Fix Verifier + proveedores de IA intercambiables
src/utils/      utilidades compartidas
src/agents/     agentes de IA (en construcción, ver docs/ROADMAP.md)
src/output/     formatos de salida: text, JSON, HTML, GitHub Markdown, dashboard (OutputFactory)
tests/          suite de tests (node --test)
examples/       proyectos de ejemplo para practicar o grabar demos
docs/           guía de uso y roadmap
estilos/        hoja de estilos de la página informativa (estilos/estilos.css)
index.html      página informativa del proyecto
.bob/           modos de Bob ya instalados para este mismo proyecto (si corriste install-modes --target bob)
AGENTS.md       instrucciones para cualquier agente de IA (si corriste install-modes --target agents-md)
```

## Límites honestos
Es análisis estático basado en heurísticas: encuentra candidatos con evidencia (archivo y línea), no demuestra que algo vaya a romperse. No resuelve alias de rutas en monorepos complejos, imports que se construyen en tiempo de ejecución, ni dependencias entre repositorios distintos. Para eso está tu agente de IA (Bob o cualquier otro): lee lo que el script no puede ver y razona sobre ello.
