# Firebase Functions Setup

## What the functions do

### convertScreenRecording

`convertScreenRecording` runs when a screen recording is uploaded to `<study>/screenRecording/` and transcodes it in place to WebM (VP9/Opus) so it plays in every browser.

- **Status:** the function writes `conversionStatus` custom metadata: `converted` after a successful upload, `failed` when FFmpeg cannot decode the input or the event is older than one hour. The analysis UI hides a recording for up to 15 minutes after upload until a status appears, then falls back to the original file (this also covers projects that do not deploy the function).
- **Retries:** transient failures (network, quota, 5xx) are retried. Every write uses an `ifGenerationMatch` precondition on the uploaded generation, so a delayed or retried event never overwrites a newer recording.
- **Resources:** one conversion per instance (`concurrency: 1`), 2 vCPU, 2 GiB memory, 540 s timeout, at most 10 instances. Raise these if long recordings time out.

### transcribeAudio

`transcribeAudio` transcribes think-aloud audio uploaded to `<study>/audio/`. It replaces the Transcribe Speech to Text Firebase Extension (`googlecloud/speech-to-text`), because Firebase Extensions shut down on March 31, 2027.

- **Output:** it converts the audio to 16 kHz mono WAV, uploads it to `tmp/<study>/audio/<participantId>_<task>.wav`, and has Speech-to-Text v1 write its JSON response to `<study>/audio/<participantId>_<task>.wav_transcription.txt`. These are the paths and format the extension used, so the app and existing transcripts work unchanged.
- **Settings:** `LANGUAGE_CODE` (default `en-US`), `MODEL` (default `default`) and `ENABLE_AUTOMATIC_PUNCTUATION` (default `true`) have the same meaning as the extension's parameters. The defaults are in `functions/.env`. To override them for one project, put the values in a git-ignored `functions/.env.<projectId>`, for example `MODEL=telephony`.
- **Retries:** transient failures are retried for up to one hour. Audio that FFmpeg cannot decode is logged and skipped.
- **Timing:** the function returns once the transcription has started, and Speech-to-Text writes the transcript when it finishes. Long audio therefore never hits the function timeout, but a transcript that Speech-to-Text fails to write (for example, because the runtime service account cannot write to the bucket) is not logged by the function.
- **Resources:** 1 GiB memory, 300 s timeout, at most 10 instances.

## Prerequisites

- [Firebase CLI](https://firebase.google.com/docs/cli) installed and authenticated
- [gcloud CLI](https://cloud.google.com/sdk/docs/install) installed and authenticated
- Access to your Firebase project

## 1. Check the storage bucket

The function needs no configuration file. It follows the project you deploy to: the trigger listens on that project's **default Cloud Storage bucket**, and the function reads and writes the bucket that fired the event.

That bucket must be the one ReVISit uploads to, i.e. the `storageBucket` in `VITE_FIREBASE_CONFIG` in the repository root `.env`. This is true unless the app was pointed at a non-default bucket. You can see the default bucket in the Firebase console under **Storage**. It is usually `YOUR_PROJECT_ID.firebasestorage.app`, or `YOUR_PROJECT_ID.appspot.com` for older projects.

## 2. Grant IAM Permissions

These steps are required to allow Firebase/Eventarc to respond to Cloud Storage events.

### 2a. Get your project number

```bash
gcloud projects describe YOUR_PROJECT_ID --format="value(projectNumber)"
```

Replace `YOUR_PROJECT_ID` with your Firebase project ID. Save the output — you'll use it as `PROJECT_NUMBER` in the next steps.

### 2b. Grant the Cloud Storage service agent permission to publish events

```bash
STORAGE_SERVICE_ACCOUNT="$(gcloud storage service-agent --project=YOUR_PROJECT_ID)"
gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
  --member="serviceAccount:${STORAGE_SERVICE_ACCOUNT}" \
  --role="roles/pubsub.publisher"
```

The function runtime also needs object read/write access to the default bucket from step 1 (`YOUR_BUCKET` below). Grant the narrowest bucket-level role to the runtime service account used by the deployment (the default is `PROJECT_NUMBER-compute@developer.gserviceaccount.com`):

```bash
gcloud storage buckets add-iam-policy-binding gs://YOUR_BUCKET \
  --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" \
  --role="roles/storage.objectUser"
```

If the trigger uses the default compute service account, grant it Eventarc Event Receiver as well:

```bash
gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
  --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" \
  --role="roles/eventarc.eventReceiver"
```

### 2c. Enable the Speech-to-Text API

`transcribeAudio` calls Speech-to-Text with the runtime service account. Projects that used the extension already have this API enabled:

```bash
gcloud services enable speech.googleapis.com --project=YOUR_PROJECT_ID
```

## 3. Deploy Functions

Install dependencies:

```bash
yarn
```

From the repository root, deploy to the intended project explicitly. `--project` also decides which bucket the trigger listens on:

```bash
firebase deploy --only functions --project YOUR_PROJECT_ID
```

### Migrating from the Speech-to-Text extension

If the project has the Transcribe Speech to Text extension installed, uninstall it after deploying, so each upload is transcribed only once. Find its instance ID with `firebase ext:list --project YOUR_PROJECT_ID`, then run:

```bash
firebase ext:uninstall INSTANCE_ID --project YOUR_PROJECT_ID
```

Copy any non-default `LANGUAGE_CODE`, `MODEL` or `ENABLE_AUTOMATIC_PUNCTUATION` values from the extension's configuration into `functions/.env.<projectId>`. Leave out its other parameters: `EXTENSION_BUCKET`, `OUTPUT_STORAGE_PATH`, `COLLECTION_PATH` and `LOCATION` have no equivalent, and Firebase rejects variables that start with `EXT_`.
