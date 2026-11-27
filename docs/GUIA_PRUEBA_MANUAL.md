# Guía de prueba manual

Esta guía no explica cómo *usar* `fallout` (eso ya lo cubre
[`GUIA_DE_USO.md`](GUIA_DE_USO.md)) — es un guion de pruebas, paso a paso, para que
verifiques con tus propias manos que la herramienta **funciona de verdad** antes de
presentarla o confiar en ella. Cada bloque crea un repo de prueba descartable, provoca
un problema real y te dice exactamente qué deberías ver en pantalla. Todo lo de aquí se
corrió y se confirmó funcionando durante la revisión de este proyecto.

Tiempo estimado: 15-20 minutos para la guía completa. Podés hacer solo la "Prueba 0"
si querés una verificación rápida.

## Antes de empezar

```bash
node -v        # 18 o más nuevo
git --version
cd fallout      # la carpeta de este proyecto
npm install
npm link        # deja "fallout" y "guardian" disponibles en cualquier carpeta
```

Si no querés instalar nada globalmente, reemplazá `fallout` por
`node /ruta/completa/a/fallout/bin/guardian.mjs` en cada comando de esta guía.

Confirmá que el CLI arranca:
```bash
fallout --help
```
Deberías ver la lista de 11 comandos (`analyze`, `scan`, `prompt`, `install-modes`,
`install-hook`, `pr-comment`, `context`, `generate-tests`, `verify-fix`, `history`,
`dashboard`). Si en cambio ves un error de módulo no encontrado, revisá que
`npm install` haya terminado sin errores (necesita `commander` y `yaml`).

## Prueba 0 · Que corran los tests del propio proyecto

```bash
npm test
```
Esperado: `# pass 200`, `# fail 0`. Son las pruebas automáticas de `fallout` sobre sí
mismo — si esto falla, algo se rompió en la instalación (dependencias, versión de
Node), no necesariamente en la lógica.

## Prueba 1 · Exportación eliminada que otro archivo todavía usa (BLOCK)

```bash
mkdir /tmp/prueba-fallout-1 && cd /tmp/prueba-fallout-1
git init -q && git config user.email a@a.com && git config user.name Prueba
mkdir src
cat > src/utils.js << 'EOF'
export function formatPrice(cents) { return (cents / 100).toFixed(2); }
export function oldHelper(x) { return x * 2; }
EOF
cat > src/main.js << 'EOF'
import { formatPrice, oldHelper } from "./utils.js";
console.log(formatPrice(1050));
console.log(oldHelper(4));
EOF
git add -A && git commit -q -m init

# ahora el cambio que rompe: se borra oldHelper pero main.js lo sigue usando
cat > src/utils.js << 'EOF'
export function formatPrice(cents) { return (cents / 100).toFixed(2); }
EOF

fallout analyze --working
```
**Esperado:** `Risk: 🔴 HIGH → BLOCK`, con la línea
`Removed export 'oldHelper' from src/utils.js. Still used at: src/main.js:1, src/main.js:3`.

## Prueba 2 · Cambio de firma de función (BLOCK)

```bash
mkdir /tmp/prueba-fallout-2 && cd /tmp/prueba-fallout-2
git init -q && git config user.email a@a.com && git config user.name Prueba
mkdir src
cat > src/pricing.js << 'EOF'
export function calculateTotal(items) { return items.reduce((a,b)=>a+b.price,0); }
EOF
cat > src/checkout.js << 'EOF'
import { calculateTotal } from "./pricing.js";
const total = calculateTotal(cart);
EOF
git add -A && git commit -q -m init

cat > src/pricing.js << 'EOF'
export function calculateTotal(items, currency) { return items.reduce((a,b)=>a+b.price,0) + currency.length; }
EOF

fallout analyze --working
```
**Esperado:** razón `function signature changed and callers still use the old one`,
y la línea `Signature of 'calculateTotal' changed: (items) → (items, currency)`.

## Prueba 3 · Campo de modelo Django eliminado (BLOCK)

```bash
mkdir /tmp/prueba-fallout-3 && cd /tmp/prueba-fallout-3
git init -q && git config user.email a@a.com && git config user.name Prueba
mkdir app
cat > app/models.py << 'EOF'
from django.db import models

class Product(models.Model):
    name = models.CharField(max_length=100)
    sku = models.CharField(max_length=50)
EOF
cat > app/views.py << 'EOF'
from app.models import Product

def show(request, pk):
    p = Product.objects.get(pk=pk)
    return f"{p.name} ({p.sku})"
EOF
git add -A && git commit -q -m init

cat > app/models.py << 'EOF'
from django.db import models

class Product(models.Model):
    name = models.CharField(max_length=100)
EOF

fallout analyze --working
```
**Esperado:** `Removed field 'sku' in app/models.py. Still referenced at: app/views.py:5`.
Funciona igual con modelos de SQLAlchemy (`Column(...)`, `relationship(...)`,
`mapped_column(...)`) y con campos de `schema.prisma`.

## Prueba 4 · Ruta de API que ya no está documentada + variable de entorno nueva

