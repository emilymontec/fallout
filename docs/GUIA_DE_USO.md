# Guía de uso (paso a paso)

## Qué hace, en una frase
Mira los cambios de un proyecto (una rama, o lo que aún no has guardado con commit) y te dice **qué otras
partes pueden romperse por ese cambio**: otros archivos que lo usan, rutas de API sin documentar,
variables de entorno nuevas, código sin tests. Lleva la cuenta de eso a lo largo del tiempo, y prepara a
un agente de IA para que termine la revisión.

## Antes de empezar
- Node.js 18 o más nuevo, y git.
- Tu proyecto debe ser un repositorio git con al menos un commit (`git init`, `git add .`,
  `git commit -m "inicio"`).

## Paso 1 · Instalar (una sola vez)
```bash
cd fallout
npm install
npm link
```
Esto deja disponibles los comandos `fallout` y `guardian` (son el mismo) en cualquier carpeta de tu
computadora. Si preferís no instalarlo así, reemplazá `fallout` por `node bin/guardian.mjs` en cada
ejemplo de esta guía, corriéndolo desde dentro de esta carpeta. Otras formas de instalarlo (hook de
pre-commit, GitHub Actions, publicarlo en npm): [`deployment.md`](deployment.md).

## Paso 2 · Tu primer análisis
```bash
cd /ruta/a/tu-proyecto
fallout analyze
```
Si no hay nada que comparar todavía, cambiá algo (sin hacer commit) o creá una rama y hacé un commit ahí.
Una corrida real, en un proyecto donde se le cambió la firma a una función sin actualizar quien la llama:
```
$ fallout analyze
Risk: 🔴 HIGH → BLOCK

Why:
- function signature changed and callers still use the old one
- 1 changed module(s) have no test that reaches them

## Breaking-change signals
- Signature of `calculateTotal` changed: `(items)` → `(items, currency)`. Callers: `src/checkout.js:1`, `src/checkout.js:3`

## Blast radius
### `src/pricing.js` (src)
Touched exports: `calculateTotal`
Same component: `src/checkout.js`

## Test coverage of the change
- No test reaches `src/pricing.js` (`calculateTotal`). Write one.
```
El resultado queda además en `.guardian/report.md` y `.guardian/report.json` (carpeta oculta que fallout
ignora automáticamente en git). Variantes útiles:
```bash
fallout analyze --compare main        # comparar explícitamente contra otra rama
fallout analyze --working              # solo lo que no confirmaste con commit todavía
fallout analyze --last 3                # los últimos 3 commits
fallout analyze --run-tests             # además correr los tests del propio proyecto
fallout analyze --output json           # o html, github, markdown
```
Qué significa cada veredicto:

| Veredicto | Significa |
| --- | --- |
| 🔴 BLOCK | Algo que el cambio quitó o modificó todavía lo usan otros archivos, o el riesgo configurado lo amerita. Revisar antes de fusionar. |
| 🟠 REVIEW | Hay partes que dependen del cambio, rutas/variables sin documentar, o código sin tests. |
| 🟢 OK | No se detectó impacto. |
| ⚪ NOTHING TO ANALYZE | No había nada que comparar (sin cambios). |

## Paso 3 · Analizar todos tus proyectos de una vez
```bash
fallout scan ~/Desktop/proyectos
```
Busca hasta 2 niveles de profundidad (`--depth 3` para más) y muestra una tabla ordenada por riesgo:
```
$ fallout scan ~/proyectos
[fallout] demo-guia: HIGH

| Project   | Risk    | Compared               | Files | Main reason |
| demo-guia | 🔴 HIGH | feature/moneda vs main | 1     | function signature changed and callers still use the old one |
```
El detalle de cada proyecto queda en `<carpeta-de-fallout>/reports/scan-<fecha>/<proyecto>/report.md` —
`scan` no escribe nada dentro de tus otros proyectos.

## Paso 4 · Que te avise solo (hook + CI)
```bash
cd tu-proyecto
fallout install-hook
```
A partir de ahí, un `git commit` con veredicto BLOCK se rechaza antes de guardarse (saltalo una vez con
`FALLOUT_SKIP=1 git commit`, o `--no-verify`). Para que además comente en cada Pull Request de GitHub, ver
[`deployment.md`](deployment.md) → sección 4.

## Paso 5 · Ver el tipo de proyecto detectado (opcional)
```bash
fallout context
```
```
Type: library (confidence 0.65, source: heuristic)
Why:
- package.json declares main/module/exports and is not private
```
Sin red, mirando solo `package.json` y manifiestos de Python. Con `--with-ai` además lee
README/ARCHITECTURE/CONTRIBUTING y lo refina con un proveedor de IA (opcional: `claude` u `ollama` local —
ver [`agents.md`](agents.md)). Si el proyecto es una librería, `fallout analyze --project-type library`
(o guardarlo en `fallout.config.json`) hace que cualquier export tocado se trate como API pública, aunque
nada dentro del repo lo use todavía.

