#!/bin/sh
set -e
wait_for_database() {
  echo "Waiting for database to become ready..."
  i=0
  while [ "$i" -lt 60 ]; do
    if pg_isready -h "${DB_HOST:-db}" -U "${DB_USER:-app}" -d "${DB_NAME:-app}" >/dev/null 2>&1; then
      echo "Database is ready."
      return 0
    fi
    if node -e "const n=require('net');const p=+(process.env.DB_PORT||5432);const s=n.connect({host:process.env.DB_HOST||'db',port:p},()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1))"; then
      echo "Database is ready."
      return 0
    fi
    i=$((i + 1))
    sleep 1
  done
  echo "Database did not become ready in time." >&2
  exit 1
}

wait_for_database
echo "Applying database migrations..."
npx prisma migrate deploy
if [ "${SEED_DEMO_DATA:-true}" != "false" ]; then
  echo "Seeding demo data (set SEED_DEMO_DATA=false to skip)..."
  npx tsx prisma/seed.ts || echo "Demo data seeding failed; continuing."
fi
echo "Starting application..."
exec npm start
