# Ejemplo: full-stack (backend + frontend)

```
shop-fullstack/
├── package.json    ({ "dependencies": { "express": "...", "react": "..." } })
├── .env.example     (DATABASE_URL=)
└── server/routes.js
```

**El cambio:** la ruta empieza a leer `process.env.AUTH_SECRET`, una variable nueva que nadie agregó a
`.env.example`.

```bash
$ fallout analyze
```
```
Risk: 🟠 MEDIUM → REVIEW
Why:
- new environment variable(s) not documented: AUTH_SECRET

## Configuration drift
- AUTH_SECRET is read by new code but missing from .env.example
```

fallout detecta `process.env.X` / `os.environ["X"]` / `os.getenv("X")` nuevas en el diff y las compara
contra `.env.example` (o `.env.sample`), para que una variable de entorno nueva no se quede solo en la
cabeza de quien escribió el código.

**Config sugerida:**
```json
{ "ignorePatterns": [".next", "build", "**/generated/**"], "customRules": { "apiFiles": ["server/routes/**"], "coreFiles": ["shared/**"] } }
```
