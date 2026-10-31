# API programática

`fallout` también se puede usar como librería de Node, sin pasar por la CLI:

```js
import { analyze, renderMarkdown } from "fallout";
// o, dentro del propio repo: import { analyze } from "./src/index.mjs";

const r = analyze("/ruta/al/repo", { base: "main" });
console.log(r.verdict, r.risk);
console.log(renderMarkdown(r));
```

Todo lo que exporta `src/index.mjs` es la superficie pública estable — lo que no está ahí (funciones
internas de cada archivo) se puede reorganizar sin que cuente como cambio incompatible.
[`tests/api.test.mjs`](../tests/api.test.mjs) corre exactamente estos ejemplos, así que esta página nunca
queda desactualizada respecto al código.

## Motor de análisis

### `analyze(repoInput, opts?) -> AnalysisResult`
El corazón de fallout. `repoInput` es cualquier ruta dentro de un repositorio git (no hace falta que sea
la raíz). `opts`:

| Opción | Tipo | Qué hace |
| --- | --- | --- |
| `base` | string | comparar contra esta rama/ref (cae a `origin/<rama>` si no existe localmente) |
| `working` | boolean | analizar solo cambios sin confirmar |
| `last` | number | comparar contra `HEAD~N` |
| `runTests` | boolean | correr además la suite de tests del proyecto |
| `resolvedConfig` | `{config, file}` | salida de `resolveConfig()`; si se omite, usa los defaults |
| `context` | objeto | salida de `digestContext()` (Fase 6); alimenta `projectType` si `cfg.projectType` no está fijado |
| `writeExclude` | boolean | si escribir `.guardian/` a `.git/info/exclude` (default `true`) |

Con nada que comparar devuelve `{ skipped: true, reasons: [...] }` en vez de lanzar una excepción —
revisá siempre `r.skipped` antes de leer el resto de los campos.

```js
import { analyze } from "fallout";
const r = analyze(".", { base: "main" });
if (r.skipped) { console.log(r.reasons[0]); }
else { console.log(`${r.verdict} (${r.risk})`, r.reasons); }
```

Forma del resultado (campos principales — ver [`src/output/schema.mjs`](../src/output/schema.mjs) para
el contrato completo de la versión JSON): `verdict` (`OK`/`REVIEW`/`BLOCK`), `risk`, `reasons[]`,
`touched[]` (archivos con exports tocados, cada uno con `.consumers[]`, `.indirect[]`, `.cascade`),
`breaking.{removedExports,signatureChanges,removedFields,removedRoutes}`, `stale[]`, `spec`, `env`,
`coverage`, `tests`, `projectType`, `config`.

### `resolveConfig({root, cli?}) -> {config, file, sources}`
Lee `fallout.config.json` (o el que indiques) y lo combina con overrides tipo CLI, con la misma
precedencia que usa el comando `analyze`. Ver [`configuration.md`](configuration.md) para el esquema
completo.

```js
import { resolveConfig, analyze } from "fallout";
const { config } = resolveConfig({ root: ".", cli: { blockingRisk: "medium" } });
const r = analyze(".", { resolvedConfig: { config, file: null } });
```

## Formatos de salida

### `OutputFactory.create(formato) -> {name, ext, format(r)}`
`formato` es uno de `FORMATS` (`"text" | "markdown" | "json" | "html" | "github"`).

```js
import { analyze, OutputFactory, FORMATS } from "fallout";
const r = analyze(".");
for (const name of FORMATS) console.log(name, OutputFactory.create(name).format(r).length);
```

### `validateResult(jsonResult) -> string[]`
Valida un resultado ya serializado a JSON contra `RESULT_SCHEMA`; un array vacío significa válido.

### `DashboardFormatter` (Fase 11)
No está en `OutputFactory` porque no renderiza un `AnalysisResult` sino un historial:
```js
import { loadHistory, DashboardFormatter } from "fallout";
const entries = loadHistory(".guardian");
const html = new DashboardFormatter({ version: "1.0.0" }).format({ project: "mi-app", entries });
```

## Historial (Fase 10)

```js
import { analyze, recordEntry, loadHistory, computeInsights } from "fallout";
const r = analyze(".");
if (!r.skipped) recordEntry(".guardian", r);
const insights = computeInsights(loadHistory(".guardian"), { window: 30 });
console.log(insights.topReasons, insights.topFiles, insights.currentStreak);
```

## Agentes (opcionales — ver [`agents.md`](agents.md) para el detalle de cada uno)

```js
import { listFiles, makeReader, digestContext, resolveProvider, proposeTests, verifyFix } from "fallout";

// Context Digester (Fase 6) — heurística sin IA si provider es null
const digest = await digestContext({ files: listFiles("."), read: makeReader("."), provider: null });

// con un proveedor (opcional)
const provider = resolveProvider({ cli: { provider: "ollama" } }); // o lanza ProviderError
const withAi = await digestContext({ files: listFiles("."), read: makeReader("."), provider });

// Test Oracle (Fase 8)
const r = analyze(".");
const proposal = await proposeTests({ files: listFiles("."), read: makeReader("."), targets: r.coverage.uncoveredChanged, provider: null });

// Fix Verifier (Fase 9) — sin IA, aplica en un git worktree temporal
const verdict = await verifyFix({ repoInput: ".", patchFile: "./fix.patch" });
console.log(verdict.ok, verdict.analysis.verdict);
```

## Errores

- `ConfigError` (`src/core/config.mjs`) — `fallout.config.json` inválido o flags de config contradictorios.
- `ProviderError` (`src/agents/providers/errors.mjs`) — `.code` es `"no-credentials" | "api-error" | "network" | "bad-response" | "unknown-provider"`.
- `VerifyError` (`src/agents/fix-verifier.mjs`) — `.code` es `"no-patch" | "patch-failed" | "empty-patch" | "worktree-failed"`.

Ninguna de estas tres se lanza desde `analyze()` por un problema de un agente: los agentes son aditivos y
sus fallos nunca deben tumbar el análisis determinístico que sí tiene que terminar siempre.
