import concurrent.futures
import io
import json
import os
import re
import sqlite3
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import fitz
import pytesseract
from PIL import Image

TESSERACT_CANDIDATES = [
    r"C:\Program Files\Tesseract-OCR\tesseract.exe",
    r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
]
for candidate in TESSERACT_CANDIDATES:
    if os.path.exists(candidate):
        pytesseract.pytesseract.tesseract_cmd = candidate
        break

ROOT_DIR = Path(__file__).resolve().parent.parent
PDF_DIR = ROOT_DIR / "dev-data" / "dsn-mui-pdfs"
DB_PATH = ROOT_DIR / "dev-data" / "dsn-mui-content.db"
API_BASE = "https://maktab.my.id/api/search_dsn_mui"
USER_AGENT = "Maktabah-DSN-MUI-OCR/1.0 (+https://maktab.my.id)"


def extract_drive_params(url: str) -> tuple[str, str]:
    parsed = urllib.parse.urlparse(url or "")
    qs = urllib.parse.parse_qs(parsed.query)
    resourcekey = qs.get("resourcekey", [""])[0]
    m = re.search(r"/file/d/([a-zA-Z0-9_-]+)", url or "")
    if m:
        return m.group(1), resourcekey
    if "id" in qs and qs["id"]:
        return qs["id"][0], resourcekey
    return "", resourcekey


