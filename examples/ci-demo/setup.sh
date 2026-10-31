#!/usr/bin/env bash
# Builds a small git repo with a known blast-radius scenario and the fallout workflow already in place.
#   bash examples/ci-demo/setup.sh [target-dir]      (default: ./fallout-ci-demo)
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR="${1:-fallout-ci-demo}"
[ -e "$DIR" ] && { echo "$DIR already exists" >&2; exit 1; }
mkdir -p "$DIR/src" "$DIR/tests" "$DIR/.github/workflows"
cd "$DIR"
git init -q -b main
git config user.email demo@example.com
git config user.name Demo
cp "$HERE/../github-actions/fallout.yml" .github/workflows/fallout.yml

cat > src/pricing.js <<'JS'
export function calculateTotal(items) {
  return items.reduce((sum, i) => sum + i.price * i.qty, 0);
}
JS
cat > src/checkout.js <<'JS'
import { calculateTotal } from './pricing.js';
export function checkout(cart) {
  return calculateTotal(cart.items);
}
JS
git add . && git commit -q -m "initial"

git checkout -q -b feature/currency
cat > src/pricing.js <<'JS'
export function calculateTotal(items, currency) {
  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  return { amount: subtotal, currency };
}
JS
git add . && git commit -q -m "feat: add currency to calculateTotal"

echo "Demo ready in $(pwd) (branch feature/currency)."
echo "Locally:   fallout analyze --compare main"
echo "On GitHub: create a repo, push both branches, open a PR feature/currency -> main."
