#!/usr/bin/env python3
"""Download player images from a public Google Sheet using Selenium.

The script reads the sheet once, then visits each broadcast URL serially so
JavaScript-rendered images can load. Failed requests are not retried.

Usage:
  python3 assets/utils/download_player_images.py
  python3 assets/utils/download_player_images.py --limit 3

Only publicly accessible sheets and pages are supported. Confirm you have
permission to download images from the linked sites.
"""

from __future__ import annotations

import argparse
import csv
import mimetypes
import random
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urljoin, urlparse
from urllib.request import Request, urlopen

from selenium import webdriver
from selenium.common.exceptions import TimeoutException, WebDriverException
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait


DEFAULT_SHEET = "https://docs.google.com/spreadsheets/d/1kbc5i49Y-tj1-1cL_cwMF7-9PMnGCzVnVS78P4X_Qww/edit?gid=0#gid=0"
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
MAX_IMAGE_BYTES = 15 * 1024 * 1024
IMAGE_XPATH = '//*[@id="layout-body"]/div/section/div[1]/a/img'
SOOP_IMAGE_XPATH = '//*[@id="soop_wrap"]/div[2]/div[3]/div[1]/div[1]/a/span/div/img'


def column_index(value: str) -> int:
    """Convert spreadsheet column letters to a zero-based index."""
    text = value.strip().upper()
    if not re.fullmatch(r"[A-Z]+", text):
        raise argparse.ArgumentTypeError("컬럼은 A, B, ... 같은 영문자로 입력하세요.")
    number = 0
    for char in text:
        number = number * 26 + ord(char) - ord("A") + 1
    return number - 1


def csv_export_url(sheet_url: str) -> str:
    parsed = urlparse(sheet_url)
    match = re.search(r"/spreadsheets/d/([^/]+)", parsed.path)
    if not match:
        raise ValueError("Google Sheets 주소에서 문서 ID를 찾지 못했습니다.")
    gid = parse_qs(parsed.query).get("gid", ["0"])[0]
    query = urlencode({"format": "csv", "gid": gid})
    return f"https://docs.google.com/spreadsheets/d/{match.group(1)}/export?{query}"


def request_bytes(url: str, *, timeout: int, cap: int, referer: str | None = None) -> tuple[bytes, str]:
    headers = {"User-Agent": USER_AGENT}
    if referer:
        headers["Referer"] = referer
    req = Request(url, headers=headers)
    with urlopen(req, timeout=timeout) as response:
        content_type = response.headers.get_content_type()
        data = response.read(cap + 1)
        if len(data) > cap:
            raise ValueError(f"응답이 허용 크기({cap // (1024 * 1024)}MB)를 초과했습니다.")
        return data, content_type


def safe_filename(name: str, fallback: str) -> str:
    name = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", name).strip(" .")
    return (name or fallback)[:100]


def image_extension(url: str, content_type: str) -> str:
    suffix = Path(urlparse(url).path).suffix.lower()
    if suffix in {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".avif"}:
        return suffix
    return mimetypes.guess_extension(content_type) or ".img"


