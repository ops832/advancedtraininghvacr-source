#!/usr/bin/env bash
set -euo pipefail
PROJECT="${GOOGLE_CLOUD_PROJECT:-advanced-training-hvacr}"
BUCKET="gs://${PROJECT}-firestore-backups"
gsutil ls "$BUCKET" >/dev/null 2>&1 || gcloud storage buckets create "$BUCKET" --project="$PROJECT" --location=us-central1 --uniform-bucket-level-access
STAMP=$(date +%Y%m%dT%H%M%S)
PREFIX="$BUCKET/daily/$STAMP"
echo "Exporting Firestore -> $PREFIX"
if [ $# -gt 0 ]; then
  gcloud firestore export "$PREFIX" --project="$PROJECT" --collection-ids="$(IFS=,; echo "$*")"
else
  gcloud firestore export "$PREFIX" --project="$PROJECT"
fi
echo "Backup complete: $PREFIX"
