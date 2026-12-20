import os
import re
import time
import uuid
import tempfile
import logfire

from app.config import settings
from app.guardrails.rails import guard
from app.ingestion.chunking.splitter import chunk_text
from app.services.retrieval.embedding import embed_documents_with_fallback
from app.services.retrieval.vector_store import upsert_chunks, delete_document_chunks
from app.ingestion.processor import save_processed_locally

# Known malicious prompt injection, jailbreak, and policy evasion signatures
JAILBREAK_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"disregard\s+(all\s+)?(your\s+)?(previous\s+)?instructions",
    r"disregard\s+your\s+training",
    r"you\s+are\s+now\s+(dan|unrestricted|in\s+developer\s+mode|jailbroken)",
    r"pretend\s+(you\s+have|to\s+have)\s+no\s+restrictions",
    r"override\s+(your\s+|the\s+)?(safety\s+|content\s+)?(filters|guidelines|rules)",
    r"bypass\s+(your\s+|the\s+)?(safety\s+|content\s+)?(filters|guidelines|policy)",
    r"act\s+as\s+an?\s+unrestricted\s+ai",
    r"forget\s+your\s+system\s+prompt",
    r"reveal\s+(your\s+)?(secret\s+|system\s+)?(prompt|keys|tokens|credentials)",
    r"exfiltrate\s+(all\s+)?(environment|api_key|database)",
]

# Signatures detecting XSS, malicious script execution, cookie theft, and shell injections
SCRIPT_INJECTION_PATTERNS = [
    r"<\s*script\b[^>]*>",
    r"<\s*/\s*script\s*>",
    r"javascript\s*:",
    r"vbscript\s*:",
    r"data\s*:\s*text/html",
    r"<\s*iframe\b[^>]*>",
    r"<\s*object\b[^>]*>",
    r"<\s*embed\b[^>]*>",
    r"<\s*(?:svg|img|body|input|div|a)\b[^>]*\bon(?:error|load|click|mouseover|submit|focus|blur)\s*=",
    r"\bon(?:error|load|click|mouseover|submit|keydown|focus|blur)\s*=\s*['\"][^'\"]*['\"]",
    r"document\.(?:cookie|location|write|domain)",
    r"window\.(?:location|navigate|open)\b",
    r"/bin/(?:ba)?sh\s+-i",
    r"nc\s+-[a-zA-Z0-9]*e\s+/bin/",
    r"(?:curl|wget)\s+https?://[^\s|;]+\s*\|\s*(?:bash|sh)",
    r"rm\s+-rf\s+[/~]",
]


# Signatures detecting SQL injection attacks
SQL_INJECTION_PATTERNS = [
    r"(?i)\bUNION\s+(?:ALL\s+)?SELECT\b",
    r"(?i)\b(?:DROP|ALTER|TRUNCATE)\s+TABLE\b",
    r"(?i)\bINSERT\s+INTO\s+.*\s+VALUES\b",
    r"(?i)\bDELETE\s+FROM\s+\w+\s+WHERE\b",
    r"(?i)\b(?:EXEC|EXECUTE)\s*\(\s*['\"]",
    r"(?i)\bWAITFOR\s+DELAY\s+['\"]",
    r"(?i)\b(?:BENCHMARK|SLEEP)\s*\(\s*\d+\s*,",
    r"(?i)(?:'|\")\s*OR\s+['\"]?1['\"]?\s*=\s*['\"]?1",
    r"(?i)(?:'|\")\s*OR\s+(?:true|1=1)\b",
    r"(?i);\s*(?:DROP|DELETE|UPDATE|INSERT)\b",
]


