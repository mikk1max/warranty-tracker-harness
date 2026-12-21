#!/bin/sh
# One-time preparation: app/ git repo, .gitignore, checks.
set -e
cd "$(dirname "$0")"

command -v node >/dev/null || { echo "node missing (need >= 22)"; exit 1; }
command -v claude >/dev/null || { echo "claude CLI missing"; exit 1; }
command -v git >/dev/null || { echo "git missing"; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || { echo "node >= 22 required"; exit 1; }

mkdir -p app episodes .harness
if [ ! -d app/.git ]; then
  git -C app init -q -b main
  cat > app/.gitignore <<'IGN'
node_modules
supabase/.temp
supabase/.branches
.env
.env.*
!.env.example
dist
coverage
.expo
*.log
.DS_Store
IGN
  git -C app add -A
  git -C app -c user.name=harness -c user.email=harness@local commit -q --allow-empty -m "chore: init app repo"
  echo "app/ git repo created"
fi

echo "Running harness self-tests..."
node --test scout.test.js test/harness.test.js >/dev/null && echo "self-tests OK"
node harness.js refreeze
node harness.js status
