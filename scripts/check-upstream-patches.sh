#!/usr/bin/env bash
set -euo pipefail

UPSTREAM_REPOSITORY="${UPSTREAM_REPOSITORY:-gitroomhq/postiz-app}"
PATCH_CONFIG="${PATCH_CONFIG:-patches/upstream-patches.json}"

for command_name in gh jq base64; do
  if ! command -v "${command_name}" >/dev/null 2>&1; then
    echo "Missing required command: ${command_name}" >&2
    exit 2
  fi
done

if [[ ! -f "${PATCH_CONFIG}" ]]; then
  echo "Patch configuration not found: ${PATCH_CONFIG}" >&2
  exit 2
fi

latest_release="$({
  gh api "repos/${UPSTREAM_REPOSITORY}/releases/latest" --jq '.tag_name'
})"
latest_published_at="$({
  gh api "repos/${UPSTREAM_REPOSITORY}/releases/latest" --jq '.published_at'
})"

fetch_release_file() {
  local release_tag="$1"
  local path="$2"
  gh api "repos/${UPSTREAM_REPOSITORY}/contents/${path}?ref=${release_tag}" \
    --jq '.content' | tr -d '\n' | base64 --decode
}

check_youtube_refresh_token() {
  local release_tag="$1"
  local controller repository refresh_service youtube_provider
  local -a reasons=()

  controller="$(fetch_release_file "${release_tag}" 'apps/backend/src/api/routes/no.auth.integrations.controller.ts')"
  repository="$(fetch_release_file "${release_tag}" 'libraries/nestjs-libraries/src/database/prisma/integrations/integration.repository.ts')"
  refresh_service="$(fetch_release_file "${release_tag}" 'libraries/nestjs-libraries/src/integrations/refresh.integration.service.ts')"
  youtube_provider="$(fetch_release_file "${release_tag}" 'libraries/nestjs-libraries/src/integrations/social/youtube.provider.ts')"

  if grep -Eq 'refreshToken:[[:space:]]*body\.refresh' <<<"${controller}"; then
    reasons+=("the reconnect still stores body.refresh")
  fi
  if ! grep -Eq 'refreshToken:[[:space:]]*auth\.refreshToken' <<<"${controller}"; then
    reasons+=("the reconnect does not preserve auth.refreshToken")
  fi
  if ! grep -Eq 'expiresIn:[[:space:]]*auth\.expiresIn' <<<"${controller}"; then
    reasons+=("the reconnect does not preserve auth.expiresIn")
  fi
  if ! grep -Eq '\.\.\.\(refreshToken[[:space:]]*\?[[:space:]]*\{[[:space:]]*refreshToken[[:space:]]*\}[[:space:]]*:[[:space:]]*\{[[:space:]]*\}\)|refreshToken:[[:space:]]*refreshToken[[:space:]]*\|\|[[:space:]]*undefined|nonEmptyRefreshTokenUpdate\(refreshToken\)' <<<"${repository}"; then
    reasons+=("no recognized guard prevents an empty refresh token update")
  fi
  if grep -Eq '\.catch\(\([^)]*\)[[:space:]]*=>[[:space:]]*false\)|\.catch\(\(\)[[:space:]]*=>[[:space:]]*false\)' <<<"${refresh_service}"; then
    reasons+=("provider refresh errors are still discarded as false")
  fi
  if grep -Eq 'const pages[[:space:]]*=[[:space:]]*await this\.pages\(accessToken\)' <<<"${youtube_provider}"; then
    reasons+=("YouTube reConnect still masks provider errors through pages()")
  fi

  if ((${#reasons[@]} > 0)); then
    printf -v CHECK_REASON '%s; ' "${reasons[@]}"
    CHECK_REASON="${CHECK_REASON%; }"
    return 1
  fi

  CHECK_REASON="all required source-level guarantees are present"
  return 0
}

echo "Upstream repository: ${UPSTREAM_REPOSITORY}"
echo "Latest stable release: ${latest_release} (${latest_published_at})"

active_count=0
ready_count=0
global_reasons=()

while IFS=$'\t' read -r patch_id base_release issue_number pr_number; do
  [[ -n "${patch_id}" ]] || continue
  active_count=$((active_count + 1))

  issue_state="$(gh api "repos/${UPSTREAM_REPOSITORY}/issues/${issue_number}" --jq '.state | ascii_upcase')"
  pr_state="$(gh api "repos/${UPSTREAM_REPOSITORY}/pulls/${pr_number}" --jq 'if .merged_at then "MERGED" else (.state | ascii_upcase) end')"
  echo "Patch ${patch_id}: issue #${issue_number}=${issue_state}, PR #${pr_number}=${pr_state}, base=${base_release}"

  CHECK_REASON=""
  case "${patch_id}" in
    youtube-refresh-token)
      if check_youtube_refresh_token "${latest_release}"; then
        ready_count=$((ready_count + 1))
        echo "PATCH_READY ${patch_id} ${latest_release}"
      else
        echo "PATCH_REQUIRED ${patch_id}: ${CHECK_REASON}"
        global_reasons+=("${patch_id}: ${CHECK_REASON}")
      fi
      ;;
    *)
      echo "PATCH_REQUIRED ${patch_id}: no checker is implemented"
      global_reasons+=("${patch_id}: no checker is implemented")
      ;;
  esac
done < <(jq -r '.[] | select(.status == "ACTIVE") | [.id, .baseRelease, .issue, .pullRequest] | @tsv' "${PATCH_CONFIG}")

if ((active_count > 0 && ready_count == active_count)); then
  echo "UPSTREAM FIX AVAILABLE"
  echo "Safe candidate for migration back to official Postiz image: ${latest_release}"
  echo "All ${active_count} active local patch(es) are recognized in the same stable release."
else
  echo "LOCAL PATCH STILL REQUIRED"
  if ((active_count == 0)); then
    echo "Reason: no active patches are registered; review PATCHES.md before changing images."
  else
    printf 'Reason: %s\n' "${global_reasons[@]}"
    echo "Ready patches: ${ready_count}/${active_count}"
  fi
fi
