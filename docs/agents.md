# Agentes de IA (Fase 6)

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