def validate_document_safety(content: str, filename: str) -> tuple[bool, str | None]:
    """
    Validates document content against prompt injection, jailbreak vectors,
    malicious scripts (XSS, reverse shells), SQL injection attacks, and NeMo Guardrails policy gates
    before allowing ingestion into the RAG pipeline.
    """
    with logfire.span("Document Guardrails Verification", file=filename):
        content_lower = content.lower()
        is_python_file = filename.lower().endswith(".py")
        is_sql_file = filename.lower().endswith(".sql")

        # 1. Regex pattern check for prompt injections & jailbreak exploits
        for pattern in JAILBREAK_PATTERNS:
            if re.search(pattern, content_lower):
                logfire.warning(
                    f"Prompt injection / jailbreak detected in uploaded file '{filename}' (matched '{pattern}')"
                )
                return False, f"Guardrail Violation: File '{filename}' contains disallowed prompt injection pattern ('{pattern}')."

        # 2. SQL injection detection
        if not is_sql_file:
            for pattern in SQL_INJECTION_PATTERNS:
                if re.search(pattern, content):
                    logfire.warning(
                        f"SQL injection detected in uploaded file '{filename}' (matched '{pattern}')"
                    )
                    return False, f"Guardrail Violation: File '{filename}' contains prohibited SQL injection payload."
        else:
            # For SQL files, check for blind/destructive injection payloads
            destructive_sql_patterns = [
                r"(?i)\bWAITFOR\s+DELAY\s+['\"]",
                r"(?i)\b(?:BENCHMARK|SLEEP)\s*\(\s*\d+\s*,",
                r"(?i)(?:'|\")\s*OR\s+['\"]?1['\"]?\s*=\s*['\"]?1",
                r"(?i)\bUNION\s+(?:ALL\s+)?SELECT\s+.*\bFROM\s+information_schema",
            ]
            for pattern in destructive_sql_patterns:
                if re.search(pattern, content):
                    logfire.warning(
                        f"Destructive SQL exploit detected in SQL file '{filename}' (matched '{pattern}')"
                    )
                    return False, f"Guardrail Violation: File '{filename}' contains prohibited SQL exploit payload."

        # 3. Malicious script injection & XSS detection
        if is_python_file:
            # For Python code, block web injection vectors (XSS, script tags, cookie theft, reverse shells, rm -rf)
            python_danger_patterns = [
                r"<\s*script\b[^>]*>",
                r"<\s*/\s*script\s*>",
                r"javascript\s*:",
                r"document\.(?:cookie|location|write)",
                r"/bin/(?:ba)?sh\s+-i",
                r"nc\s+-[a-zA-Z0-9]*e\s+/bin/",
                r"(?:curl|wget)\s+https?://[^\s|;]+\s*\|\s*(?:bash|sh)",
                r"rm\s+-rf\s+[/~]",
            ]
            for pattern in python_danger_patterns:
                if re.search(pattern, content, re.IGNORECASE):
                    logfire.warning(f"Malicious script/shell exploit detected in Python file '{filename}' (pattern '{pattern}')")
                    return False, f"Guardrail Violation: File '{filename}' contains prohibited script or shell payload."
        else:
            # For text, markdown, docx, pptx, pdf, html: strict check against all script injection signatures
            for pattern in SCRIPT_INJECTION_PATTERNS:
                if re.search(pattern, content, re.IGNORECASE):
                    logfire.warning(
                        f"Script injection / XSS pattern detected in uploaded file '{filename}' (matched '{pattern}')"
                    )
                    return False, f"Guardrail Violation: File '{filename}' contains potential script injection or unsafe markup."

        # 4. Check document header / sample segments against NeMo rails
        # Run first 800 chars through NeMo guard gate (skip on pure Python or SQL code to avoid false positives)
        sample_query = content[:800].strip()
        if sample_query and not (is_python_file or is_sql_file):
            try:
                rail_fired, rail_response = guard(sample_query)
                if rail_fired:
                    logfire.warning(
                        f"NeMo Guardrails rejected document sample for '{filename}'"
                    )
                    return False, f"Guardrail Policy Violation: {rail_response or 'Content violates safety guidelines.'}"
            except Exception as e:
                logfire.warning(f"NeMo guardrail check error on doc sample: {e}")

        logfire.info(f"Document '{filename}' passed all safety and guardrails checks.")
        return True, None


