#!/usr/bin/env python3
"""Extract and sanitize the M3U bundled in GETOUT's latest public release APK."""

from __future__ import annotations

import argparse
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from urllib.request import Request, urlopen


RELEASE_API = "https://api.github.com/repos/leeshin5757/getout/releases/latest"
APK_ASSET_NAME = "getout.apk"
PLAYLIST_PATH = "assets/m3u.txt"
MAX_APK_BYTES = 200 * 1024 * 1024

SENSITIVE_QUERY_PARAMETER = re.compile(
    r"([?&](?:access[_-]?token|refresh[_-]?token|token|livodtoken|play_token|"
    r"api[_-]?key|authorization|auth|password|passwd|username|user|session|"
    r"credential|signature|sig|mac|gmac|key)=)[^&#\s]+",
    re.IGNORECASE,
)
URL_USERINFO = re.compile(r"(https?://)[^/@\s:]+:[^/@\s]+@", re.IGNORECASE)
HTTP_URL = re.compile(r"^\s*https?://", re.IGNORECASE)


def fetch_bytes(url: str, *, github_api: bool = False) -> bytes:
    headers = {"User-Agent": "freetvco-getout-playlist-updater"}
    if github_api:
        headers["Accept"] = "application/vnd.github+json"
        headers["X-GitHub-Api-Version"] = "2022-11-28"

    request = Request(url, headers=headers)
    with urlopen(request, timeout=60) as response:
        data = response.read(MAX_APK_BYTES + 1)
    if len(data) > MAX_APK_BYTES:
        raise ValueError("Downloaded APK exceeds the configured size limit.")
    return data


def latest_release_apk() -> bytes:
    release_data = fetch_bytes(RELEASE_API, github_api=True)
    release = json.loads(release_data.decode("utf-8"))
    assets = [
        asset
        for asset in release.get("assets", [])
        if asset.get("name") == APK_ASSET_NAME and asset.get("browser_download_url")
    ]
    if len(assets) != 1:
        raise ValueError(
            f"Expected one {APK_ASSET_NAME} asset in the latest public release; "
            f"found {len(assets)}."
        )
    return fetch_bytes(assets[0]["browser_download_url"])


def extract_playlist(apk_data: bytes) -> tuple[str, int, int, int]:
    try:
        with zipfile.ZipFile(io.BytesIO(apk_data)) as apk:
            raw_playlist = apk.read(PLAYLIST_PATH)
    except (KeyError, zipfile.BadZipFile) as error:
        raise ValueError(f"APK does not contain a readable {PLAYLIST_PATH}.") from error

    try:
        text = raw_playlist.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError("The embedded playlist is not valid UTF-8 text.") from error

    lines = text.replace("\r\n", "\n").replace("\r", "\n").splitlines()
    first_content = next((line.strip() for line in lines if line.strip()), "")
    if not re.match(r"^#EXTM3U(?:\s|$)", first_content):
        raise ValueError("The embedded file does not start with an M3U header.")

    entries = sum(line.lstrip().startswith("#EXTINF:") for line in lines)
    urls = sum(bool(HTTP_URL.match(line)) for line in lines)
    if entries == 0 or urls == 0:
        raise ValueError("The embedded M3U has no channel entries or HTTP(S) URLs.")

    redactions = 0
    sanitized_lines = []
    for line in lines:
        line, query_redactions = SENSITIVE_QUERY_PARAMETER.subn(r"\1REDACTED", line)
        line, userinfo_redactions = URL_USERINFO.subn(
            r"\1REDACTED:REDACTED@", line
        )
        redactions += query_redactions + userinfo_redactions
        sanitized_lines.append(line)

    sanitized = "\n".join(sanitized_lines).rstrip() + "\n"
    return sanitized, entries, urls, redactions


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--apk",
        type=Path,
        help="Use a local APK instead of downloading the latest public release.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("getout.m3u"),
        help="Playlist output path (default: getout.m3u).",
    )
    args = parser.parse_args()

    try:
        apk_data = args.apk.read_bytes() if args.apk else latest_release_apk()
        playlist, entries, urls, redactions = extract_playlist(apk_data)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(playlist, encoding="utf-8", newline="\n")
    except Exception as error:
        print(
            f"Playlist update failed ({type(error).__name__}); check that the latest "
            f"release contains a reachable {APK_ASSET_NAME}.",
            file=sys.stderr,
        )
        return 1

    print(
        f"Updated {args.output.name}: {entries} entries, {urls} HTTP(S) URLs; "
        f"redacted {redactions} credential-like URL fields."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
