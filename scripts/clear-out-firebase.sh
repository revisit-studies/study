#!/usr/bin/env bash

# Empty arrays under set -u need bash 4.4+ (wait -n and namerefs need 4.3);
# macOS ships bash 3.2.
if (( BASH_VERSINFO[0] < 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] < 4) )); then
  printf 'error: bash 4.4 or newer is required (found %s). On macOS: brew install bash\n' "$BASH_VERSION" >&2
  exit 1
fi

set -euo pipefail

DEFAULT_PROJECT_ID="revisit-utah"
DEFAULT_STORAGE_BUCKET="revisit-utah.appspot.com"
DEFAULT_DATABASE_ID="(default)"
DEFAULT_GLOBAL_CONFIG="public/global.json"

PROJECT_ID="${FIREBASE_PROJECT_ID:-$DEFAULT_PROJECT_ID}"
STORAGE_BUCKET="${FIREBASE_STORAGE_BUCKET:-$DEFAULT_STORAGE_BUCKET}"
DATABASE_ID="${FIRESTORE_DATABASE_ID:-$DEFAULT_DATABASE_ID}"
GLOBAL_CONFIG="$DEFAULT_GLOBAL_CONFIG"
STORAGE_BACKEND="${STORAGE_BACKEND:-gcloud}"
JOBS="${CLEAR_OUT_FIREBASE_JOBS:-4}"
DRY_RUN=1
INCLUDE_SNAPSHOTS=0
DISCOVER_FIRESTORE=1
DISCOVER_STORAGE=1
STUDY_FILTER_SET=0
ACTIVE_TASKS=0
PARALLEL_FAILURES=0
COLOR_ENABLED=0
COLOR_RESET=""
COLOR_BLUE=""
COLOR_GREEN=""
COLOR_RED=""
COLOR_YELLOW=""

PREFIXES=("prod-")
STUDIES=()
EXTRA_FIRESTORE_COLLECTIONS=()
FIRESTORE_COLLECTIONS=()
STORAGE_PREFIXES=()

usage() {
  cat <<'EOF'
Usage:
  scripts/clear-out-firebase.sh [options]

Deletes study data from the Firebase project used by the main reVISit deployment.
It preserves the Firestore user-management collection.

By default this is a dry run. Destructive cleanup requires:
  --execute

Options:
  --project PROJECT_ID       Firebase project ID. Default: revisit-utah
  --bucket BUCKET            Storage bucket. Default: revisit-utah.appspot.com
  --database DATABASE_ID     Firestore database ID. Default: (default)
  --global-config PATH       Global config to read study IDs from. Default: public/global.json
  --study STUDY_ID           Only delete one study ID. Can be repeated. Accepts shell
                             wildcards (quote them), expanded against discovered names.
  --prefix PREFIX            Study collection/storage prefix ending in "-". Default: prod-
  --include-dev              Also delete dev- prefixed study data.
  --collection COLLECTION    Additional Firestore collection to delete. Can be repeated.
  --discover-firestore      Discover matching top-level Firestore collections in both modes. Default.
  --no-discover-firestore   Only delete derived and explicitly supplied Firestore collection names.
  --discover-storage        Discover matching top-level storage prefixes in both modes. Default.
  --no-discover-storage     Only delete derived storage prefixes.
  --include-snapshots        Also delete snapshots: their Firestore collections and storage
                             prefixes, and each study's "snapshots" index document.
  --storage-backend BACKEND  gcloud, or none to skip storage. Default: gcloud
  --jobs N                   Maximum parallel deletes per phase. Default: 4.
  --execute                  Perform deletes after listing them and asking for confirmation.
  -h, --help                 Show this help.

Examples:
  scripts/clear-out-firebase.sh
  scripts/clear-out-firebase.sh --study demo-html-input
  scripts/clear-out-firebase.sh --execute

Notes:
  Firestore cleanup uses firebase firestore:delete. Without --include-snapshots, a
  study collection that holds a "snapshots" index keeps that document; its other
  documents are deleted, so preserved snapshots stay listed in the app.
  Planning reads Firestore and the bucket with your gcloud login in both modes.
  Storage cleanup uses gcloud because Firebase CLI does not provide the same
  recursive object cleanup command for Firebase Storage.
EOF
}