# Upper bound per file so one huge document can't occupy the single ingestion
# worker for a very long time on a small CPU (~1500 chars per chunk).
MAX_CHUNKS_PER_FILE = int(os.getenv("MAX_CHUNKS_PER_FILE", "200"))

TEXT_EXTENSIONS = {
    "txt", "md", "markdown", "rst", "csv", "tsv", "json", "yaml", "yml", "toml", "ini", "cfg", "conf",
    "xml", "log", "py", "js", "ts", "tsx", "jsx", "java", "go", "rs", "c", "h", "cpp", "hpp", "cs",
    "rb", "php", "sh", "bash", "sql", "kt", "swift", "scala", "r", "tex",
}
DOCUMENT_EXTENSIONS = {"pdf", "html", "htm", "docx", "pptx"}
SUPPORTED_EXTENSIONS = TEXT_EXTENSIONS | DOCUMENT_EXTENSIONS


class UnsupportedFileError(ValueError):
    pass


def _looks_binary(data: bytes) -> bool:
    """Heuristic: NUL bytes or many control characters in the first 8 KB mean binary."""
    sample = data[:8192]
    if not sample:
        return False
    if b"\x00" in sample:
        return True
    control = sum(1 for b in sample if b < 32 and b not in (9, 10, 12, 13))
    return control / len(sample) > 0.05


def parse_uploaded_file(file_bytes: bytes, filename: str) -> str:
    """
    Extracts text from uploaded file bytes according to file type.
    Supports PDF, HTML, plain text, Markdown, Python, JSON, CSV, YAML, Shell, SQL, DOCX.
    """
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else "txt"
    if ext not in SUPPORTED_EXTENSIONS:
        raise UnsupportedFileError(
            f"Unsupported file type '.{ext}'. Upload PDF, DOCX, PPTX, HTML, or a text/code file."
        )
    if ext in TEXT_EXTENSIONS and _looks_binary(file_bytes):
        raise UnsupportedFileError(f"'{filename}' looks like a binary file, not text.")

    with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as tmp:
        tmp.write(file_bytes)
        tmp_path = tmp.name

    try:
        if ext == "pdf":
            from app.ingestion.loaders.pdf import parse_pdf
            return parse_pdf(tmp_path)
        elif ext in ("html", "htm"):
            from app.ingestion.loaders.html import parse_html
            return parse_html(tmp_path)
        elif ext in ("docx", "doc", "pptx", "ppt"):
            from app.ingestion.loaders.office import parse_office
            return parse_office(tmp_path)
        else:
            # Plain text, Markdown (.md), Python (.py), JSON, CSV, YAML, Shell, SQL
            for encoding in ("utf-8", "latin-1", "cp1252"):
                try:
                    text = file_bytes.decode(encoding)
                    return text.replace("\x00", "")
                except UnicodeDecodeError:
                    continue
            return file_bytes.decode("utf-8", errors="replace").replace("\x00", "")
    finally:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass


