#!/usr/bin/env bash
# Verify the actual release APK and AAB produced by Gradle before publishing.
# Run from the repository root with both artifact paths as arguments.
set -euo pipefail

APK_PATH="${1:?usage: verify-android-release.sh <release.apk> <release.aab>}"
AAB_PATH="${2:?usage: verify-android-release.sh <release.apk> <release.aab>}"
EXPECTED_PACKAGE="${EXPECTED_PACKAGE:-com.vaultrunner.game}"
EXPECTED_VERSION_NAME="${EXPECTED_VERSION_NAME:?set EXPECTED_VERSION_NAME}"
EXPECTED_VERSION_CODE="${EXPECTED_VERSION_CODE:?set EXPECTED_VERSION_CODE}"

for artifact in "$APK_PATH" "$AAB_PATH"; do
  if [[ ! -s "$artifact" ]]; then
    echo "::error::Android release artifact missing or empty: $artifact"
    exit 1
  fi
done

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [[ -z "$SDK_ROOT" || ! -d "$SDK_ROOT/build-tools" ]]; then
  echo "::error::Android SDK build-tools were not found"
  exit 1
fi

AAPT="$(find "$SDK_ROOT/build-tools" -maxdepth 2 -type f -name aapt -print | sort -V | tail -n 1)"
if [[ -z "$AAPT" ]]; then
  echo "::error::aapt was not found in $SDK_ROOT/build-tools"
  exit 1
fi
APKSIGNER="$(dirname "$AAPT")/apksigner"
if [[ ! -x "$APKSIGNER" ]]; then
  echo "::error::apksigner was not found next to $AAPT"
  exit 1
fi

# Read identity and version from the manifest inside the finished APK, not from
# Gradle inputs. The main build step performs this check too; keep this verifier
# independently useful when a saved artifact is checked later.
BADGING="$("$AAPT" dump badging "$APK_PATH")"
PACKAGE_LINE="$(printf '%s\n' "$BADGING" | grep '^package:' | head -n 1)"
EXPECTED_BADGING="package: name='$EXPECTED_PACKAGE' versionCode='$EXPECTED_VERSION_CODE' versionName='$EXPECTED_VERSION_NAME'"
if [[ "$PACKAGE_LINE" != "$EXPECTED_BADGING"* ]]; then
  echo "::error::APK identity/version mismatch"
  echo "expected: $EXPECTED_BADGING"
  echo "actual:   $PACKAGE_LINE"
  exit 1
fi
printf '%s\n' "$PACKAGE_LINE"

# Phones stay portrait; MainActivity requests sensor-landscape for tablets at
# smallestScreenWidthDp >= 600. The packaged manifest must not pin one global
# orientation and the Java form-factor branch must remain in the release source.
MANIFEST_TREE="$("$AAPT" dump xmltree "$APK_PATH" AndroidManifest.xml)"
ORIENTATION_LINE="$(printf '%s\n' "$MANIFEST_TREE" | grep 'android:screenOrientation' | head -n 1 || true)"
if [[ -z "$ORIENTATION_LINE" || "$ORIENTATION_LINE" =~ portrait|landscape ]]; then
  echo "::error::APK manifest must leave orientation unspecified for the tablet/phone policy"
  echo "actual: ${ORIENTATION_LINE:-<not present>}"
  exit 1
fi
ACTIVITY_SOURCE="android/app/src/main/java/com/vaultrunner/game/MainActivity.java"
grep -Fq 'smallestWidthDp >= 600' "$ACTIVITY_SOURCE"
grep -Fq 'ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE' "$ACTIVITY_SOURCE"
grep -Fq 'ActivityInfo.SCREEN_ORIENTATION_PORTRAIT' "$ACTIVITY_SOURCE"
printf 'APK manifest orientation: dynamic form-factor policy (%s)\n' "$ORIENTATION_LINE"

# A successful apksigner verification checks the signature block and every
# signed APK entry. Require one release signer and print its public certificate
# fingerprint so the check is auditable in the Actions log.
APK_SIGNATURE="$("$APKSIGNER" verify --verbose --print-certs "$APK_PATH")"
printf '%s\n' "$APK_SIGNATURE"
grep -Fq 'Number of signers: 1' <<<"$APK_SIGNATURE"
APK_CERT_RAW="$(awk 'tolower($0) ~ /sha.?256/ { print $NF; exit }' <<<"$APK_SIGNATURE")"
APK_CERT_SHA256="$(printf '%s' "$APK_CERT_RAW" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-f0-9')"
if [[ ! "$APK_CERT_SHA256" =~ ^[a-f0-9]{64}$ ]]; then
  APK_CERT_LINES="$(grep -iE 'sha[- ]?256|fingerprint' <<<"$APK_SIGNATURE" | tr '\n' ';' || true)"
  echo "::error::Could not read the APK signing certificate fingerprint (raw: ${APK_CERT_RAW:-<empty>}; candidate lines: ${APK_CERT_LINES:-<none>})"
  exit 1