def fetch_fatwa_list() -> list[dict]:
    items = []
    page = 1
    while True:
        req = urllib.request.Request(
            f"{API_BASE}?limit=100&page={page}",
            headers={"User-Agent": USER_AGENT},
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        batch = payload.get("data") or []
        if not batch:
            break
        items.extend(batch)
        if len(items) >= int(payload.get("total") or 0):
            break
        page += 1
    return items


def download_drive_pdf(file_id: str, resourcekey: str, dest_path: Path) -> bool:
    if dest_path.exists() and dest_path.stat().st_size > 1024:
        with open(dest_path, "rb") as f:
            if f.read(5) == b"%PDF-":
                return True

    rk = f"&resourcekey={urllib.parse.quote(resourcekey)}" if resourcekey else ""
    urls = [
        f"https://drive.usercontent.google.com/download?id={file_id}{rk}&export=download&confirm=t",
        f"https://drive.google.com/uc?export=download&id={file_id}{rk}",
    ]
    for url in urls:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read()
            if data[:5] == b"%PDF-":
                dest_path.write_bytes(data)
                return True
        except Exception:
            continue
    return False


def ocr_image_bytes(png_bytes: bytes) -> str:
    img = Image.open(io.BytesIO(png_bytes))
    text = pytesseract.image_to_string(img, lang="ind+eng+ara", config="--psm 6")
    return re.sub(r"\s+", " ", text).strip()


def extract_pdf_pages(pdf_path: Path) -> list[tuple[int, str, str]]:
    doc = fitz.open(pdf_path)
    pages_to_ocr = []
    results: dict[int, tuple[str, str]] = {}

    try:
        for idx in range(len(doc)):
            page_num = idx + 1
            page = doc[idx]
            embedded = re.sub(r"\s+", " ", page.get_text("text") or "").strip()
            if len(embedded) >= 80:
                results[page_num] = (embedded, "text")
            else:
                pix = page.get_pixmap(matrix=fitz.Matrix(200 / 72, 200 / 72), colorspace=fitz.csGRAY)
                pages_to_ocr.append((page_num, pix.tobytes("png")))
    finally:
        doc.close()

    if pages_to_ocr:
        workers = min(4, max(1, (os.cpu_count() or 2) // 2))
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            future_map = {
                pool.submit(ocr_image_bytes, png_bytes): page_num
                for page_num, png_bytes in pages_to_ocr
            }
            for fut in concurrent.futures.as_completed(future_map):
                page_num = future_map[fut]
                try:
                    ocr_text = fut.result()
                except Exception:
                    ocr_text = ""
                results[page_num] = (ocr_text, "ocr")

    return [(p, results[p][0], results[p][1]) for p in sorted(results)]


def ensure_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS dsn_mui_docs (
            number_text TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            pdf_url TEXT NOT NULL,
            page_count INTEGER NOT NULL DEFAULT 0,
            text_chars INTEGER NOT NULL DEFAULT 0,
            ocr_pages INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dsn_mui_pages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            number_text TEXT NOT NULL,
            page_num INTEGER NOT NULL,
            method TEXT NOT NULL,
            content TEXT NOT NULL,
            UNIQUE(number_text, page_num)
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS dsn_mui_pages_fts USING fts5(
            number_text UNINDEXED,
            page_num UNINDEXED,
            content,
            tokenize='unicode61 remove_diacritics 2'
        );
        """
    )


def save_fatwa_pages(
    conn: sqlite3.Connection,
    number_text: str,
    title: str,
    pdf_url: str,
    pages: list[tuple[int, str, str]],
) -> None:
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    total_chars = sum(len(t) for _, t, _ in pages)
    ocr_count = sum(1 for _, _, m in pages if m == "ocr")

    with conn:
        conn.execute("DELETE FROM dsn_mui_pages_fts WHERE number_text = ?", (number_text,))
        conn.execute("DELETE FROM dsn_mui_pages WHERE number_text = ?", (number_text,))
        for page_num, content, method in pages:
            conn.execute(
                "INSERT INTO dsn_mui_pages (number_text, page_num, method, content) VALUES (?, ?, ?, ?)",
                (number_text, page_num, method, content),
            )
            if content:
                conn.execute(
                    "INSERT INTO dsn_mui_pages_fts (number_text, page_num, content) VALUES (?, ?, ?)",
                    (number_text, page_num, content),
                )
        conn.execute(
            """
            INSERT INTO dsn_mui_docs (number_text, title, pdf_url, page_count, text_chars, ocr_pages, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(number_text) DO UPDATE SET
              title = excluded.title,
              pdf_url = excluded.pdf_url,
              page_count = excluded.page_count,
              text_chars = excluded.text_chars,
              ocr_pages = excluded.ocr_pages,
              updated_at = excluded.updated_at
            """,
            (number_text, title, pdf_url, len(pages), total_chars, ocr_count, now_iso),
        )


def main() -> int:
    PDF_DIR.mkdir(parents=True, exist_ok=True)
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(DB_PATH)
    ensure_db(conn)

    fatwas = fetch_fatwa_list()
    print(f"Total fatwa dari API: {len(fatwas)}", flush=True)

    done_rows = {
        row[0]: row[1]
        for row in conn.execute("SELECT number_text, text_chars FROM dsn_mui_docs").fetchall()
    }

    processed = 0
    skipped = 0
    failed = []

    for idx, fatwa in enumerate(fatwas, 1):
        number_text = fatwa["number_text"]
        title = fatwa["title"]
        pdf_url = fatwa["pdf_url"]

        if done_rows.get(number_text, 0) > 0:
            skipped += 1
            continue

        file_id, resourcekey = extract_drive_params(pdf_url)
        if not file_id:
            print(f"[{idx}/{len(fatwas)}] SKIP no drive id: {number_text}", flush=True)
            failed.append((number_text, "no_drive_id"))
            continue

        safe_name = re.sub(r"[^a-zA-Z0-9_-]+", "_", number_text) + ".pdf"
        pdf_path = PDF_DIR / safe_name

        if not download_drive_pdf(file_id, resourcekey, pdf_path):
            print(f"[{idx}/{len(fatwas)}] FAIL download: {number_text}", flush=True)
            failed.append((number_text, "download_failed"))
            continue

        try:
            t0 = time.time()
            pages = extract_pdf_pages(pdf_path)
            save_fatwa_pages(conn, number_text, title, pdf_url, pages)
            elapsed = time.time() - t0
            ocr_p = sum(1 for _, _, m in pages if m == "ocr")
            chars = sum(len(t) for _, t, _ in pages)
            processed += 1
            print(
                f"[{idx}/{len(fatwas)}] OK {number_text} | {len(pages)} hal (OCR {ocr_p}) | {chars} chars | {elapsed:.1f}s",
                flush=True,
            )
        except Exception as exc:
            print(f"[{idx}/{len(fatwas)}] FAIL parse/ocr {number_text}: {exc}", flush=True)
            failed.append((number_text, str(exc)))

    conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
    conn.close()
    print(
        f"Selesai. Baru diproses: {processed}, sudah ada: {skipped}, gagal: {len(failed)}",
        flush=True,
    )
    if failed:
        print("Daftar gagal:", failed, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