die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

append_unique() {
  local value="$1"
  shift
  local existing
  for existing in "$@"; do
    if [[ "$existing" == "$value" ]]; then
      return 1
    fi
  done
  return 0
}

array_contains() {
  local value="$1"
  shift
  local existing
  for existing in "$@"; do
    if [[ "$existing" == "$value" ]]; then
      return 0
    fi
  done
  return 1
}

setup_colors() {
  if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
    COLOR_ENABLED=1
    COLOR_RESET=$'\033[0m'
    COLOR_BLUE=$'\033[34m'
    COLOR_GREEN=$'\033[32m'
    COLOR_RED=$'\033[31m'
    COLOR_YELLOW=$'\033[33m'
  fi
}

status_line() {
  local color="$1"
  local status="$2"
  local message="$3"

  if [[ "$COLOR_ENABLED" -eq 1 ]]; then
    printf '%s[%s]%s %s\n' "$color" "$status" "$COLOR_RESET" "$message"
  else
    printf '[%s] %s\n' "$status" "$message"
  fi
}

quote_command() {
  local part
  for part in "$@"; do
    printf '%q ' "$part"
  done
  printf '\n'
}

run_command() {
  local output_file

  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '[dry-run] '
    quote_command "$@"
    return 0
  fi

  printf '[run] '
  quote_command "$@"

  output_file="$(mktemp "${TMPDIR:-/tmp}/clear-out-firebase.XXXXXX")"
  if "$@" >"$output_file" 2>&1; then
    rm -f "$output_file"
    return 0
  fi

  cat "$output_file" >&2
  rm -f "$output_file"
  return 1
}

reset_parallel_state() {
  ACTIVE_TASKS=0
  PARALLEL_FAILURES=0
}

wait_for_one_task() {
  local status=0

  wait -n || status=$?
  if [[ "$status" -ne 0 ]]; then
    PARALLEL_FAILURES=$((PARALLEL_FAILURES + 1))
  fi
  ACTIVE_TASKS=$((ACTIVE_TASKS - 1))
}

wait_for_all_tasks() {
  while [[ "$ACTIVE_TASKS" -gt 0 ]]; do
    wait_for_one_task
  done
}

run_labeled_task() {
  local label="$1"
  shift

  status_line "$COLOR_BLUE" "start" "$label"
  if "$@"; then
    status_line "$COLOR_GREEN" "success" "$label"
    return 0
  fi

  status_line "$COLOR_RED" "error" "$label"
  return 1
}

start_task() {
  local label="$1"
  shift

  run_labeled_task "$label" "$@" &
  ACTIVE_TASKS=$((ACTIVE_TASKS + 1))

  if [[ "$ACTIVE_TASKS" -ge "$JOBS" ]]; then
    wait_for_one_task
  fi
}

load_studies_from_global_config() {
  [[ -f "$GLOBAL_CONFIG" ]] || die "global config not found: $GLOBAL_CONFIG"

  node -e '
const fs = require("fs");
const path = process.argv[1];
const config = JSON.parse(fs.readFileSync(path, "utf8"));
if (!Array.isArray(config.configsList)) {
  console.error(`${path}: configsList must be an array of study IDs`);
  process.exit(1);
}
for (const studyId of config.configsList) {
  if (typeof studyId !== "string" || !/^[^/\s*?[\]]+$/.test(studyId)) {
    console.error(`${path}: invalid study ID in configsList: ${JSON.stringify(studyId)}`);
    process.exit(1);
  }
  console.log(studyId);
}
' "$GLOBAL_CONFIG"
}

