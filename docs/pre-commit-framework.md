# Integración con pre-commit.com (Fase 14)

Además de `fallout install-hook` (un hook propio, ver [`ci.md`](ci.md)), fallout se puede usar como un
hook del framework [pre-commit](https://pre-commit.com) — útil en equipos que ya estandarizan todos sus
hooks (Python, shell, lo que sea) con esa herramienta.

`.pre-commit-hooks.yaml`, en la raíz de este repo, es el manifiesto que lo hace posible:
```yaml
- id: fallout
  name: fallout (blast-radius guardian)
  entry: fallout analyze --working --quiet --exit-code
  language: node
  pass_filenames: false
  always_run: true
```

## Cómo lo usa otro proyecto

```yaml
# .pre-commit-config.yaml, en el repo que querés proteger (de cualquier lenguaje)
repos:
  - repo: https://github.com/emilymontec/fallout
    rev: v0.11.0          # fijá un tag, nunca sigas una rama
    hooks:
      - id: fallout
```
```bash
pre-commit install          # una vez, instala el hook de git
pre-commit run fallout       # probarlo manualmente
```

`language: node` le dice a `pre-commit` que instale Node por su cuenta y resuelva `entry` por el nombre
del binario publicado (`fallout`, de `package.json#bin`) — nadie en el equipo necesita instalar fallout a
mano. `pass_filenames: false` es necesario porque fallout lee el diff staged por sí mismo (vía git), no
una lista de archivos que `pre-commit` le pase.

## Diferencia con `fallout install-hook`

| | `fallout install-hook` | `.pre-commit-hooks.yaml` |
| --- | --- | --- |
| Instalación | `fallout install-hook` en cada repo | se declara una vez en `.pre-commit-config.yaml`, junto a los demás hooks del equipo |
| Requiere | nada más que `fallout` | el framework `pre-commit` instalado |
| Mejor para | usar fallout solo, en cualquier repo | equipos que ya usan `pre-commit` para todo |

Ambos caminos corren el mismo análisis y el mismo veredicto — elegí el que ya encaje con el flujo del
equipo.

> **Nota de transparencia:** el esquema de `.pre-commit-hooks.yaml` está validado (parseo YAML + claves
> requeridas, ver `tests/pre-commit-framework.test.mjs`), pero no pude correr `pre-commit run` de verdad
> en este entorno porque instalar el framework `pre-commit` necesita red. Si lo probás y algo no calza con
> lo documentado acá, abrí un issue.
