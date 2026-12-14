# Firebase Functions Setup

## What the function does

`convertScreenRecording` runs when a screen recording is uploaded to `<study>/screenRecording/` and transcodes it in place to WebM (VP9/Opus) so it plays in every browser.

- **Status:** the function writes `conversionStatus` custom metadata: `converted` after a successful upload, `failed` when FFmpeg cannot decode the input or the event is older than one hour. The analysis UI hides a recording for up to 15 minutes after upload until a status appears, then falls back to the original file (this also covers projects that do not deploy the function).
- **Retries:** transient failures (network, quota, 5xx) are retried. Every write uses an `ifGenerationMatch` precondition on the uploaded generation, so a delayed or retried event never overwrites a newer recording.
- **Resources:** one conversion per instance (`concurrency: 1`), 2 vCPU, 2 GiB memory, 540 s timeout, at most 10 instances. Raise these if long recordings time out.

## Prerequisites

- [Firebase CLI](https://firebase.google.com/docs/cli) installed and authenticated
- [gcloud CLI](https://cloud.google.com/sdk/docs/install) installed and authenticated
- Access to your Firebase project

## 1. Configure Environment Variables

Update to `.env` in the **functions** directory with your required values:

```
VITE_FIREBASE_CONFIG='
{
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
}
'
```

You can find these values in the Firebase console under **Project Settings > Your apps**.
They should be the same as the ones in your `.env` from your root folder.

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

The function runtime also needs object read/write access to the configured bucket. Grant the narrowest bucket-level role to the runtime service account used by the deployment (the default is `PROJECT_NUMBER-compute@developer.gserviceaccount.com`):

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

## 3. Deploy Functions

Install dependencies:

```bash
yarn
```

From the repository root, deploy to the intended project explicitly:

```bash
firebase deploy --only functions --project YOUR_PROJECT_ID
```