```bash
mkdir /tmp/prueba-fallout-4 && cd /tmp/prueba-fallout-4
git init -q && git config user.email a@a.com && git config user.name Prueba
mkdir src
cat > src/server.js << 'EOF'
const express = require("express");
const app = express();
app.get("/users", (req, res) => res.json([]));
app.post("/users", (req, res) => res.json({}));
module.exports = app;
EOF
cat > openapi.yaml << 'EOF'
openapi: 3.0.0
paths:
  /users:
    get: { summary: list users }
    post: { summary: create user }
EOF
echo "DATABASE_URL=" > .env.example
git add -A && git commit -q -m init

cat > src/server.js << 'EOF'
const express = require("express");
const app = express();
app.post("/users", (req, res) => res.json({}));
app.get("/users/:id/profile", (req, res) => res.json({}));
if (process.env.STRIPE_SECRET_KEY) {}
module.exports = app;
EOF

fallout analyze --working
```
**Esperado:** tres hallazgos a la vez —
`1 documented API route(s) removed or changed` (se quitó `GET /users`, la spec lo sigue
documentando), `1 new API route(s) missing from the OpenAPI spec` (la nueva
`GET /users/{}/profile`), y `new environment variable(s) not documented:
STRIPE_SECRET_KEY` (falta en `.env.example`).

## Prueba 5 · Un cambio que NO rompe nada (OK)

```bash
cd /tmp/prueba-fallout-1   # el de la Prueba 1
git checkout -- . 2>/dev/null; git clean -fd -q
echo "// comentario sin impacto" >> src/main.js
fallout analyze --working
```
**Esperado:** `Risk: 🟢 LOW → OK`, `no downstream impact detected`. Sirve para
confirmar que la herramienta no dispara falsos positivos con cambios inocuos.

## Prueba 6 · `fallout scan` sobre varios proyectos a la vez

```bash
fallout scan /tmp --depth 1
```
**Esperado:** una tabla con cada proyecto de prueba que hayas dejado bajo `/tmp` y su
riesgo: `prueba-fallout-2`, `-3` y `-4` en BLOCK; `prueba-fallout-1` en OK si ya hiciste
la Prueba 5 sobre él (o en BLOCK si todavía no).

## Prueba 7 · `fallout prompt` (texto para pegarle a tu agente de IA)

```bash
cd /tmp/prueba-fallout-1
fallout prompt --working
cat .guardian/prompt.md
```
**Esperado:** un mensaje con el veredicto, los pasos a seguir y los tres roles
(blast-radius analyst, API/docs guardian, test synthesizer). Probá también
`fallout prompt --working --agent bob` y confirmá que menciona subagentes de Bob y la
convención de rama `bob/guardian-fix/<rama>`.

## Prueba 8 · `fallout verify-fix` distingue un fix real de uno que no arregla nada

```bash
cd /tmp/prueba-fallout-1
git diff > /tmp/patch-malo.patch     # el cambio de la Prueba 1: SIGUE rompiendo
git stash -q
fallout verify-fix --patch /tmp/patch-malo.patch
```
**Esperado:** `✗ NOT VERIFIED`, `Re-analysis: BLOCK (HIGH)` — porque ese patch no
arregla el uso de `oldHelper` en `main.js`.

```bash
git stash pop -q
sed -i '' '/oldHelper/d' src/main.js 2>/dev/null || sed -i '/oldHelper/d' src/main.js
git diff > /tmp/patch-bueno.patch
git checkout -- .
fallout verify-fix --patch /tmp/patch-bueno.patch
```
**Esperado:** `✓ VERIFIED` — este patch sí quita el uso además de la exportación.
(`verify-fix` aplica el patch en un *git worktree* temporal; tu checkout no se toca en
ningún momento — podés confirmarlo viendo que `git status` sigue limpio después.)

## Prueba 9 · Historial y dashboard

```bash
cd /tmp/prueba-fallout-1
fallout history
fallout dashboard --open
```
**Esperado:** `history` resume los veredictos de las corridas anteriores de esta
carpeta (deberías ver varios `BLOCK` de las pruebas anteriores). `dashboard` escribe
`.guardian/dashboard.html` y te imprime su ruta `file://` — abrila en el navegador y
confirmá que carga sin pedir red (podés incluso desconectar el wifi) y sin JavaScript
(es solo HTML/CSS).

## Prueba 10 · Hook de pre-commit

```bash
cd /tmp/prueba-fallout-1
fallout install-hook
cat > src/utils.js << 'EOF'
export function formatPrice(cents) { return (cents / 100).toFixed(2); }
EOF
git add -A
git commit -m "rompe algo" 2>&1; echo "exit=$?"
```
**Esperado:** el commit se **rechaza** (`exit` distinto de 0) con el mensaje
`fallout: commit blocked (verdict BLOCK)`. Confirmá que podés saltarlo a propósito con
`FALLOUT_SKIP=1 git commit -m "..."` o `git commit --no-verify`.

## Prueba 11 · Casos límite (no deberían nunca tirar una excepción sin explicar)

```bash
# repo git sin ningún commit todavía
mkdir /tmp/prueba-vacio && cd /tmp/prueba-vacio && git init -q
fallout analyze   # esperado: "Nothing to analyze: repository has no commits yet."

# carpeta que ni siquiera es un repo git
mkdir /tmp/prueba-sin-git && cd /tmp/prueba-sin-git
fallout analyze   # esperado: error claro pidiendo 'git init', no un stack trace
```

## Qué hacer si algo no coincide

Si alguno de los resultados "Esperado" no aparece tal cual:
1. Confirmá la versión: `fallout --version` (en esta entrega: `0.11.0`).
2. Volvé a correr `npm test` (Prueba 0) para descartar un problema de instalación.
3. Revisá `.guardian/report.json` del proyecto de prueba — tiene el mismo resultado
   que el texto, en formato estructurado, por si el texto cambió de redacción pero el
   dato de fondo sigue siendo correcto.

## Limpieza

Todos los proyectos de prueba de esta guía viven en `/tmp` y no afectan a este
repositorio. Podés borrarlos cuando quieras:
```bash
rm -rf /tmp/prueba-fallout-* /tmp/prueba-vacio /tmp/prueba-sin-git /tmp/patch-*.patch
```
