# examples/

Proyectos de muestra, pequeños y autocontenidos, para probar `fallout` sin
arriesgar uno de tus proyectos reales o para grabar demos.

Cada ejemplo debería traer su propio `setup.sh` que arma un repo git desde
cero con un escenario de "blast radius" conocido (p. ej. una función cuya
firma cambia mientras otro archivo la sigue llamando con la firma vieja),
siguiendo el mismo patrón usado para grabar el video de pitch del hackathon.

## Ejemplos incluidos
- [`ci-demo/`](ci-demo/) — escenario pricing/checkout + workflow de GitHub Actions listo. `bash examples/ci-demo/setup.sh`.
- [`github-actions/fallout.yml`](github-actions/fallout.yml) — workflow para copiar a otros repositorios.