# Options are checked as they are read, so a missing value never swallows the
# next flag (for example, --study --execute).
require_value() {
  [[ $# -ge 2 && -n "$2" && "$2" != -* ]] || die "$1 requires a value"
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --project)
        require_value "$@"
        PROJECT_ID="$2"
        shift 2
        ;;
      --bucket)
        require_value "$@"
        STORAGE_BUCKET="$2"
        shift 2
        ;;
      --database)
        require_value "$@"
        DATABASE_ID="$2"
        shift 2
        ;;
      --global-config)
        require_value "$@"
        GLOBAL_CONFIG="$2"
        shift 2
        ;;
      --study)
        require_value "$@"
        STUDIES+=("$2")
        STUDY_FILTER_SET=1
        shift 2
        ;;
      --prefix)
        require_value "$@"
        PREFIXES=("$2")
        shift 2
        ;;
      --include-dev)
        if append_unique "dev-" "${PREFIXES[@]}"; then
          PREFIXES+=("dev-")
        fi
        shift
        ;;
      --collection)
        require_value "$@"
        EXTRA_FIRESTORE_COLLECTIONS+=("$2")
        shift 2
        ;;
      --discover-firestore)
        DISCOVER_FIRESTORE=1
        shift
        ;;
      --no-discover-firestore)
        DISCOVER_FIRESTORE=0
        shift
        ;;
      --discover-storage)
        DISCOVER_STORAGE=1
        shift
        ;;
      --no-discover-storage)
        DISCOVER_STORAGE=0
        shift
        ;;
      --include-snapshots)
        INCLUDE_SNAPSHOTS=1
        shift
        ;;
      --storage-backend)
        require_value "$@"
        STORAGE_BACKEND="$2"
        shift 2
        ;;
      --jobs)
        require_value "$@"
        JOBS="$2"
        shift 2
        ;;
      --execute)
        DRY_RUN=0
        shift
        ;;
      --force)
        printf '[warn] --force is deprecated; --execute is enough for destructive cleanup\n' >&2
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        die "unknown option: $1"
        ;;
    esac
  done
}

# Snapshot copies are named <prefix><study>-snapshot-YYYY-MM-DDTHH:MM:SS.
is_snapshot_name() {
  [[ "$1" == *-snapshot-[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9] ]]
}

has_wildcard() {
  [[ "$1" == *[\*\?\[]* ]]
}

validate_args() {
  local prefix
  local study_id
  local collection_name

  [[ -n "$PROJECT_ID" ]] || die "--project is required"
  [[ -n "$DATABASE_ID" ]] || die "--database is required"

  case "$STORAGE_BACKEND" in
    gcloud)
      [[ -n "$STORAGE_BUCKET" ]] || die "--bucket is required unless --storage-backend none is used"
      [[ "$STORAGE_BUCKET" =~ ^[a-z0-9][a-z0-9._-]*[a-z0-9]$ ]] \
        || die "--bucket takes a bucket name such as revisit-utah.appspot.com, not a gs:// URL, path or wildcard: $STORAGE_BUCKET"
      ;;
    none)
      ;;
    *)
      die "--storage-backend must be gcloud or none: $STORAGE_BACKEND"
      ;;
  esac

  if [[ ! "$JOBS" =~ ^[1-9][0-9]*$ ]]; then
    die "--jobs must be a positive integer: $JOBS"
  fi

  for prefix in "${PREFIXES[@]}"; do
    # Every discovered name starting with the prefix is deleted, so a short or
    # empty prefix would match unrelated data.
    [[ "$prefix" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*-$ ]] \
      || die "--prefix must be a name ending in \"-\", such as prod- or dev-: '$prefix'"
  done

  if [[ "$INCLUDE_SNAPSHOTS" -eq 1 && "$DISCOVER_FIRESTORE" -eq 0 ]]; then
    die "--include-snapshots needs Firestore discovery to find snapshot collections; remove --no-discover-firestore"
  fi

  for study_id in "${STUDIES[@]}"; do
    [[ "$study_id" != */* ]] || die "--study cannot contain '/': $study_id"
    if has_wildcard "$study_id"; then
      [[ "$DISCOVER_FIRESTORE" -eq 1 ]] \
        || die "--study wildcard $study_id needs Firestore discovery; remove --no-discover-firestore"
      [[ "$DISCOVER_STORAGE" -eq 1 || "$STORAGE_BACKEND" == "none" ]] \
        || die "--study wildcard $study_id needs storage discovery; remove --no-discover-storage"
    fi
  done

  for collection_name in "${EXTRA_FIRESTORE_COLLECTIONS[@]}"; do
    [[ "$collection_name" != */* ]] || die "--collection takes a top-level collection name without '/': $collection_name"
    ! has_wildcard "$collection_name" || die "--collection takes an exact name; wildcards are not supported: $collection_name"
    [[ "$collection_name" != "user-management" ]] || die "--collection cannot be user-management; it is always preserved"
  done

  if [[ "$STUDY_FILTER_SET" -eq 0 ]]; then
    [[ -f "$GLOBAL_CONFIG" ]] || die "global config not found: $GLOBAL_CONFIG (set --global-config or pass --study)"
  fi
}

