# Ejemplos por tipo de proyecto

Cada archivo es un caso real: un repo mínimo, el cambio exacto que se hizo, y la salida real de
`fallout analyze` sobre ese cambio (no inventada — generada corriendo fallout de verdad). Pensados para
copiar y pegar como punto de partida de tu propio `fallout.config.json`.

- [`api-rest.md`](api-rest.md) — Express + OpenAPI: ruta nueva sin documentar
- [`library.md`](library.md) — paquete publicado: export renombrado sin que nada en el repo lo use
- [`monorepo.md`](monorepo.md) — dos paquetes: el mismo cambio, REVIEW sin `projectType`, BLOCK con él
- [`full-stack.md`](full-stack.md) — backend + frontend: variable de entorno nueva sin documentar

Ver también [`configuration.md`](../configuration.md) para la sintaxis completa de `fallout.config.json`
y [`agents.md`](../agents.md) para cómo detecta `projectType` por su cuenta con `--with-ai`.
