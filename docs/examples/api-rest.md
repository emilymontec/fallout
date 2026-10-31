# Ejemplo: API REST (Express + OpenAPI)

```
orders-api/
├── package.json        ({ "dependencies": { "express": "^4.19.0" } })
├── openapi.yaml
└── src/routes/orders.js
```

**El cambio:** se renombra el parámetro de la ruta (`:id` → `:orderId`, sin impacto real porque el path
normalizado sigue siendo el mismo) y se agrega un endpoint nuevo, `GET /orders/:id/invoice`, sin tocar
`openapi.yaml`.

```bash
$ fallout analyze --project-type api
```
```
Risk: 🟠 MEDIUM → REVIEW
Project type: api (set explicitly)

Why:
- 1 new API route(s) missing from the OpenAPI spec

## API spec (openapi.yaml)
- New route GET /orders/{}/invoice (src/routes/orders.js) is not in the spec
```

fallout lee las rutas reales (`router.get('/orders/:id/invoice', ...)`, `@app.route(...)` en Flask,
`@Get(...)` en NestJS, `path(...)` en Django) y las compara contra `openapi.yaml`/`swagger.json` en ambas
direcciones: ruta nueva sin documentar, o ruta documentada que el código ya no expone.

**Config sugerida** (`fallout.config.json`):
```json
{
  "ignorePatterns": [".venv", "migrations/", "**/__pycache__/**"],
  "projectType": "api",
  "customRules": { "apiFiles": ["src/routes/**", "app/api/**"], "coreFiles": ["src/models/**"] }
}
```
`apiFiles` hace que cualquier cambio de firma en una ruta sea riesgo HIGH aunque no encuentre quién la
llama dentro del repo (los consumidores de una API suelen estar fuera de él).
