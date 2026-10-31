# Historial y dashboard (Fases 10 y 11)

## `.guardian/history.json`

Cada `fallout analyze` que produce un veredicto (no "nada que analizar") agrega una entrada compacta a
`.guardian/history.json` del proyecto — no el reporte completo, solo lo útil para ver tendencias:
fecha, objetivo comparado, veredicto, riesgo, razones, archivos tocados y cuáles tuvieron cascada amplia.
Guarda como máximo las últimas 200 corridas (ventana rotativa). Es "best-effort": si no se puede escribir,
el análisis igual termina bien.

```bash
fallout analyze --no-history     # no registrar esta corrida
fallout history                  # resumen de lo registrado
fallout history --window 10      # solo las últimas 10 corridas
fallout history --output json
fallout history --clear          # borrar el historial del proyecto
```

## Patrones repetidos (insights)

`src/core/history.mjs` calcula, sin IA, a partir de las razones y archivos de las últimas corridas:

- **Razones recurrentes**: cada razón de riesgo tiene una "forma" fija aunque los detalles cambien
  (símbolos, conteos); `classifyReason()` las agrupa en categorías (`breaking-export`, `uncovered`,
  `cascading-impact`, ...) y cuenta cuántas de las últimas N corridas tuvieron cada una.
- **Archivos reincidentes**: qué archivos aparecen una y otra vez en corridas BLOCK/REVIEW, o con una
  cascada ponderada alta aunque la corrida haya sido OK.
- **Racha actual**: cuántas corridas seguidas terminaron con el mismo veredicto.

```bash
$ fallout history
3 run(s) recorded, summarizing the last 3.
Verdicts: OK 0 · REVIEW 3 · BLOCK 0
Current streak: 3x REVIEW

Most common reasons:
  - uncovered: 3/3 (100%)

Repeat offenders:
  - src/pricing.js: flagged 3x (0 BLOCK, 3 REVIEW)
```

## Dashboard (`src/output/dashboard.mjs`)

Construido sobre el mismo enfoque del `HtmlFormatter` de la Fase 2: un solo archivo autocontenido, CSS
incrustado, sin scripts, con `Content-Security-Policy` que prohíbe red. Donde el reporte de una corrida
muestra el detalle de ese cambio, el dashboard muestra la tendencia: conteo de veredictos, una línea de
tiempo (un punto por corrida), razones más comunes y archivos reincidentes.

```bash
fallout dashboard              # escribe .guardian/dashboard.html
fallout dashboard --window 10
fallout dashboard --open        # además imprime la ruta file://
```

Si todavía no hay historial, igual genera una página válida con un estado vacío claro, en vez de fallar.
