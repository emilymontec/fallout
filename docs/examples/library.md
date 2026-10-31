# Ejemplo: librería publicada

```
money-utils/
├── package.json    ({ "main": "src/index.js" })
├── README.md
└── src/index.js    (export function add(a, b) {...})
```

**El cambio:** se renombra `add` a `sum`. Nada dentro del repo lo usaba (es una librería: quien la
consume está en otro repositorio), así que sin contexto fallout no tiene cómo saberlo.

```bash
$ fallout analyze --with-ai --ai-provider none    # heurística, sin red
```
```
Risk: 🔴 HIGH → BLOCK
Project type: library (heuristic)

Why:
- 1 breaking change(s) in files treated as public API (projectType=library): `add`
- 1 changed module(s) have no test that reaches them

## Breaking-change signals
- Removed export `add` from `src/index.js`. No usage found.
```

La heurística (sin IA, sin red) ya clasifica el proyecto como `library` porque `package.json` declara
`main` y no es `private`. En una librería, todo export se trata como API pública — quitarlo es HIGH aunque
`fallout` no vea ningún uso, porque los consumidores reales viven fuera del repositorio. Sin esta regla
(`fallout analyze` sin `--with-ai` ni `--project-type`), este mismo cambio da `OK`.

**Config sugerida:**
```json
{ "ignorePatterns": ["dist", "docs/"], "projectType": "library", "customRules": { "apiFiles": ["src/index.*", "src/public/**"] } }
```
Fijar `projectType` en el archivo evita depender de que alguien se acuerde de pasar `--with-ai` cada vez.
