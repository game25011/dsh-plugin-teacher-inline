"""Bounded bridge to the existing local textbook material store; no model calls."""
from __future__ import annotations
import contextlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

MAX_PAGES = 3
MAX_TEXT = 6500

def integer(value, name):
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(name + "必须是整数")
    return value

def load_library(config):
    tool = Path(config["materialToolDir"]).resolve(strict=True)
    root = Path(config["materialRoot"]).resolve(strict=True)
    if not tool.is_dir() or not root.is_dir():
        raise ValueError("教材工程或材料目录不存在")
    sys.path.insert(0, str(tool))
    from study_library import Library
    return Library(root), tool

def checked_book(library, book_id):
    if not isinstance(book_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", book_id):
        raise ValueError("教材标识无效")
    book = library.book(book_id)
    # The material cache must stay in the configured root, even with a linked book folder.
    target = (library.root / "books" / book_id).resolve()
    if not target.is_relative_to(library.root):
        raise ValueError("教材缓存目录越界")
    return book

def page_mode(request):
    mode = request.get("pageMode", "pdf")
    if mode not in ("pdf", "book"):
        raise ValueError("页码方式无效")
    return mode

def book_offset(book):
    offset = book.get("offset")
    return offset if isinstance(offset, int) and not isinstance(offset, bool) else None

def book_page(book, pdf_page):
    offset = book_offset(book)
    return None if offset is None else pdf_page - offset

def valid_book_page(book, value):
    total = book.get("total")
    return (isinstance(value, int) and not isinstance(value, bool)
            and isinstance(total, int) and 1 <= value <= total)

def book_view(book):
    offset = book_offset(book)
    page = book.get("page")
    toc = [{"index": i, "title": str(n.get("title", ""))[:300],
            "page": n.get("page"), "bookPage": n.get("bookPage"),
            "source": str(n.get("source", ""))[:100]}
           for i, n in enumerate(book.get("toc", [])) if isinstance(n, dict)]
    current = None if offset is None or not isinstance(page, int) else page - offset
    start = None if offset is None or not isinstance(book.get("start"), int) else book["start"] - offset
    end = None if offset is None or not isinstance(book.get("end"), int) else book["end"] - offset
    return ({key: book.get(key) for key in ["id", "title", "total", "page", "start", "end", "offset", "offsetSource"]}
            | {"bookPage": current if valid_book_page(book, current) else None,
               "bookStart": start if valid_book_page(book, start) else None,
               "bookEnd": end if valid_book_page(book, end) else None,
               "toc": toc})

def resolve_range(library, book_id, request):
    book = library.book(book_id)
    mode = page_mode(request)
    label = "书内" if mode == "book" else "PDF"
    start = integer(request.get("page"), "起始" + label + "页")
    raw_end = request.get("end")
    end = integer(start if raw_end is None else raw_end, "结束" + label + "页")
    offset = book_offset(book)
    if mode == "book":
        if offset is None:
            raise ValueError("这本书还没有校准书内页码，请先校准")
        book_start, book_end = start, end
        start, end = start + offset, end + offset
    else:
        book_start = None if offset is None else start - offset
        book_end = None if offset is None else end - offset
    library.validate_page(book_id, start)
    library.validate_page(book_id, end)
    if end < start or end - start + 1 > MAX_PAGES:
        raise ValueError("每次应选择连续1至3页")
    expected = request.get("expectedOffset")
    if expected is not None:
        if isinstance(expected, bool) or not isinstance(expected, int):
            raise ValueError("页码映射值无效")
        if offset != expected:
            raise ValueError("书内页码映射已改变，请刷新后重选")
    if not valid_book_page(book, book_start) or not valid_book_page(book, book_end):
        book_start = book_end = None
    return {"page": start, "end": end, "bookPage": book_start, "bookEnd": book_end,
            "offset": offset, "pageMode": mode}

def local_ocr(tool, library, book_id, pages):
    if not pages:
        return None
    worker = tool / "study_ocr_worker.py"
    configured = os.environ.get("SMZ_OCR_PYTHON")
    python = Path(configured) if configured else tool.parent.parent / "ocr-env" / "Scripts" / "python.exe"
    if not worker.is_file() or not python.is_file():
        return "本地OCR环境不可用；已保留原页入口，未调用模型整理。"
    # The stop file only belongs to this local worker invocation.
    with tempfile.TemporaryDirectory(prefix="teacher-study-ocr-") as temp:
        command = [str(python), "-u", "-B", str(worker), "--cache", str(library.folder(book_id)),
                   "--pages", ",".join(map(str, pages)), "--stop-file", str(Path(temp) / "stop")]
        try:
            result = subprocess.run(command, shell=False, capture_output=True, text=True, encoding="utf-8",
                                    timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.TimeoutExpired):
            return "本地OCR未完成；可由原页核对，未调用模型整理。"
        if result.returncode:
            return "本地OCR未完成；可由原页核对，未调用模型整理。"
    return None

def run(payload):
    action = payload.get("action")
    library, tool = load_library(payload["config"])
    if action == "catalog":
        books = []
        for item in library.data.get("books", []):
            try:
                book = checked_book(library, item.get("id"))
            except (ValueError, OSError):
                continue
            books.append(book_view(book))
        return {"books": books, "lastBook": library.data.get("lastBook")}
    request = payload.get("request", {})
    book_id = request.get("bookId")
    book = checked_book(library, book_id)
    if action == "calibrate":
        pdf_page = integer(request.get("pdfPage"), "PDF页码")
        printed_page = integer(request.get("bookPage"), "书内页码")
        library.validate_page(book_id, pdf_page)
        if printed_page < 1:
            raise ValueError("书内页码必须是正整数")
        library.set_offset(book_id, pdf_page, printed_page)
        return {"book": book_view(library.book(book_id))}
    resolved = resolve_range(library, book_id, request)
    start, end = resolved["page"], resolved["end"]
    pdf = library.source(book_id)
    # This is the existing library signature check plus the actual PDF header.
    with Path(pdf).open("rb") as source:
        if not source.read(1024).lstrip().startswith(b"%PDF-"):
            raise ValueError("原文件不是可识别PDF")
    if action == "validate":
        return {"bookId": book_id, "title": str(book.get("title", ""))[:400],
                **{key: resolved[key] for key in ("page", "end", "bookPage", "bookEnd", "offset", "pageMode")},
                "offsetSource": book.get("offsetSource")}
    if action != "preview":
        raise ValueError("未知教材请求")
    toc = book.get("toc", [])
    node_index = request.get("nodeIndex")
    node_label = ""
    next_nodes = []
    if node_index is not None:
        integer(node_index, "目录节点")
        if not 0 <= node_index < len(toc):
            raise ValueError("目录节点不存在")
        node_label = str(toc[node_index].get("title", ""))[:300]
        next_nodes = [{"title": str(n.get("title", ""))[:300], "page": n.get("page"),
                       "bookPage": n.get("bookPage"), "source": str(n.get("source", ""))[:100]}
                      for n in toc[node_index:node_index + 4]]
    warnings = []
    if resolved["offset"] is None:
        warnings.append("这本书还没有校准书内页码；当前按 PDF 页选择，模型看到的也是 PDF 页。校准后才能按书内页对齐。")
    elif book.get("offsetSource") == "inferred":
        warnings.append("书内页码是自动推测的，尚未人工核对；可在面板校准。")
    missing = []
    for number in range(start, end + 1):
        # render/native_text only prepare caches; neither updates reading or tutoring state.
        library.render(book_id, number)
        if not library.native_text(book_id, number):
            missing.append(number)
    warning = local_ocr(tool, library, book_id, missing)
    if warning:
        warnings.append(warning)
    pages = []
    for number in range(start, end + 1):
        data = library.page_data(book_id, number)
        prepared = data.get("preparedSections") or []
        if prepared:
            chunks = []
            for section in prepared[:20]:
                chunk = str(section.get("title", "")) + "\n" + str(section.get("text", ""))
                uncertain = section.get("uncertain") or []
                if uncertain:
                    chunk += "\n不确定项：" + "；".join(map(str, uncertain))[:800]
                chunks.append(chunk)
            text = "\n\n".join(chunks)
            origin = "AI整理候选，未核读（复用已有缓存，不调用整理模型）"
        else:
            text = "\n".join(str(block.get("text", "")) for block in data.get("blocks", []))
            origin = "PDF文字层自动提取，未逐字核读" if data.get("engine") == "PDF text layer" else "本地OCR自动文字，未核读"
        if len(text) > MAX_TEXT:
            warnings.append(f"PDF第{number}页文字仅带前{MAX_TEXT}字；不足时应核原页，未假定其余内容。")
            text = text[:MAX_TEXT]
        formulas = []
        for item in data.get("reviewedFormulas", [])[:12]:
            latex = str(item.get("latex", ""))
            if len(latex) > 1800:
                warnings.append(f"PDF第{number}页一条核读公式过长，未截断转写；请核原图。")
                continue
            formula = {key: item.get(key) for key in ["id", "title", "latex", "rect"]}
            formula["provenance"] = "已有AI核读公式（ai-reviewed），关键条件仍按原图核验"
            formulas.append(formula)
        raw_book_page = data.get("bookPage")
        pages.append({"page": number, "bookPage": raw_book_page if valid_book_page(book, raw_book_page) else None, "ready": bool(text.strip()),
                      "text": text, "textSource": origin, "imagePath": str(Path(data["imageFile"]).resolve()),
                      "formulas": formulas})
        if not text.strip():
            warnings.append(f"PDF第{number}页尚无可用文字；需先看所附原图，不能补猜原文。")
    selection = {key: resolved[key] for key in ("page", "end", "bookPage", "bookEnd", "offset", "pageMode")}
    return {"source": {"bookId": book_id, "title": str(book.get("title", ""))[:400], "pdfPath": str(pdf),
                       "pages": pages, "nodeLabel": node_label, "nextNodes": next_nodes, "selection": selection},
            "handoff": str(book.get("handoff", ""))[:2000], "warnings": warnings}

def main():
    try:
        payload = json.loads(sys.argv[1])
        # Dependency logging must not contaminate the JSON RPC result.
        with contextlib.redirect_stdout(io.StringIO()):
            value = run(payload)
        sys.stdout.write(json.dumps(value, ensure_ascii=False))
    except Exception as error:
        sys.stdout.write(json.dumps({"error": str(error)}, ensure_ascii=False))
        raise SystemExit(1)

if __name__ == "__main__":
    main()
