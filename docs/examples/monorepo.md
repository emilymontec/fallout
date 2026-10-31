# Ejemplo: monorepo (workspaces)

```
shop-monorepo/
├── package.json              ({ "workspaces": ["packages/*"] })
├── packages/core/src/pricing.js
└── packages/web/src/cart.js  (import { formatPrice } from '../../core/src/pricing.js')
```

**El cambio:** un tweak inocuo en `packages/core` (cambia el símbolo de moneda, misma firma) que
`packages/web` sigue consumiendo sin problema. El mismo cambio, con y sin que fallout sepa que es un
monorepo:

```bash
$ fallout analyze                        # sin projectType
```
```
Risk: 🟠 MEDIUM → REVIEW
Why:
- 1 other component(s) depend on what changed
- 1 changed module(s) have no test that reaches them
```

```bash
$ fallout analyze --project-type monorepo
```
```
Risk: 🔴 HIGH → BLOCK
Project type: monorepo (set explicitly)
Why:
- 1 other component(s) depend on what changed (monorepo: treated as separately released packages)
- 1 changed module(s) have no test that reaches them
```

En un monorepo cada paquete se versiona y publica por separado, así que un cambio que cruza de
`packages/core` a `packages/web` es un riesgo mayor que el mismo cruce dentro de un único paquete — fallout
lo sube de MEDIUM a HIGH en vez de tratarlo como un cruce cualquiera. (`package.json#workspaces` ya hace
que la heurística detecte `monorepo` sola con `--with-ai`; acá se fija explícito para que el ejemplo no
dependa de un paso opcional.)

**Config sugerida:**
```json
{ "projectType": "monorepo", "ignorePatterns": ["**/dist/**", "**/*.snap"], "customRules": { "coreFiles": ["packages/core/**"] } }
```
