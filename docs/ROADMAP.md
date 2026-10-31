# Roadmap: fallout v0.3 → v1.0

Objetivo: pasar de "demo de hackathon" a herramienta instalable y confiable
para uso diario en equipos pequeños. Sin depender únicamente de IBM Bob —
los agentes de IA son intercambiables (Claude API, Bob, Llama local).

Estado de cada fase: `[ ]` pendiente · `[~]` en progreso · `[x]` listo.

---

## Fase 0 — Setup de proyecto `[x]`

- [x] Reestructurar carpetas: `src/core/`, `src/utils/`, `src/agents/`, `src/output/`, `tests/`, `examples/`
- [x] Tests automatizados con el test runner nativo de Node (`node --test`) — sin dependencias nuevas
- [x] GitHub Actions: corre los tests en cada push/PR (Node 18.x y 20.x)

## Fase 1 — Instalable `[x]`

- [x] `package.json` con metadata completa (`bin` dual `fallout`/`guardian`, `repository`, `license`, `keywords`)
- [x] CLI reescrito con `commander` (antes: parseo manual de argumentos) — mismos comandos, mismo comportamiento, `--help` autogenerado
- [x] Verificado con `npm link`: `fallout --help` y `guardian --help` funcionan como comando global
- [x] README actualizado con instalación + quick start

## Fase 2 — Salida flexible `[x]`

- [x] `src/output/`: `OutputFactory` + `MarkdownFormatter`, `JsonFormatter`, `HtmlFormatter`, `GitHubFormatter` (interfaz común `format(result)`)
- [x] `fallout analyze --output text|markdown|json|html|github` (`--json` sigue como atajo) y `--quiet`
- [x] JSON con `schemaVersion`, `summary` y `findings` con evidencia `archivo:línea`; contrato en `RESULT_SCHEMA` validado en los tests
- [x] Tests de cada formato (incluye escapado de HTML y límite de 65 536 caracteres de un comentario de GitHub)

## Fase 3 — Configuración de proyecto `[x]`

- [x] `fallout.config.json` (`ignorePatterns`, `languages`, `blockingRisk`, `customRules.apiFiles` / `coreFiles`) con validación y errores claros
- [x] Jerarquía: flags de CLI > config file > defaults (`--config`, `--no-config`, `--ignore-patterns`, `--languages`, `--blocking-risk`)
- [x] `docs/configuration.md` con ejemplos por tipo de proyecto

## Fase 4 — Automatización local `[x]`

- [x] `fallout install-hook` → pre-commit hook que bloquea si el veredicto es BLOCK (`--force` reemplaza un hook ajeno con backup, `--uninstall`, respeta `core.hooksPath`)
- [x] Saltarlo una vez con `FALLOUT_SKIP=1` o `--no-verify`; si fallout mismo falla, avisa y deja pasar
- [x] `fallout analyze --compare <branch>` (con fallback a `origin/<branch>` y error claro si falta) y `--exit-code` (2 = BLOCK)
- [x] Tests: instalación, idempotencia, backup, y un `git commit` real bloqueado / permitido

## Fase 5 — CI/CD `[x]`

- [x] GitHub Action reusable (`action.yml`, composite): analiza el PR, escribe el resumen del job, comenta y falla el check en BLOCK
- [x] Comentario único y actualizable vía API REST (`fallout pr-comment`, sin dependencias), con degradación limpia en PRs de forks
- [x] Workflow propio (`.github/workflows/fallout.yml`), workflow para copiar (`examples/github-actions/`) y repo de práctica (`examples/ci-demo/`)
- [ ] Verificación en GitHub real: la action solo se probó simulando el paso de análisis y la API con un servidor falso; falta correrla en un PR de verdad

## Fase 6 — Agente: Context Digester `[x]`

- [x] Clasificador heurístico sin red (`src/agents/classify.mjs`): `library`/`api`/`cli`/`webapp`/`monorepo`/`unknown` a partir de `package.json`, dependencias y manifiestos de Python
- [x] Refinamiento opcional por IA (`--with-ai`): lee README/ARCHITECTURE/CONTRIBUTING/ADRs, pide JSON estricto, valida la respuesta y cae a la heurística ante cualquier falla
- [x] Motor de IA desacoplado (`src/agents/providers/`): `claude` (Anthropic API) por defecto si hay `$ANTHROPIC_API_KEY`, `ollama` local sin costo como alternativa, `none` para desactivarlo; `core/analyze.mjs` nunca importa `src/agents/`
- [x] El análisis se adapta al tipo detectado: `library` trata todo export como API pública (si no hay `customRules.apiFiles`), `monorepo` sube a HIGH un cambio que cruza paquetes
- [x] `fallout context` (comando standalone) y `analyze --with-ai` / `--project-type`; `fallout.config.json` gana sobre lo detectado

## Fase 7 — Agente: Impact Genealogist `[x]`

- [x] Cascada ponderada por profundidad: `touched[].cascade` sigue consumidores de 2º/3er orden (`cascadeDepth`, config/CLI) con peso `1/nivel`
- [x] Nueva razón de riesgo y finding `cascading-impact` (MEDIUM) cuando el score ponderado ≥ 2, aunque ningún consumidor directo rompa nada por sí solo
- [x] Los archivos de test nunca cuentan para el score