require_commands() {
  command -v node >/dev/null 2>&1 || die "node is required to read $GLOBAL_CONFIG"

  if [[ "$DRY_RUN" -eq 0 ]]; then
    command -v firebase >/dev/null 2>&1 || die "firebase CLI is required"
  fi

  # Planning always reads Firestore (and the bucket) with the gcloud login.
  command -v gcloud >/dev/null 2>&1 || die "gcloud is required to plan and run cleanup"
}

confirm_destructive_run() {
  local collection_name
  local storage_prefix

  if [[ "$DRY_RUN" -eq 1 ]]; then
    return 0
  fi

  printf 'About to delete Firebase study data from project %s:\n' "$PROJECT_ID"
  for collection_name in "${FIRESTORE_COLLECTIONS[@]}"; do
    printf '  firestore %s\n' "$collection_name"
  done
  for storage_prefix in "${STORAGE_PREFIXES[@]}"; do
    printf '  storage gs://%s/%s/**\n' "$STORAGE_BUCKET" "$storage_prefix"
  done
  printf 'Firestore user-management will be preserved.\n'
  printf 'Type delete to continue: '

  local confirmation
  read -r confirmation || die "no confirmation received; nothing deleted"
  [[ "$confirmation" == "delete" ]] || die "confirmation did not match"
}

