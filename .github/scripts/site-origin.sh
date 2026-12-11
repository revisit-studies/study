#!/usr/bin/env bash
set -euo pipefail

# Link previews need absolute image URLs. Use the origin of this repository's
# GitHub Pages site, which reflects a custom domain such as revisit.dev, and fall
# back to the default github.io origin when Pages is not enabled yet or the
# token cannot read it.
if ! pages_url=$(gh api "repos/$GITHUB_REPOSITORY/pages" --jq .html_url); then
  pages_url="https://$GITHUB_REPOSITORY_OWNER.github.io/"
fi
echo "REVISIT_SITE_ORIGIN=$(cut -d/ -f1-3 <<< "$pages_url")" >> "$GITHUB_ENV"
