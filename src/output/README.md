# src/output/

Formatos de salida alternativos al Markdown actual (Fase 2 del roadmap,
ver [`docs/ROADMAP.md`](../../docs/ROADMAP.md)).

Pendiente de implementar:
- `JsonFormatter` — ya existe `--json` en `analyze`; mover la lógica aquí
- `HtmlFormatter` — reporte navegable, base del dashboard (Fase 11)
- `GitHubFormatter` — Markdown listo para comentar automáticamente en un PR

Interfaz común propuesta: cada formatter expone `format(analysisResult) -> string`,
consumido desde `bin/guardian.mjs` según la flag `--output`.