# Read-only Firestore REST calls, authenticated with the gcloud user:
#   list-collections            prints every top-level collection ID
#   plan-collections [keep] C.. prints the delete paths for collections C. Empty
#                               collections are dropped. With keep=1, a collection
#                               holding a snapshot index keeps that "snapshots"
#                               document and is planned as its other documents.
firestore_api() {
  local access_token
  access_token="$(gcloud auth print-access-token)" || return 1

  FIRESTORE_ACCESS_TOKEN="$access_token" node -e '
const https = require("https");

const [projectId, databaseId, mode, ...args] = process.argv.slice(1);
const documentsPath = `/v1/projects/${projectId}/databases/${encodeURIComponent(databaseId)}/documents`;

function request(method, path, body) {
  const payload = body ? JSON.stringify(body) : "";
  return new Promise((resolve, reject) => {
    const req = https.request({
      method,
      hostname: "firestore.googleapis.com",
      path,
      headers: {
        Authorization: `Bearer ${process.env.FIRESTORE_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
    }, (response) => {
      let data = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { data += chunk; });
      response.on("end", () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`Firestore request ${method} ${path} failed with HTTP ${response.statusCode}: ${data}`));
          return;
        }
        resolve(JSON.parse(data || "{}"));
      });
    });
    req.on("error", reject);
    req.end(payload);
  });
}

async function listCollectionIds() {
  const ids = [];
  let pageToken;
  do {
    const page = await request("POST", `${documentsPath}:listCollectionIds`, { pageSize: 300, pageToken });
    ids.push(...(page.collectionIds || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return ids.sort();
}

// showMissing includes documents that only exist as parents of subcollections.
async function listDocumentIds(collectionId) {
  const ids = [];
  let pageToken;
  do {
    const query = new URLSearchParams({ pageSize: "300", showMissing: "true", "mask.fieldPaths": "__name__" });
    if (pageToken) query.set("pageToken", pageToken);
    const page = await request("GET", `${documentsPath}/${encodeURIComponent(collectionId)}?${query}`);
    ids.push(...(page.documents || []).map((document) => decodeURIComponent(document.name.split("/").pop())));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return ids;
}

async function planCollection(collectionId, keepSnapshotIndex) {
  const documentIds = await listDocumentIds(collectionId);
  if (!keepSnapshotIndex || !documentIds.includes("snapshots")) {
    return { paths: documentIds.length > 0 ? [collectionId] : [] };
  }
  return {
    paths: documentIds.filter((id) => id !== "snapshots").map((id) => `${collectionId}/${id}`),
    kept: `${collectionId}/snapshots`,
  };
}

async function run() {
  if (mode === "list-collections") {
    (await listCollectionIds()).forEach((id) => console.log(id));
    return;
  }
  const [keep, ...collectionIds] = args;
  const plans = [];
  for (let i = 0; i < collectionIds.length; i += 16) {
    plans.push(...await Promise.all(collectionIds.slice(i, i + 16).map((id) => planCollection(id, keep === "1"))));
  }
  plans.forEach(({ paths, kept }) => {
    if (kept) console.error(`[keep] firestore ${kept} (snapshot index)`);
    paths.forEach((path) => console.log(path));
  });
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
' "$PROJECT_ID" "$DATABASE_ID" "$@"
}

discover_firestore_collections() {
  firestore_api list-collections
}

plan_firestore_paths() {
  firestore_api plan-collections "$((1 - INCLUDE_SNAPSHOTS))" "$@"
}

should_delete_discovered_collection() {
  local collection_name="$1"
  local prefix
  local study_id
  local target

  if [[ "$STUDY_FILTER_SET" -eq 0 && "$collection_name" == "_revisit" ]]; then
    return 0
  fi

  if [[ "$collection_name" == "user-management" ]]; then
    return 1
  fi

  if [[ "$INCLUDE_SNAPSHOTS" -eq 0 ]] && is_snapshot_name "$collection_name"; then
    return 1
  fi

  for prefix in "${PREFIXES[@]}"; do
    if [[ "$STUDY_FILTER_SET" -eq 1 ]]; then
      for study_id in "${STUDIES[@]}"; do
        target="${prefix}${study_id}"
        # Unquoted on purpose: study IDs may be wildcards.
        if [[ "$collection_name" == $target ]]; then
          return 0
        fi
        if [[ "$INCLUDE_SNAPSHOTS" -eq 1 && "$collection_name" == $target-snapshot-* ]]; then
          return 0
        fi
      done
      continue
    fi

    if [[ "$collection_name" == "$prefix"* ]]; then
      return 0
    fi
  done

  return 1
}

build_firestore_collections() {
  local collection_name
  local prefix
  local study_id
  local target
  local discovered_collections
  local collections=()

  if [[ "$STUDY_FILTER_SET" -eq 0 ]]; then
    collections+=("_revisit")
  fi

  for collection_name in "${EXTRA_FIRESTORE_COLLECTIONS[@]}"; do
    if ! array_contains "$collection_name" "${collections[@]}"; then
      collections+=("$collection_name")
    fi
  done

  for prefix in "${PREFIXES[@]}"; do
    for study_id in "${STUDIES[@]}"; do
      ! has_wildcard "$study_id" || continue
      target="${prefix}${study_id}"
      if ! array_contains "$target" "${collections[@]}"; then
        collections+=("$target")
      fi
    done
  done

  if [[ "$DISCOVER_FIRESTORE" -eq 1 ]]; then
    discovered_collections="$(discover_firestore_collections)" || return 1
    while IFS= read -r collection_name; do
      if should_delete_discovered_collection "$collection_name" \
        && ! array_contains "$collection_name" "${collections[@]}"; then
        collections+=("$collection_name")
      fi
    done <<< "$discovered_collections"
  fi

  [[ "${#collections[@]}" -eq 0 ]] || plan_firestore_paths "${collections[@]}"
}

# Deletes a collection, or a document and its subcollections, recursively.
delete_firestore_path() {
  local firestore_path="$1"

  [[ "${firestore_path%%/*}" != "user-management" ]] || die "refusing to delete user-management"
  [[ -n "$firestore_path" ]] || die "empty Firestore path"

  run_command \
    firebase \
    --project "$PROJECT_ID" \
    firestore:delete \
    --database "$DATABASE_ID" \
    --recursive \
    --force \
    "$firestore_path"
}

# Returns 0 when the URL has objects, 1 when it matches none, and 2 on any other
# listing failure (for example, missing permission), which must not look empty.
gcloud_storage_url_has_matches() {
  local url="$1"
  local errors

  if errors="$(gcloud storage ls "$url" 2>&1 >/dev/null)"; then
    return 0
  fi
  if [[ "$errors" == *"matched no objects"* ]]; then
    return 1
  fi
  printf 'error: could not list %s:\n%s\n' "$url" "$errors" >&2
  return 2
}

should_delete_storage_prefix() {
  local storage_prefix="$1"
  local prefix
  local study_id
  local target

  [[ -n "$storage_prefix" ]] || return 1
  [[ "$storage_prefix" != "user-management" ]] || return 1
  [[ "$INCLUDE_SNAPSHOTS" -eq 1 ]] || ! is_snapshot_name "$storage_prefix" || return 1

  for prefix in "${PREFIXES[@]}"; do
    if [[ "$STUDY_FILTER_SET" -eq 1 ]]; then
      for study_id in "${STUDIES[@]}"; do
        target="${prefix}${study_id}"
        # Unquoted on purpose: study IDs may be wildcards.
        if [[ "$storage_prefix" == $target ]]; then
          return 0
        fi
        if [[ "$INCLUDE_SNAPSHOTS" -eq 1 && "$storage_prefix" == $target-snapshot-* ]]; then
          return 0
        fi
      done
      continue
    fi

    if [[ "$storage_prefix" == "$prefix"* ]]; then
      return 0
    fi
  done

  return 1
}

discover_gcloud_storage_prefixes() {
  local url
  local storage_prefix
  local top_level_urls

  # List only the bucket's top level: one cheap call, where an absent prod-/dev-
  # prefix is valid but an authentication or listing failure stops cleanup.
  top_level_urls="$(gcloud storage ls "gs://$STORAGE_BUCKET/")" || return 1
  while IFS= read -r url; do
    [[ "$url" == "gs://$STORAGE_BUCKET/"*/ ]] || continue
    storage_prefix="${url#gs://"$STORAGE_BUCKET"/}"
    storage_prefix="${storage_prefix%/}"
    if should_delete_storage_prefix "$storage_prefix"; then
      printf '%s\n' "$storage_prefix"
    fi
  done <<< "$top_level_urls"
}

build_storage_prefixes() {
  local prefix
  local study_id
  local target
  local storage_prefix
  local discovered_prefixes
  local storage_prefixes=()

  [[ "$STORAGE_BACKEND" == "gcloud" ]] || return 0

  for prefix in "${PREFIXES[@]}"; do
    for study_id in "${STUDIES[@]}"; do
      ! has_wildcard "$study_id" || continue
      target="${prefix}${study_id}"
      if ! array_contains "$target" "${storage_prefixes[@]}"; then
        storage_prefixes+=("$target")
      fi

      # Discovery lists snapshots by name; without it, fall back to a wildcard.
      if [[ "$INCLUDE_SNAPSHOTS" -eq 1 && "$STUDY_FILTER_SET" -eq 1 && "$DISCOVER_STORAGE" -eq 0 ]]; then
        storage_prefix="${target}-snapshot-*"
        if ! array_contains "$storage_prefix" "${storage_prefixes[@]}"; then
          storage_prefixes+=("$storage_prefix")
        fi
      fi
    done
  done

  if [[ "$DISCOVER_STORAGE" -eq 1 ]]; then
    discovered_prefixes="$(discover_gcloud_storage_prefixes)" || return 1
    while IFS= read -r storage_prefix; do
      if ! array_contains "$storage_prefix" "${storage_prefixes[@]}"; then
        storage_prefixes+=("$storage_prefix")
      fi
    done <<< "$discovered_prefixes"
  fi

  printf '%s\n' "${storage_prefixes[@]}"
}

delete_storage_prefix() {
  local prefix="$1"
  local storage_url="gs://$STORAGE_BUCKET/$prefix/**"
  local status=0

  [[ -n "$prefix" ]] || die "empty storage prefix"
  [[ "$prefix" != "user-management" ]] || die "refusing to delete user-management storage prefix"

  if [[ "$DRY_RUN" -eq 0 ]]; then
    gcloud_storage_url_has_matches "$storage_url" || status=$?
    if [[ "$status" -eq 1 ]]; then
      printf '[skip] storage prefix %s matched no objects\n' "$prefix"
      return 0
    fi
    [[ "$status" -eq 0 ]] || return 1
  fi
  run_command gcloud storage rm --recursive "$storage_url"
}

# Reads non-empty lines from $2 into the global array named $1.
read_plan() {
  local -n plan="$1"
  local line

  plan=()
  while IFS= read -r line; do
    [[ -z "$line" ]] || plan+=("$line")
  done <<< "$2"
}

main() {
  local studies_output
  local collection_plan
  local storage_plan
  local collection_name
  local storage_prefix

  setup_colors
  parse_args "$@"
  validate_args
  require_commands

  if [[ "$STUDY_FILTER_SET" -eq 0 ]]; then
    studies_output="$(load_studies_from_global_config)" || die "could not read study IDs from $GLOBAL_CONFIG"
    read_plan STUDIES "$studies_output"
  fi

  printf 'Project: %s\n' "$PROJECT_ID"
  printf 'Firestore database: %s\n' "$DATABASE_ID"
  printf 'Storage backend: %s\n' "$STORAGE_BACKEND"
  if [[ "$STORAGE_BACKEND" != "none" ]]; then
    printf 'Storage bucket: %s\n' "$STORAGE_BUCKET"
  fi
  printf 'Mode: %s\n' "$([[ "$DRY_RUN" -eq 1 ]] && printf dry-run || printf execute)"
  printf 'Parallel jobs: %s\n' "$JOBS"
  printf 'Study count: %s\n' "${#STUDIES[@]}"

  collection_plan="$(build_firestore_collections)" || die "Firestore discovery failed; no data deleted"
  storage_plan="$(build_storage_prefixes)" || die "Storage discovery failed; no data deleted"
  read_plan FIRESTORE_COLLECTIONS "$collection_plan"
  read_plan STORAGE_PREFIXES "$storage_plan"

  if [[ "${#FIRESTORE_COLLECTIONS[@]}" -eq 0 && "${#STORAGE_PREFIXES[@]}" -eq 0 ]]; then
    printf 'Nothing to delete.\n'
    return 0
  fi

  confirm_destructive_run

  reset_parallel_state
  for collection_name in "${FIRESTORE_COLLECTIONS[@]}"; do
    start_task "firestore $collection_name" delete_firestore_path "$collection_name"
  done
  wait_for_all_tasks

  if [[ "$PARALLEL_FAILURES" -gt 0 ]]; then
    die "$PARALLEL_FAILURES Firestore cleanup task(s) failed"
  fi

  reset_parallel_state
  for storage_prefix in "${STORAGE_PREFIXES[@]}"; do
    start_task "storage $storage_prefix" delete_storage_prefix "$storage_prefix"
  done
  wait_for_all_tasks

  if [[ "$PARALLEL_FAILURES" -gt 0 ]]; then
    die "$PARALLEL_FAILURES storage cleanup task(s) failed"
  fi
}

main "$@"