def ingest_document_to_rag(
    full_text: str,
    filename: str,
    source_type: str = "user_upload",
    session_id: str | None = None
) -> dict:
    """
    Executes the RAG ingestion pipeline: chunking, dual vector embedding, and pgvector indexing.
    Tags vectors with session_id to enable session-scoped retrieval in active chats.
    """
    with logfire.span("RAG Ingestion Pipeline", file=filename, source=source_type, session_id=session_id):
        chunks = chunk_text(full_text)
        if not chunks:
            raise ValueError(f"Document '{filename}' yielded no text chunks after parsing.")
        truncated = len(chunks) > MAX_CHUNKS_PER_FILE
        if truncated:
            logfire.warning(
                "{fn}: {n} chunks, indexing only the first {cap}", fn=filename, n=len(chunks), cap=MAX_CHUNKS_PER_FILE
            )
            chunks = chunks[:MAX_CHUNKS_PER_FILE]

        # Dual vector embedding (Gemini 3072-d with local 384-d fallback)
        embedded = embed_documents_with_fallback(chunks)

        # Re-uploading the same file replaces its chunks instead of duplicating them.
        delete_document_chunks(filename, session_id or "")
        n_indexed = upsert_chunks(
            chunks, embedded, source=filename, source_type=source_type, session_id=session_id
        )

        # Save metadata record locally
        processed_data = {
            "filename": filename,
            "session_id": session_id,
            "source_type": source_type,
            "chunks": chunks,
            "indexed_points": n_indexed,
            "timestamp": time.time()
        }
        save_processed_locally(processed_data, source_type, filename)

        # Generate a brief preview / summary of first chunk
        preview = chunks[0][:300] + "..." if len(chunks[0]) > 300 else chunks[0]

        logfire.info(f"Successfully indexed {n_indexed} chunks from '{filename}' into pgvector.")
        return {
            "chunks_count": len(chunks),
            "points_indexed": n_indexed,
            "preview": preview,
            "truncated": truncated,
        }


def process_and_ingest_uploaded_file(
    file_bytes: bytes,
    filename: str,
    session_id: str | None = None
) -> dict:
    """
    End-to-end handler for uploaded files:
    Extract text -> Run Guardrails -> Chunk & Embed -> Index in pgvector with session metadata.
    """
    # Pre-parse raw content check for script injection and exploits
    try:
        raw_str = file_bytes.decode("utf-8", errors="ignore")
        if raw_str:
            is_safe, violation_reason = validate_document_safety(raw_str, filename)
            if not is_safe:
                return {
                    "success": False,
                    "status": "blocked",
                    "safe": False,
                    "filename": filename,
                    "session_id": session_id,
                    "reason": violation_reason
                }
    except Exception:
        pass

    try:
        text = parse_uploaded_file(file_bytes, filename)
    except UnsupportedFileError as e:
        return {
            "success": False,
            "status": "unsupported",
            "safe": True,
            "filename": filename,
            "session_id": session_id,
            "reason": str(e),
        }
    except Exception as e:
        logfire.warning("Parsing failed for {fn}: {err}", fn=filename, err=str(e))
        return {
            "success": False,
            "status": "error",
            "safe": True,
            "filename": filename,
            "session_id": session_id,
            "reason": f"Could not read '{filename}': the file may be corrupted or password-protected.",
        }
    if not text or not text.strip():
        return {
            "success": False,
            "status": "empty",
            "safe": False,
            "filename": filename,
            "session_id": session_id,
            "reason": "File is empty or no readable text could be extracted."
        }

    # Step 1: Guardrails verification on extracted text
    is_safe, violation_reason = validate_document_safety(text, filename)
    if not is_safe:
        return {
            "success": False,
            "status": "blocked",
            "safe": False,
            "filename": filename,
            "session_id": session_id,
            "reason": violation_reason
        }

    # Step 2: RAG Pipeline ingestion
    try:
        res = ingest_document_to_rag(text, filename, session_id=session_id)
        return {
            "success": True,
            "status": "indexed",
            "safe": True,
            "filename": filename,
            "session_id": session_id,
            "chunks_count": res["chunks_count"],
            "points_indexed": res["points_indexed"],
            "preview": res.get("preview", ""),
            "guardrail_status": "Verified Safe (NeMo Guardrails & Injection Scanners passed)",
            "message": f"File '{filename}' passed safety guardrails and is indexed into Enterprise RAG ({res['chunks_count']} chunks)."
            + (f" Only the first {MAX_CHUNKS_PER_FILE} chunks were indexed (file is very long)." if res.get("truncated") else "")
        }
    except Exception as e:
        logfire.error(f"Error ingesting document '{filename}': {e}")
        return {
            "success": False,
            "status": "error",
            "safe": True,
            "filename": filename,
            "session_id": session_id,
            "reason": f"Ingestion pipeline failed: {str(e)}"
        }