## Fase 8 — Agente: Test Oracle `[x]`

- [x] Detecta el framework de test del proyecto sin red (`node:test`/`jest`/`vitest`/`mocha`/`pytest`/`unittest`), mirando primero los tests existentes y luego las dependencias
- [x] Infiere dónde debe vivir el nuevo test copiando la convención de nombres que ya usa el proyecto
- [x] Prompt específico al cambio real (código + símbolos sin cobertura + un test existente como referencia de estilo) — nunca una plantilla genérica
- [x] Sin IA: entrega el prompt listo para pegar. Con `--with-ai`: código real; `--apply` lo escribe solo si el archivo no existe
- [x] `fallout generate-tests` (`--limit`, `--apply`, `--with-ai`)

## Fase 9 — Agente: Fix Verifier `[x]`

- [x] Aplica el patch en un `git worktree` temporal y detached — el checkout del desarrollador nunca se toca
- [x] Corre los tests del proyecto (mismo detector que `--run-tests`) y vuelve a correr `fallout analyze` para confirmar que no introduce un BLOCK nuevo
- [x] 100% determinístico, sin proveedor de IA — igual que el resto de `core/`
- [x] `fallout verify-fix` (`--patch`, `--base`, `--skip-tests`, `--keep`, `--output json`), código de salida 1 si no se verifica

## Fase 10 — Historial y memoria `[x]`

- [x] `.guardian/history.json`: cada `analyze` (salvo `--no-history`) guarda un resumen compacto de la corrida; ventana rotativa de 200, best-effort (nunca rompe el análisis)
- [x] Insights deterministas, sin IA: razones agrupadas por categoría (`classifyReason`), archivos reincidentes, racha de veredictos (`computeInsights`)
- [x] `fallout history` (`--window`, `--clear`, `--output json`)

## Fase 11 — Dashboard `[x]`

- [x] `DashboardFormatter` (`src/output/dashboard.mjs`), construido sobre el mismo enfoque del `HtmlFormatter` de la Fase 2: un archivo, sin scripts, CSP sin red
- [x] Conteo de veredictos, línea de tiempo, razones más comunes y archivos reincidentes — mismos insights que `fallout history`, solo que renderizados
- [x] `fallout dashboard` (`--window`, `--open`), con un estado vacío claro si todavía no hay historial

## Fase 12 — Documentación completa `[x]`

- [x] `docs/architecture.md`: diagrama de componentes (mermaid), flujo de un `analyze`, tabla de puntos de extensión
- [x] `docs/api.md`: API programática real (`src/index.mjs`, 62 exports), cada snippet corrido de verdad contra un repo temporal — no inventado
- [x] `docs/examples/`: API REST, librería, monorepo y full-stack, cada uno con la salida real de `fallout analyze` sobre un cambio concreto
- [x] `CONTRIBUTING.md` mejorado: pasos explícitos para abrir un PR + checklist de testing (incluye el bug de `NODE_TEST_CONTEXT`/`npm_*` de la Fase 9)

## Fase 13 (bonus) — Extensión de VS Code `[x]`

- [x] `vscode-extension/`: status bar con el último veredicto, vista de árbol "Blast radius" (archivos tocados → consumidores directos → cascada), comandos (`fallout: Analyze changes`, `Show findings`, `Open dashboard`)
- [x] Lógica pura separada de la API de `vscode` (`src/falloutRunner.js`, sin `require("vscode")`) — testeada con `node --test`, 10/10
- ⚠️ `src/extension.js` (la integración real con la API de VS Code) no se pudo cargar ni probar en este entorno — no hay un host de VS Code disponible. Escrita contra la API documentada, pero sin verificar en vivo.

## Fase 14 (bonus) — Integración con pre-commit.com `[x]`

- [x] `.pre-commit-hooks.yaml`: registra `fallout` como hook `language: node`, `entry: fallout analyze --working --quiet --exit-code`
- [x] Esquema validado (claves requeridas, `pass_filenames: false`) con el propio parser `yaml` del proyecto
- ⚠️ No se pudo instalar el framework `pre-commit` en este entorno (requiere red) para un `pre-commit run` real de extremo a extremo

## Fase 15 (bonus) — Publicación npm `[x]`

- [x] `package.json`: `main`/`exports`/`files` listos — el paquete publicado baja de 71 a 32 archivos (`npm pack --dry-run`, sin red)
- [x] `docs/publishing.md`: checklist completo de publicación, badges sugeridos
- ⚠️ `"private": true` y `"license": "UNLICENSED"` quedan sin tocar a propósito: elegir licencia y decidir publicar de verdad es una decisión del dueño del proyecto, no algo para resolver en automático

## Decisiones de diseño tomadas en el camino

- **Node 18+, ESM nativo, cero dependencias pesadas.** Se usó el test runner
  de Node (`node --test`) en vez de Jest para no cargar el proyecto con
  devDependencies — ya es el mismo patrón usado en el demo de video
  (`tests/pricing.test.js`).
