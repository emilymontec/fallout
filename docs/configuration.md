# Configuración de proyecto

`fallout` funciona sin configuración. Si un proyecto necesita ajustes, se crea un archivo
`fallout.config.json` en la raíz del repositorio (o se indica otro con `--config <archivo>`).

```json
{
  "ignorePatterns": ["node_modules", "dist", ".next", "*.snap"],
  "languages": ["javascript", "typescript", "python"],
  "blockingRisk": "HIGH",
  "customRules": {
    "apiFiles": ["src/api/*"],
    "coreFiles": ["src/core/*"]
  }
}
```

Todas las claves son opcionales. Una clave desconocida, un tipo equivocado o un JSON roto **detienen la
ejecución** con un mensaje que nombra la clave (código de salida 1): nunca se ignora en silencio.

## Qué hace cada clave

| Clave | Valores | Efecto | Por defecto |
| --- | --- | --- | --- |
| `ignorePatterns` | lista de globs | Los archivos que coinciden se sacan de **todo** el análisis: ni cuentan como cambios, ni como consumidores, ni como tests. | `[]` |
| `languages` | `javascript`, `typescript`, `python` | Solo se analizan imports, exports y rutas de esos lenguajes. | los tres |
| `blockingRisk` | `MEDIUM`, `HIGH`, `NONE` | Nivel de riesgo desde el cual el veredicto es `BLOCK`. Con `NONE` nunca se bloquea (lo peor es `REVIEW`). El nivel de riesgo se reporta igual. | `HIGH` |
| `customRules.apiFiles` | lista de globs | API pública: quitar un export o cambiar una firma ahí es riesgo **HIGH** aunque no se encuentre ningún uso dentro del repo (los consumidores pueden estar fuera). | `[]` |
| `customRules.coreFiles` | lista de globs | Archivos centrales: si cambian y otro módulo (que no sea un test) depende de ellos, el riesgo sube al menos a **MEDIUM**. | `[]` |

### Con qué riesgo termina cada `blockingRisk`

| Riesgo detectado | `HIGH` (defecto) | `MEDIUM` | `NONE` |
| --- | --- | --- | --- |
| HIGH | BLOCK | BLOCK | REVIEW |
| MEDIUM | REVIEW | BLOCK | REVIEW |
| LOW | OK | OK | OK |

## Sintaxis de los patrones

- `dist` — cualquier archivo o carpeta llamada `dist`, a cualquier profundidad.
- `*.snap` — cualquier archivo que termine en `.snap`.
- `src/api/*` — un patrón con `/` en medio queda **anclado a la raíz** del repo.
- `docs/` — la carpeta `docs` y todo lo que hay dentro.
- `**` cruza carpetas (`**/generated/**`); `*` y `?` nunca cruzan un `/`.
- Si un patrón coincide con una carpeta, coincide con todo su contenido.

## Prioridad: flags > archivo > defaults

Cada flag de la línea de comandos pisa al archivo, y el archivo pisa a los valores por defecto.
Las listas se **reemplazan**, no se mezclan: `--ignore-patterns dist` significa exactamente "solo `dist`".

| Flag | Reemplaza a |
| --- | --- |
| `--ignore-patterns a,b,c` | `ignorePatterns` |
| `--languages javascript,python` | `languages` |
| `--blocking-risk medium\|high\|none` | `blockingRisk` |
| `--config <archivo>` | usa ese archivo en vez de `<repo>/fallout.config.json` |
| `--no-config` | ignora el archivo por completo |

`customRules` solo se define en el archivo.

El resultado (`--output json`) incluye la sección `config` con los valores que realmente se usaron.

## Ejemplos por tipo de proyecto

**Librería** (cualquier cambio de firma en lo público debe bloquear):
```json
{ "ignorePatterns": ["dist", "docs/"], "blockingRisk": "HIGH", "customRules": { "apiFiles": ["src/index.*", "src/public/**"] } }
```

**API REST en Python** (rutas y modelos son el contrato):
```json
{ "languages": ["python"], "ignorePatterns": [".venv", "migrations/"], "customRules": { "apiFiles": ["app/api/**"], "coreFiles": ["app/models/**"] } }
```

**Monorepo con TypeScript** (más estricto: cualquier riesgo medio bloquea):
```json
{ "languages": ["typescript"], "ignorePatterns": ["**/dist/**", "**/*.snap", "coverage"], "blockingRisk": "MEDIUM", "customRules": { "coreFiles": ["packages/core/**"] } }
```

**Full-stack** (frontend y backend, sin ruido generado):
```json
{ "ignorePatterns": [".next", "build", "**/generated/**"], "customRules": { "apiFiles": ["server/routes/**"], "coreFiles": ["shared/**"] } }
```
