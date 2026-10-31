# ci-demo

Repositorio de práctica con un escenario conocido (cambia la firma de `calculateTotal` y `checkout.js` sigue
llamándola con la firma vieja) y el workflow de fallout ya instalado.

```bash
bash examples/ci-demo/setup.sh mi-demo      # crea ./mi-demo con las ramas main y feature/currency
cd mi-demo
fallout analyze --compare main              # BLOCK, con evidencia src/checkout.js:1 y :3
```

Para verlo en GitHub: sube el repo, abre un Pull Request `feature/currency → main` y revisa que aparezca el
comentario de fallout y que el check falle. Requisitos del repo de destino en `docs/ci.md`.
