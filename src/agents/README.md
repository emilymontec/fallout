# src/agents/

Agentes de IA que complementan el análisis determinístico de `src/core/` (Fases 6-9 del roadmap, ver
[`docs/ROADMAP.md`](../../docs/ROADMAP.md)). `core/analyze.mjs` nunca importa de esta carpeta — cada
agente recibe datos planos (`files`, `read`, `provider`) y le devuelve a quien lo llamó otro dato plano.

| Archivo | Qué hace |
| --- | --- |
| `classify.mjs` + `context-digester.mjs` | Context Digester (Fase 6): clasifica el proyecto (`library`/`api`/`cli`/`webapp`/`monorepo`), heurística sin IA + refinamiento opcional |
| `test-oracle.mjs` | Test Oracle (Fase 8): propone tests para lo que quedó sin cobertura |
| `fix-verifier.mjs` | Fix Verifier (Fase 9): aplica un patch en un `git worktree` temporal y re-analiza — sin IA |
| `providers/` | `claude.mjs`, `ollama.mjs`, `resolve.mjs` — el backend de IA intercambiable que usan los dos de arriba |

(El Impact Genealogist de la Fase 7 —cascada ponderada por profundidad— es determinístico y vive en
`core/analyze.mjs`, no acá: no necesita IA.)

## Proveedores de IA — ninguno de los agentes queda atado a uno solo
Cada agente de esta carpeta recibe un `provider` ({`name`, `async complete({system, prompt, maxTokens})`})
o `null`. Hoy hay dos implementaciones (`claude.mjs`, Anthropic API; `ollama.mjs`, local sin costo) más
`none`, y agregar otra es implementar esa misma interfaz — ver `providers/resolve.mjs`.

## El paso final (entregarle la revisión a un agente) tampoco está atado a uno solo
Esto es un concepto distinto del de arriba: una vez que `analyze()` tiene un veredicto, alguien tiene que
*terminar* la revisión (leer arquitectura, repartir el trabajo, escribir lo que falta, proponer una
corrección) — eso lo hace un agente de IA interactivo, no una llamada de API. `src/core/modes.mjs` (no
está en esta carpeta porque no usa el patrón `provider`/`complete()` de arriba) genera esa entrega de dos
formas: el formato propio de IBM Bob (`.bob/custom_modes.yaml`, con quien nació este proyecto en su
hackathon) y un `AGENTS.md` en markdown plano que cualquier agente puede leer — ninguno es obligatorio
para que el otro funcione. Detalle completo: [`docs/agents.md`](../../docs/agents.md).