- **`UNLICENSED` por ahora.** El README dice explícitamente que fallout es
  de uso privado; si más adelante se decide abrir el repo, cambiar a MIT es
  un cambio de una línea en `package.json`.
- **HTML sin Chart.js ni Handlebars.** El informe HTML es un solo archivo con CSS incrustado, barras de
  riesgo en CSS puro y una Content-Security-Policy que prohíbe scripts y red: se puede abrir o adjuntar a un
  PR sin riesgo, y no suma dependencias. Cuando exista el dashboard (Fase 11) se decide si hace falta una
  librería de gráficos.
- **Validación de config y de schema a mano.** Un validador de ~40 líneas en vez de `ajv`: el proyecto sigue
  con solo `commander` y `yaml` como dependencias.
- **`blockingRisk` cambia el veredicto, no el riesgo.** El nivel (LOW/MEDIUM/HIGH) siempre se reporta con
  honestidad; solo el umbral que lo convierte en BLOCK es configurable.
- **Bug real encontrado y corregido en el camino:** correr `npm test` (u otro comando que use
  `node --test`) *dentro* de un proceso que ya es `npm test`/`node --test` hereda `NODE_TEST_CONTEXT`
  (y variables `npm_*`), y Node se niega a correr los tests anidados — reportando éxito sin haber
  corrido nada. `cleanSpawnEnv()` (`src/utils/util.mjs`) limpia esas variables antes de cualquier
  `spawnSync` de los tests del proyecto, tanto en `--run-tests` como en `verify-fix`.
- **El historial guarda un resumen, no el reporte completo.** `report.json` ya tiene el detalle de la
  corrida actual; `history.json` es para ver tendencia entre corridas, así que solo guarda lo que hace
  falta para eso (veredicto, razones, archivos tocados) — mantiene el archivo chico incluso con 200 entradas.
- **`classifyReason` depende del texto exacto de las razones en `core/analyze.mjs`.** Es la forma más
  simple de convertir texto libre en categorías contables sin IA; el riesgo es que si cambia la redacción
  de una razón, hay que actualizar el regex correspondiente — documentado con un comentario en el código.
- **Fix Verifier no usa IA.** Aplicar un patch, correr tests y volver a analizar es 100% mecánico; meter
  un modelo ahí solo añadiría latencia y una fuente más de fallo sin necesidad.
- **La IA nunca decide sola.** El digester solo clasifica el tipo de proyecto; la decisión de riesgo
  sigue siendo 100% de `core/analyze.mjs`. Si el proveedor falla, se usa la heurística sin preguntar:
  el mismo principio de "fail open" del hook de pre-commit.
- **`core/analyze.mjs` no importa `src/agents/`.** Solo recibe un objeto plano (`opts.context`); así se
  garantiza que cambiar o quitar el proveedor de IA nunca puede romper el motor determinístico.
- **El hook falla abierto, el CI falla cerrado.** Un hook que se rompe no debe impedir trabajar (avisa y deja
  pasar); en CI un error de la herramienta sí falla el job (código 1), y el BLOCK es un código distinto (2).
- **Comando dual `fallout` / `guardian`.** El paquete se llama `fallout`
  pero el binario interno siempre se llamó `guardian`; en vez de romper lo
  que ya usabas, ambos nombres apuntan al mismo CLI.
- **Los agentes de IA (Fases 6-9) no dependen de un único proveedor.**
  Bob 2.0 sigue siendo el flujo principal para el hackathon, pero el motor
  de cada agente se escribe para aceptar cualquier backend (Claude API,
  Llama local vía Ollama) — así fallout no queda atado a un solo producto.
- **El paso de entrega a un agente (`prompt`/`install-modes`) se generalizó más allá de Bob.** El motor
  y los agentes de la Fase 6-9 ya aceptaban cualquier proveedor de IA; lo único que seguía atado a Bob era
  el formato de salida de este último paso. `buildPrompt` ahora es agnóstico de agente por defecto
  (`agent: "bob"` para la redacción y convención de ramas exactas de Bob) e `install-modes --target
  agents-md` escribe una sección en `AGENTS.md` (markdown plano, sin el esquema YAML propio de Bob) que
  cualquier agente que lea ese archivo entiende. Ninguno de los dos caminos es obligatorio para que el
  otro funcione. `modes.mjs` no tenía tests dedicados antes de este cambio — ahora sí (`tests/modes.test.mjs`).
- **Bug real encontrado al generalizar (y corregido):** un `git worktree` comparte `.git/hooks` con el
  repositorio principal, así que si un proyecto tenía `fallout install-hook` instalado, el commit interno
  de `verify-fix` (Fase 9) disparaba ese mismo hook, que volvía a analizar el mismo patch y rechazaba el
  commit — `verify-fix` fallaba con un error de git en vez de devolver su propio veredicto. El commit
  interno de `fix-verifier.mjs` ahora usa `--no-verify` (es un paso interno de la propia verificación, no
  un commit real del desarrollador), con test de regresión.
