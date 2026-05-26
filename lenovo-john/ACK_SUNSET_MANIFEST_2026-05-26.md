# ACK_SUNSET_MANIFEST_2026-05-26

## advancedtraininghvacr.com  Production manifest

| Field | Value |
|---|---|
| GCP Project ID | advanced-training-hvacr |
| GCP Project Number | 994124892594 |
| Cloud Run Service | advanced-training-hvacr |
| Cloud Run Region | us-central1 |
| Service URL | https://advanced-training-hvacr-3pzdwnnalq-uc.a.run.app |
| Project Owners (verified 2026-05-26 16:48 PDT) | user:johnakent@gmail.com, user:ops@torusllc.org |
| Project Parent | (no org parent  pending move into torusllc.org via mac-bridge/wave_ath_project_migration_to_ops_2026-05-26.sh) |
| Billing Account | 01901B-7985B4-200D50 (already linked, OPEN, "My Billing Account") |
| DNS Host | Cloudflare under ops@torusllc.org account 4b198ad0ce4f75fb888167195b611fbb |
| Latest Revision | advanced-training-hvacr-00137-2cl (deployed 2026-05-26 15:30 PDT, includes GC Sensei) |

## johnakent@-bound token NAMES (no secrets  Mac retrieves from runtime env / secret store)

- GEMINI_API_KEY  Gemini Pro Vision + 2.0 Flash (issued via AI Studio under johnakent@; Mac may want to rotate to ops@-issued key post-migration)
- GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET  Passport Google OAuth20 client (johnakent@-issued)
- SESSION_SECRET  Express session signing key
- STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET  Stripe Live Mode (Sensei subscription)
- RESEND_API_KEY  email send
- HUBSPOT_ACCESS_TOKEN  HubSpot CRM
- QBO_CLIENT_ID + QBO_CLIENT_SECRET + QBO_REALM_ID  QuickBooks Online OAuth
- GOOGLE_CALENDAR_*  Calendar API integration

Token VALUES live in Cloud Run service env vars: `gcloud run services describe advanced-training-hvacr --region us-central1 --format='yaml(spec.template.spec.containers[0].env)'`

## Action items already DONE this turn

-  ops@torusllc.org granted OWNER on advanced-training-hvacr (verified)
-  Source pushed to github.com/ops832/advancedtraininghvacr-source (transfer to odin711 in flight)
-  Billing already on canonical billing account 01901B-7985B4-200D50

## Action items REMAINING (Mac drives from ops@ Cloud Shell  johnakent@ blocked)

-  gcloud beta projects move advanced-training-hvacr --organization=$ORG_ID (johnakent@ not in torusllc.org org, can't initiate)
-  Optionally rotate johnakent@-bound tokens to ops@-issued

Full runbook: mac-bridge/wave_ath_project_migration_to_ops_2026-05-26.sh

 Lenovo 2026-05-26 17:00 PDT
