# src/agents/

Agentes de IA que complementan el análisis determinístico de `src/core/`
(Fases 6-9 del roadmap, ver [`docs/ROADMAP.md`](../../docs/ROADMAP.md)).

Pendiente de implementar:
- **Context Digester** — lee README/CONTRIBUTING/docs de arquitectura y clasifica el proyecto
- **Impact Genealogist** — rastrea cascadas de dependencias más allá del primer nivel
- **Test Oracle** — genera tests específicos al cambio detectado
- **Fix Verifier** — prueba que un fix propuesto no rompe nada más

Cada agente debe poder usar distintos backends de IA (Claude API, Llama local vía
Ollama, IBM Bob) — ninguno de los agentes queda atado a un solo proveedor.
