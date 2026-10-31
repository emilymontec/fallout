# src/output/

Formatos de salida del resultado del análisis (Fase 2 del roadmap, ver [`docs/ROADMAP.md`](../../docs/ROADMAP.md)).

| Archivo | Formato (`--output`) | Para qué |
| --- | --- | --- |
| `markdown.mjs` | `text` / `markdown` | informe legible en terminal (el de siempre) |
| `json.mjs` + `schema.mjs` | `json` | integrarlo con otras herramientas; contrato en `RESULT_SCHEMA` |
| `html.mjs` | `html` | un solo archivo navegable, sin scripts ni red; base del futuro dashboard |
| `github.mjs` | `github` | comentario de Pull Request (marcador `<!-- fallout-report -->` para actualizarlo) |
| `findings.mjs` | — | lista plana de hallazgos con evidencia `archivo:línea`; todos los formatos parten de aquí |
| `index.mjs` | — | `OutputFactory.create(formato)` |

Interfaz común: `{ name, ext, format(analysisResult) -> string }`. Para agregar un formato: crear la clase,
registrarla en `index.mjs` y agregar sus tests en `tests/output.test.mjs`.
