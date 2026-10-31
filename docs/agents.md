# Agentes de IA (Fase 6)

> Esta página cubre los agentes del motor (Context Digester, Impact Genealogist, Test Oracle, Fix
> Verifier), que ya usan un proveedor de IA intercambiable o ninguno. Para el paso final —entregarle el
> análisis a un agente de IA interactivo para que termine la revisión— ver la sección
> [Entrega a un agente de IA](#entrega-a-un-agente-de-ia-prompt-e-install-modes) más abajo: tampoco está
> atado a un solo agente.

El motor de análisis (`src/core/`) es siempre local, determinístico y sin red. Los **agentes** son
estrictamente aditivos: hoy solo existe el **Context Digester**, que clasifica el tipo de proyecto. Nunca
se ejecutan solos: el análisis sigue funcionando igual sin ellos.

## Context Digester

Clasifica el proyecto como `library`, `api`, `cli`, `webapp`, `monorepo` o `unknown` leyendo
`package.json` / manifiestos de Python y, si hay proveedor de IA, el `README.md`, `ARCHITECTURE.md`,
`CONTRIBUTING.md` y `docs/adr/**`.

```bash
fallout context --repo .                              # solo heurística, sin red, siempre disponible
fallout context --repo . --with-ai                     # + un proveedor de IA (opt-in)
fallout analyze --with-ai                               # el tipo detectado alimenta el propio análisis
fallout analyze --project-type library                  # o decláralo tú mismo (gana sobre lo detectado)
```

Dos pasos:
1. **Heurística (siempre, sin red):** mira `package.json#workspaces/bin/main`, dependencias
   (`express`, `react`, `flask`...), `manage.py`, `setup.py`, etc. Da un tipo y una confianza.
2. **IA (opcional, con `--with-ai`):** le pasa esa heurística + los documentos del proyecto a un modelo y
   le pide JSON estricto (`type`, `confidence`, `conventions`, `constraints`). Si el proveedor no está
   configurado, no hay documentos que mandar, o la respuesta no es un JSON válido, se usa la heurística
   sin preguntar ni fallar.

## Cómo se adapta el análisis

| `projectType` detectado | Qué cambia |
| --- | --- |
| `library` | Si no definiste `customRules.apiFiles`, **todo** export no-test se trata como API pública: quitarlo o cambiarle la firma es HIGH aunque no se encuentre ningún uso en el repo. |
| `monorepo` | Un cambio que llega a otro paquete (`ext.length`) sube a HIGH en vez de MEDIUM, porque cada paquete se versiona y publica por separado. |
| `api`, `cli`, `webapp`, `unknown` | Sin reglas propias todavía — el resto del motor (rutas, variables de entorno, tests) ya funciona igual para cualquier tipo. |

Precedencia: `cfg.projectType` explícito (CLI `--project-type` o `fallout.config.json`) siempre gana sobre
lo detectado por el digester.

## Proveedor de IA desacoplado del motor

`src/agents/providers/` define una interfaz mínima — `{ name, complete({system, prompt, maxTokens}) }` —
con dos implementaciones:

| Proveedor | Dónde corre | Necesita |
| --- | --- | --- |
| `claude` (por defecto si hay clave) | API de Anthropic | `$ANTHROPIC_API_KEY` |
| `ollama` | tu máquina (`ollama serve`) | nada, sin costo, sin red saliente |
| `none` | — | desactiva el paso de IA |

Prioridad de selección: `--ai-provider` (CLI) > `ai.provider` en `fallout.config.json` >
`$FALLOUT_AI_PROVIDER` > automático (`claude` si hay `$ANTHROPIC_API_KEY`, si no `none`).
`core/analyze.mjs` nunca importa `src/agents/`: solo recibe el resultado plano del digester
(`opts.context`), así que cambiar de proveedor —o quitarlo— no toca el motor.

```json
{ "ai": { "provider": "ollama", "model": "llama3", "baseUrl": "http://localhost:11434" } }
```

Si el proveedor falla por cualquier motivo (sin clave, sin red, JSON inválido del modelo), fallout avisa
por stderr y sigue con la clasificación heurística — igual que el hook de pre-commit, nunca bloquea por un
problema de la IA.

## Fase 7 — Impact Genealogist: cascada ponderada por profundidad

Más allá de quién importa directamente un archivo cambiado, `touched[].cascade` rastrea consumidores de
segundo y tercer orden (`cascadeDepth`, por defecto 3 niveles) y les da un peso menor cuanto más lejos
están:

```
weightedScore = directos + Σ (consumidores en el nivel N / N)
```

Si el score ponderado de algún archivo llega a 2 o más, se agrega la razón "cascading impact" (severidad
MEDIUM) y un finding `cascading-impact` en la salida JSON/HTML/GitHub, aunque ningún consumidor directo
rompa nada por sí solo. Los archivos de test nunca cuentan.

```bash
fallout analyze --cascade-depth 5     # rastrear más niveles (1-8)
```
```json
{ "cascadeDepth": 4 }
```


## Fase 8 — Test Oracle: tests específicos al cambio

Para cada archivo cambiado sin cobertura (`coverage.uncoveredChanged`), propone un test — nunca una
plantilla genérica: usa el código real que cambió y los símbolos concretos que te faltan cubrir.

```bash
fallout generate-tests --repo .                 # escribe un prompt listo para pegar, por archivo
fallout generate-tests --with-ai                 # + código de test real generado por el proveedor
fallout generate-tests --with-ai --apply         # + lo escribe en su ubicación real (nunca pisa un test existente)
fallout generate-tests --limit 3                 # cuántos archivos procesar (por defecto 5)
```

1. **Framework, detectado solo mirando el proyecto** (`src/agents/test-oracle.mjs`, sin red): si ya hay
   tests, mira cómo están escritos (`import ... from 'node:test'`, `describe/it` + `jest`, `unittest.TestCase`...);
   si no hay ninguno, mira las dependencias (`jest`, `vitest`, `mocha`) o usa `node:test`/`pytest` por defecto.
2. **Ubicación del archivo nuevo**, inferida de cómo ya nombra sus tests el proyecto (`tests/`, junto al
   código, `test_*.py`...), nunca una convención fija.
3. **Estilo**: si hay un test existente para ese lenguaje, se lo muestra al modelo como referencia.
4. **Generación (opcional, `--with-ai`)**: sin proveedor, o si la IA falla, igual obtienes el prompt
   armado para pegarlo en cualquier asistente — nunca te quedas sin nada.

Por defecto escribe en `.guardian/suggested-tests/` (nunca pisa nada tuyo). `--apply` lo escribe en la
ruta real **solo si ese archivo de test no existe todavía**.

## Fase 9 — Fix Verifier: verificar un parche sin arriesgar tu checkout

Determinístico, sin IA: aplica un patch en un **`git worktree` temporal** (tu rama y tu working tree
actuales nunca se tocan), corre los tests del proyecto y vuelve a correr `fallout analyze` sobre el
resultado para confirmar que el parche no deja un BLOCK nuevo.

```bash
fallout verify-fix --patch fix.patch                      # aplica, corre tests, re-analiza, limpia
fallout verify-fix --patch fix.patch --skip-tests          # solo análisis estático
fallout verify-fix --patch fix.patch --keep                # deja el worktree para inspeccionarlo
fallout verify-fix --patch fix.patch --base origin/main --output json
```

`ok: true` solo cuando los tests pasan (o no corrieron) **y** el veredicto no es BLOCK. Sale con código 1
si no se verifica — útil para encadenarlo en CI antes de aplicar un fix propuesto por un agente. El patch
puede venir de `git diff`, `git format-patch`, o de cualquier agente (incluido el propio Test Oracle).

## Entrega a un agente de IA (`prompt` e `install-modes`)

El análisis determinístico termina en un veredicto con evidencia; terminar la revisión (leer la
arquitectura, repartir el trabajo en roles, escribir lo que falta, proponer la corrección) es trabajo para
un agente de IA interactivo — **cualquiera que uses**, no solo IBM Bob.

### `fallout prompt` — el mensaje de contexto

```bash
fallout prompt                  # por defecto: redacción neutral, para cualquier agente
fallout prompt --agent bob       # redacción exacta y convención de ramas de IBM Bob
```
Ambos llevan el mismo contenido (veredicto, evidencia, tipo de proyecto detectado, impacto en cascada) —
lo único que cambia es la redacción de los pasos y el nombre de rama sugerido
(`fallout/fix/<rama>` vs `bob/guardian-fix/<rama>`). Se guarda en `.guardian/prompt.md`
(`bob-prompt.md` con `--agent bob`).

### `fallout install-modes` — instrucciones persistentes

| | `--target bob` (por defecto) | `--target agents-md` |
| --- | --- | --- |
| Qué escribe | `.bob/settings/custom_modes.yaml` (global) o `<proyecto>/.bob/custom_modes.yaml` | `<proyecto>/AGENTS.md` (siempre local al proyecto) |
| Formato | el esquema de modos propio de Bob (`slug`, `roleDefinition`, `groups` con permisos de archivo por regex) | markdown plano, sin esquema — cualquier agente que lea `AGENTS.md` lo entiende (Claude Code, Cursor, Copilot, Aider, Codex CLI...) |
| Instalación global | sí (`--project` opcional) | no — `AGENTS.md` siempre necesita `--project <carpeta>` |
| Fusión con lo existente | mezcla por `slug`, conserva tus otros modos | reemplaza solo la sección `<!-- fallout:agents-md:start -->...end -->`, conserva el resto de tu `AGENTS.md` |

Los cuatro roles son los mismos en los dos formatos: orquestador, analista de blast radius (solo lectura),
guardián de docs/API (solo edita docs y specs) y sintetizador de tests (solo edita tests) — mismo
principio de mínimo privilegio, nada atado a la implementación de un agente en particular.

```bash
fallout install-modes                                   # modos de Bob, global
fallout install-modes --project .                        # modos de Bob, solo este proyecto
fallout install-modes --target agents-md --project .      # AGENTS.md, cualquier agente
```