## Paso 6 · Pedirle tests de lo que quedó sin cubrir
```bash
fallout generate-tests
```
```
Framework detected: node:test (package.json present, no test dependency found)
→ prompt only (no AI provider: paste this prompt into any assistant, or re-run with --with-ai):
  .guardian/suggested-tests/src__pricing.test.js.prompt.md (for src/pricing.js)
```
Sin `--with-ai` te deja un prompt listo para pegar en cualquier asistente. Con `--with-ai` escribe código
de test real, en el framework que ya usa tu proyecto; `--apply` lo guarda en su ubicación real (nunca pisa
un test que ya existe).

## Paso 7 · Verificar un parche antes de aplicarlo
Si vos (o un agente de IA) tienen un `.patch` propuesto para arreglar algo, `fallout verify-fix` lo aplica
en una copia temporal del repo —tu rama actual nunca se toca—, corre los tests, y vuelve a analizar:
```bash
fallout verify-fix --patch arreglo.patch
```
```
✗ NOT VERIFIED — arreglo.patch against 7f7d61f...
Tests: not run (skipped (--skip-tests))
Re-analysis: BLOCK (HIGH)
  - function signature changed and callers still use the old one
```
Código de salida 1 si no se verifica — se puede encadenar en un script o en CI antes de aplicar un fix.

## Paso 8 · Ver la tendencia a lo largo del tiempo
Cada `analyze` (salvo `--no-history`) queda registrado. Después de correrlo varias veces:
```bash
fallout history
```
```
3 run(s) recorded, summarizing the last 3.
Verdicts: OK 0 · REVIEW 0 · BLOCK 3
Current streak: 3x BLOCK

Most common reasons:
  - breaking-signature: 3/3 (100%)

Repeat offenders:
  - src/pricing.js: flagged 3x (3 BLOCK, 0 REVIEW)
```
```bash
fallout dashboard        # la misma información, como página HTML navegable en .guardian/dashboard.html
```

## Paso 9 · Dejar los modos del agente de IA disponibles (una sola vez)
```bash
fallout install-modes
```
Copia los roles (orquestador, solo lectura, documentación, tests) a la configuración global de tu agente
de IA, para que estén disponibles sin importar qué proyecto tengas abierto. Guarda una copia de seguridad
de tu archivo anterior. Reiniciá la ventana del agente después de correrlo. Si tu agente no lee
configuración global, `fallout install-modes --project /ruta/al/proyecto` la instala solo ahí.

## Paso 10 · Pasarle el caso al agente de IA
```bash
fallout prompt --copy
```
Hace el análisis, genera el mensaje de contexto (hallazgos, docs que debe leer, pasos a seguir) y lo copia
al portapapeles. Pegalo en tu agente con el rol orquestador — las correcciones de código de producción
nunca se aplican directamente: quedan como `.guardian/suggested-fix.patch` (que podés confirmar con el
Paso 7 antes de aplicarlo), y las de docs/tests en una rama nueva, sin tocar la tuya.

## Qué es automático y qué es manual
| Automático | Manual (no se puede automatizar) |
| --- | --- |
| Detectar qué comparar en cada proyecto | Decidir si aplicás el parche propuesto |
| Encontrar consumidores, rutas, env vars, tests | Aprobar los subagentes del agente de IA (lo exige él) |
| Analizar todos tus proyectos en un comando | Revisar y fusionar la rama de corrección |
| Registrar el historial y detectar patrones repetidos | Pegar el mensaje en el agente de IA |

## Si algo falla
- `is not inside a git repository`: hacé `git init`, `git add .`, `git commit -m "inicio"` en ese proyecto.
- `nothing to compare` / veredicto `NOTHING TO ANALYZE`: no hay cambios. Creá una rama, cambiá algo, o usá
  `--last 1`.
- Rutas con espacios: ponelas entre comillas.
- Los modos no aparecen en el agente de IA: reiniciá la ventana, o instalalos por proyecto (Paso 9).
- `--with-ai` avisa "no AI provider available": no hay `$ANTHROPIC_API_KEY` ni un `ollama` corriendo —
  fallout sigue con la clasificación heurística, no es un error.

## Límites (para no prometer de más)
Es análisis estático con heurísticas (JavaScript, TypeScript y Python): encuentra candidatos con archivo y
línea, no demuestra que algo se rompe. No resuelve alias de monorepos complejos ni imports construidos en
tiempo de ejecución, ni dependencias entre repositorios distintos. Para eso está el agente de IA: lee la
documentación y razona lo que el análisis estático no puede ver.

## Y después
Configurar fallout a tu proyecto: [`configuration.md`](configuration.md). Formas de desplegarlo (hook, CI,
publicarlo): [`deployment.md`](deployment.md). Casos completos por tipo de proyecto:
[`docs/examples/`](examples/). Usarlo como librería en vez de por la CLI: [`api.md`](api.md).