fi

# AABs are JAR-signed rather than APK-signed. Verify the signature cryptographically,
# require the signature metadata, and validate the ZIP CRCs and essential app files.
AAB_SIGNATURE_LOG="$(mktemp)"
trap 'rm -f "$AAB_SIGNATURE_LOG"' EXIT
if ! jarsigner -verify -verbose -certs "$AAB_PATH" >"$AAB_SIGNATURE_LOG" 2>&1; then
  cat "$AAB_SIGNATURE_LOG"
  echo "::error::AAB JAR signature verification failed"
  exit 1
fi
if ! grep -Eiq '^[[:space:]]*jar verified\.' "$AAB_SIGNATURE_LOG"; then
  cat "$AAB_SIGNATURE_LOG"
  echo "::error::AAB is not cryptographically verified as a signed JAR"
  exit 1
fi
grep -Ei '^[[:space:]]*jar verified\.' "$AAB_SIGNATURE_LOG" | tail -n 1 | sed 's/^[[:space:]]*//' || true
AAB_CERT_RAW="$(keytool -printcert -jarfile "$AAB_PATH" 2>/dev/null | sed -nE 's/^[[:space:]]*SHA256:[[:space:]]*//p' | head -n 1)"
AAB_CERT_SHA256="$(printf '%s' "$AAB_CERT_RAW" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-f0-9')"
if [[ ! "$AAB_CERT_SHA256" =~ ^[a-f0-9]{64}$ ]]; then
  echo "::error::Could not read the AAB signing certificate fingerprint (raw: ${AAB_CERT_RAW:-<empty>})"
  exit 1
fi
if [[ "$APK_CERT_SHA256" != "$AAB_CERT_SHA256" ]]; then
  echo "::error::APK and AAB are signed by different certificates"
  echo "APK SHA-256: $APK_CERT_SHA256"
  echo "AAB SHA-256: $AAB_CERT_SHA256"
  exit 1
fi
printf 'APK/AAB signer match: SHA-256 %s\n' "$APK_CERT_SHA256"

python3 - "$APK_PATH" "$AAB_PATH" <<'PY'
import re
import sys
import zipfile

apk_path, aab_path = sys.argv[1:]
required_apk = {
    'AndroidManifest.xml',
    'classes.dex',
    'assets/index.html',
    'assets/js/game.js',
    'assets/assets/hero-run.png',
}
required_aab = {
    'base/manifest/AndroidManifest.xml',
    'base/dex/classes.dex',
    'base/assets/index.html',
    'base/assets/js/game.js',
    'base/assets/assets/hero-run.png',
}

for path, required, kind in (
    (apk_path, required_apk, 'APK'),
    (aab_path, required_aab, 'AAB'),
):
    with zipfile.ZipFile(path) as archive:
        damaged = archive.testzip()
        if damaged:
            raise SystemExit(f'{kind} ZIP CRC failure in {damaged}')
        names = set(archive.namelist())
        missing = sorted(required - names)
        if missing:
            raise SystemExit(f'{kind} is missing required game files: {", ".join(missing)}')
        if kind == 'AAB':
            signatures = [
                name for name in names
                if re.fullmatch(r'META-INF/[^/]+\.(RSA|DSA|EC)', name, re.IGNORECASE)
            ]
            if not signatures:
                raise SystemExit('AAB has no JAR signature certificate under META-INF')
        print(f'ok - {kind}: ZIP CRCs valid; manifest, DEX, and game assets present')
PY

APK_SHA256="$(sha256sum "$APK_PATH" | awk '{print $1}')"
AAB_SHA256="$(sha256sum "$AAB_PATH" | awk '{print $1}')"
printf 'APK SHA-256: %s\nAAB SHA-256: %s\n' "$APK_SHA256" "$AAB_SHA256"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo '## Release package verification'
    echo "- Package: \`$EXPECTED_PACKAGE\`"
    echo "- Version: \`$EXPECTED_VERSION_NAME\` (versionCode \`$EXPECTED_VERSION_CODE\`)"
    echo '- APK: signature verified; package/version and game assets verified.'
    echo '- AAB: JAR signature and bundle contents verified; APK/AAB signer certificate fingerprints match.'
    echo "- Signing certificate SHA-256: \`$APK_CERT_SHA256\`"
    echo "- APK SHA-256: \`$APK_SHA256\`"
    echo "- AAB SHA-256: \`$AAB_SHA256\`"
  } >> "$GITHUB_STEP_SUMMARY"
fi
