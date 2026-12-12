#!/usr/bin/env bash
# Deploys the API to Google Cloud Run with uploads on a Cloud Storage bucket.
# Prereqs: gcloud logged in, billing enabled on $PROJECT, a Postgres URL with pgvector
# (Neon free tier works; or Cloud SQL). Run from the repo root:
#   PROJECT=my-project DATABASE_URL=postgresql://... bash deploy/cloudrun.sh
set -euo pipefail

: "${PROJECT:?set PROJECT}"
: "${DATABASE_URL:?set DATABASE_URL (Postgres with pgvector)}"
REGION="${REGION:-asia-south1}"
SERVICE="${SERVICE:-dogear-api}"
BUCKET="${BUCKET:-${PROJECT}-dogear-uploads}"
WEB_ORIGIN="${WEB_ORIGIN:-http://localhost:3000}"   # set to the deployed web URL once known

# Secrets come from the local .env so they are never typed into a shell history.
set -a; source .env; set +a
: "${GEMINI_API_KEY:?GEMINI_API_KEY missing in .env}"
: "${JWT_SECRET:?JWT_SECRET missing in .env}"

gcloud config set project "$PROJECT" >/dev/null
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com storage.googleapis.com

# Bucket for uploaded files, mounted into the container as /data/uploads.
gcloud storage buckets describe "gs://$BUCKET" >/dev/null 2>&1 || \
  gcloud storage buckets create "gs://$BUCKET" --location="$REGION" --uniform-bucket-level-access

# Secrets in Secret Manager (create or add a new version).
for name in GEMINI_API_KEY JWT_SECRET DATABASE_URL; do
  if gcloud secrets describe "$name" >/dev/null 2>&1; then
    printf '%s' "${!name}" | gcloud secrets versions add "$name" --data-file=-
  else
    printf '%s' "${!name}" | gcloud secrets create "$name" --data-file=- --replication-policy=automatic
  fi
done

# Build the image with Cloud Build (the Dockerfile expects the repo root as context).
IMAGE="$REGION-docker.pkg.dev/$PROJECT/dogear/api"
gcloud artifacts repositories describe dogear --location="$REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create dogear --repository-format=docker --location="$REGION"
gcloud builds submit --config deploy/cloudbuild.api.yaml --substitutions "_IMAGE=$IMAGE" --timeout=20m .

gcloud run deploy "$SERVICE" \
  --image "$IMAGE" --region "$REGION" --allow-unauthenticated \
  --port 4000 --memory 1Gi --cpu 1 --min-instances 0 --max-instances 2 \
  --set-env-vars "NODE_ENV=production,WEB_ORIGIN=$WEB_ORIGIN,UPLOAD_DIR=/data/uploads,GEMINI_CHAT_MODEL=${GEMINI_CHAT_MODEL:-gemini-3.5-flash},GEMINI_FALLBACK_MODELS=${GEMINI_FALLBACK_MODELS:-gemini-3.5-flash-lite,gemini-3.1-flash-lite}" \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest,JWT_SECRET=JWT_SECRET:latest,DATABASE_URL=DATABASE_URL:latest" \
  --add-volume "name=uploads,type=cloud-storage,bucket=$BUCKET" \
  --add-volume-mount "volume=uploads,mount-path=/data/uploads"

# Let the service account read the secrets and the bucket.
SA="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(spec.template.spec.serviceAccountName)')"
for name in GEMINI_API_KEY JWT_SECRET DATABASE_URL; do
  gcloud secrets add-iam-policy-binding "$name" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor >/dev/null
done
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$SA" --role=roles/storage.objectAdmin >/dev/null

echo
echo "API URL: $(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