def main() -> int:
    parser = argparse.ArgumentParser(description="Google Sheet 선수 이미지 순차 다운로드 (Selenium)")
    parser.add_argument("--sheet-url", default=DEFAULT_SHEET, help="Google Sheets 주소 (기본: 요청에 제공된 시트)")
    parser.add_argument("--name-column", default="B", help="선수 이름 컬럼 (기본 B)")
    parser.add_argument("--url-column", default="F", help="방송국 주소 컬럼 (기본 F: E열 링크 주소 추출용)")
    parser.add_argument("--round", type=str, help="이 회차의 행만 처리 (예: 3)")
    parser.add_argument("--round-column", default="A", help="회차 컬럼 (기본 A)")
    parser.add_argument("--overwrite", action="store_true", help="기존 프로필 이미지도 다시 다운로드해 갱신")
    parser.add_argument("--output", default="assets/members", help="저장 폴더")
    parser.add_argument("--limit", type=int, default=None, help="처리할 데이터 행 수 제한 (예: 테스트용 --limit 3)")
    parser.add_argument("--only-player", action="append", help="특정 선수만 처리 (여러 번 지정 가능)")
    parser.add_argument("--delay", type=float, default=8.0, help="요청 사이 최소 대기 초 (기본 8초, 무작위 추가 대기 포함)")
    args = parser.parse_args()
    if args.delay < 2:
        parser.error("과도한 접근을 피하기 위해 --delay는 2초 이상이어야 합니다.")
    if args.limit is not None and args.limit < 1:
        parser.error("--limit은 1 이상이어야 합니다.")

    name_col = column_index(args.name_column)
    url_col = column_index(args.url_column)
    round_col = column_index(args.round_column)
    out_dir = Path(args.output)
    try:
        sheet_data, _ = request_bytes(csv_export_url(args.sheet_url), timeout=20, cap=8 * 1024 * 1024)
        rows = list(csv.reader(sheet_data.decode("utf-8-sig").splitlines()))
    except (HTTPError, URLError, TimeoutError, ValueError, UnicodeError) as exc:
        print(f"시트를 읽을 수 없습니다: {exc}", file=sys.stderr)
        return 1

    if len(rows) < 2:
        print("시트에 처리할 데이터 행이 없습니다.")
        return 0

    out_dir.mkdir(parents=True, exist_ok=True)
    last_request = time.monotonic()
    saved = skipped = 0

    def wait_before_request() -> None:
        nonlocal last_request
        elapsed = time.monotonic() - last_request
        time.sleep(max(0.0, args.delay + random.uniform(0, min(3.0, args.delay * 0.25)) - elapsed))

    # Skip the first row as the header; process rows in order, one at a time.
    data_rows = list(enumerate(rows[1:], start=2))
    if args.round is not None:
        data_rows = [(row_number, row) for row_number, row in data_rows
                     if len(row) > round_col and (re.search(r"\d+", row[round_col]) or [None])[0] == args.round]
    if args.only_player:
        data_rows = [(row_number, row) for row_number, row in data_rows
                     if len(row) > name_col and row[name_col].strip() in args.only_player]
    if args.limit is not None:
        data_rows = data_rows[:args.limit]
    report = out_dir / "failed_players.csv"
    failures_by_player: dict[str, tuple[str, str, str, str]] = {}
    if report.exists():
        try:
            with report.open("r", encoding="utf-8-sig", newline="") as file:
                for old in list(csv.reader(file))[1:]:
                    if len(old) >= 4 and old[1]:
                        failures_by_player[old[1]] = (old[0], old[1], old[2], old[3])
        except (OSError, csv.Error):
            print(f"기존 실패 목록을 읽지 못해 새 목록으로 시작합니다: {report}", file=sys.stderr)

    def fail(row_number: int, player: str, reason: str, page_url: str = "") -> None:
        print(f"행 {row_number} ({player}): {reason}", file=sys.stderr)
        failures_by_player[player] = (str(row_number), player, reason, page_url)

    def write_failure_report() -> None:
        with report.open("w", encoding="utf-8-sig", newline="") as file:
            writer = csv.writer(file)
            writer.writerow(["행", "선수", "실패 사유", "방송국 주소"])
            writer.writerows(sorted(failures_by_player.values(), key=lambda item: int(item[0]) if item[0].isdigit() else 0))

    options = Options()
    options.add_argument("--headless=new")
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
    options.add_argument("--disable-background-networking")
    options.add_argument("--window-size=1280,900")
    try:
        driver = webdriver.Chrome(options=options)
    except WebDriverException as exc:
        print(f"Chrome을 시작할 수 없습니다: {exc}", file=sys.stderr)
        return 1

    try:
        for row_number, row in data_rows:
            player = row[name_col].strip() if len(row) > name_col else f"row_{row_number}"
            page_url = row[url_col].strip() if len(row) > url_col else ""
            if not page_url:
                if player:
                    fail(row_number, player, "방송국 주소 없음")
                skipped += 1
                continue
            if urlparse(page_url).scheme not in {"http", "https"}:
                fail(row_number, player, "올바른 http(s) 주소가 아님", page_url)
                skipped += 1
                continue
            safe_player = safe_filename(player, f"row_{row_number}")
            existing_images = [path for path in out_dir.iterdir() if path.is_file() and path.stem == safe_player]
            if existing_images and not args.overwrite:
                print(f"행 {row_number} ({player}): 이미 저장되어 있어 건너뜀")
                failures_by_player.pop(player, None)
                skipped += 1
                continue

            try:
                host = (urlparse(page_url).hostname or "").lower()
                image_xpath = SOOP_IMAGE_XPATH if "soop" in host else IMAGE_XPATH
                wait_before_request()
                driver.get(page_url)
                last_request = time.monotonic()
                image = WebDriverWait(driver, 20).until(
                    lambda browser: next(
                        (el for el in browser.find_elements(By.XPATH, image_xpath)
                         if el.get_attribute("src") and browser.execute_script(
                             "return arguments[0].complete && arguments[0].naturalWidth > 0", el)),
                        False,
                    )
                )
                image_url = urljoin(page_url, image.get_attribute("currentSrc") or image.get_attribute("src"))
                wait_before_request()
                image_data, content_type = request_bytes(
                    image_url, timeout=20, cap=MAX_IMAGE_BYTES, referer=page_url
                )
                last_request = time.monotonic()
                if not content_type.startswith("image/"):
                    print(f"행 {row_number} ({player}): 이미지 응답이 아님, 건너뜀")
                    skipped += 1
                    continue
                filename = safe_player + image_extension(image_url, content_type)
                destination = out_dir / filename
                if destination.exists() and not args.overwrite:
                    destination = out_dir / f"{safe_player}_{row_number}{image_extension(image_url, content_type)}"
                destination.write_bytes(image_data)
                if args.overwrite:
                    for old_image in existing_images:
                        if old_image != destination:
                            old_image.unlink()
                print(f"행 {row_number} ({player}): 저장 완료 → {destination}")
                failures_by_player.pop(player, None)
                saved += 1
            except HTTPError as exc:
                last_request = time.monotonic()
                fail(row_number, player, f"HTTP {exc.code}", page_url)
                skipped += 1
                if exc.code in {429, 503}:
                    print("서버가 요청을 제한했습니다. 안전을 위해 실행을 중단합니다.", file=sys.stderr)
                    break
            except TimeoutException:
                last_request = time.monotonic()
                fail(row_number, player, "XPath 이미지가 나타나지 않거나 로드되지 않음", page_url)
                skipped += 1
            except (URLError, TimeoutError, OSError, ValueError) as exc:
                last_request = time.monotonic()
                fail(row_number, player, f"접근/저장 오류: {exc}", page_url)
                skipped += 1
            except WebDriverException as exc:
                last_request = time.monotonic()
                fail(row_number, player, f"브라우저 오류: {exc.msg[:200]}", page_url)
                skipped += 1
    finally:
        driver.quit()
        write_failure_report()

    print(f"완료: 저장 {saved}개, 건너뜀 {skipped}개, 실패 {len(failures_by_player)}명. 실패 목록: {report}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
