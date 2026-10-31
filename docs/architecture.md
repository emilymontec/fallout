# Arquitectura

## Componentes

```mermaid
flowchart TB
  CLI["bin/guardian.mjs<br/>(commander: analyze, scan, prompt, context,<br/>generate-tests, verify-fix, history, dashboard,<br/>install-hook, install-modes, pr-comment)"]

  subgraph core["src/core/ — motor determinístico, sin red"]
    git["git.mjs<br/>diff, rama base, archivos trackeados"]
    lang["lang.mjs<br/>regex: exports/imports, rutas, env vars"]
    analyze["analyze.mjs<br/>grafo + breaking changes + riesgo"]
    config["config.mjs<br/>fallout.config.json, precedencia CLI>archivo>defaults"]
    report["report.mjs<br/>Markdown + escritura de reportes"]
    history["history.mjs<br/>.guardian/history.json + insights"]
    hook["hook.mjs<br/>pre-commit"]
    modes["modes.mjs<br/>roles del agente + prompt de contexto"]
  end

  subgraph output["src/output/ — formatos, todos desde el mismo análisis"]
    findings["findings.mjs<br/>lista plana con evidencia"]
    json["json.mjs + schema.mjs"]
    html["html.mjs"]
    dashboard["dashboard.mjs<br/>(Fase 11, sobre html.mjs)"]
    github["github.mjs<br/>comentario de PR"]
  end

  subgraph agents["src/agents/ — opcional, aditivo, nunca importado por core/"]
    providers["providers/<br/>claude · ollama · none"]
    digester["context-digester.mjs<br/>+ classify.mjs"]
    oracle["test-oracle.mjs"]
    verifier["fix-verifier.mjs<br/>(sin IA, git worktree)"]
  end

  CLI --> git & analyze & config & report & history & hook & modes
  analyze --> git
  analyze --> lang
  analyze --> config
  CLI --> output
  findings --> json & html & github
  html --> dashboard
  CLI -. "opts.context (objeto plano)" .-> agents
  agents -. "nunca" .-> core
  CLI --> agents
```

**Regla de dependencia, no negociable:** `core/analyze.mjs` nunca importa nada de `src/agents/`. Los
agentes le pasan a `analyze()` un objeto plano (`opts.context`, el resultado de `digestContext()`) — así
cambiar de proveedor de IA, o quitarlo por completo, no puede romper el motor determinístico. La prueba de
esto está en el código: `grep -r "agents" src/core/` no debería dar resultados fuera de comentarios.

## Flujo de un `fallout analyze`

1. **`git.mjs`** resuelve qué comparar (`resolveTarget`: `--base`/`--compare`, `--working`, `--last N`, o
   detección automática) y arma la lista de archivos cambiados con su diff (`collectChanges`), sin usar
   ninguna librería de git — solo invoca el binario del sistema.
2. **`config.mjs`** resuelve `fallout.config.json` + flags de CLI (`resolveConfig`), con la precedencia
   CLI > archivo > defaults documentada en [`configuration.md`](configuration.md).
3. **`analyze.mjs`**:
   - arma el grafo de imports/exports de **todo el proyecto** (no solo lo cambiado) usando `lang.mjs`,
     para poder seguir reexportaciones tipo barrel y encontrar consumidores reales;
   - para cada símbolo que el diff quitó o le cambió la firma, busca si algún otro archivo todavía lo usa
     (`breaking.removedExports`, `.signatureChanges`, `.removedFields`, `.removedRoutes`);
   - sigue la cadena de imports más allá del primer nivel (`touched[].indirect`, hasta
     `cfg.cascadeDepth`) y calcula un score ponderado por profundidad (`touched[].cascade`, Fase 7:
     `directos + Σ nivel_N / N`);
   - compara rutas de API contra un spec OpenAPI si existe, variables de entorno contra el `.env.example`,
     y revisa si algún test llega a cada archivo cambiado (siguiendo la cadena de imports al revés);
   - acumula razones de riesgo (`bump(nivel, razón)`) y decide el veredicto: `risk >= blockThreshold(cfg.blockingRisk)` → `BLOCK`, `risk >= 1` → `REVIEW`, si no `OK`.
4. **`report.mjs`** / **`src/output/`** renderizan ese mismo objeto de resultado a Markdown, JSON, HTML,
   GitHub o el dashboard — ningún formato recalcula nada, todos leen el mismo árbol.
5. (Opcional) **`history.mjs`** guarda un resumen de la corrida; **`modes.mjs`** arma el prompt de
   contexto para el agente de IA que termina la revisión.

## Puntos de extensión

| Querés agregar... | Dónde |
| --- | --- |
| Un lenguaje nuevo | `src/core/lang.mjs`: una nueva regex de exports/imports + registrar la extensión en `langOf()` |
| Un formato de salida | `src/output/<nombre>.mjs` implementando `{ name, ext, format(r) }`, registrarlo en `src/output/index.mjs` → `OutputFactory` |
| Una regla de riesgo nueva | `src/core/analyze.mjs`, función `analyze()`: un `bump(nivel, razón)` más — agregá también la categoría correspondiente en `classifyReason()` (`src/core/history.mjs`) si querés que el historial la cuente |
| Un proveedor de IA nuevo | `src/agents/providers/<nombre>.mjs` con `{ name, async complete({system, prompt, maxTokens}) }`, registrarlo en `providers/resolve.mjs` |
| Un agente nuevo | `src/agents/<nombre>.mjs` — recibe datos planos (`files`, `read`, `provider`), nunca importa de `core/`; lo que devuelve se le pasa a `analyze()` como `opts.context` o se usa por su cuenta desde `bin/guardian.mjs` |
| Un comando de CLI | `bin/guardian.mjs`: un `program.command(...)` más, reusando `withConfigOptions`/`withAiOptions` si aplica |

Ver también [`docs/api.md`](api.md) si querés usar estas piezas sin pasar por el CLI.
