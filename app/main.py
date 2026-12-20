# ============================================================
# CRITICAL: logfire MUST be configured before ALL other imports
# so that spans from all modules are captured from the start.
# ============================================================
import logfire
import os
import time
from dotenv import load_dotenv

load_dotenv()

# Configure Logfire observability
logfire_token = os.getenv("LOGFIRE_TOKEN")
if logfire_token:
    logfire.configure(token=logfire_token, inspect_arguments=False)
else:
    logfire.configure(send_to_logfire=False, inspect_arguments=False)

# Configure LangSmith / LangChain tracing
langsmith_key = os.getenv("LANGSMITH_API_KEY") or os.getenv("LANGCHAIN_API_KEY")
if langsmith_key:
    os.environ["LANGCHAIN_TRACING_V2"] = "true"
    os.environ["LANGCHAIN_API_KEY"] = langsmith_key
    os.environ["LANGCHAIN_PROJECT"] = os.getenv("LANGSMITH_PROJECT", "cognivault")
    os.environ["LANGCHAIN_ENDPOINT"] = os.getenv("LANGSMITH_ENDPOINT", "https://api.smith.langchain.com")

# Now safe to import app modules - logfire is already active
from fastapi import FastAPI, HTTPException, Response, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from app.config import settings
from app.agents.graph import rag_agent
from app.guardrails import initialize_rails, guard
from app.services.code_service import generate_code_assistance
from app.services.document_service import process_and_ingest_uploaded_file
from app.services.retrieval.vector_store import delete_document_chunks, delete_session_chunks
from app.services.session_store import (
    save_session_document,
    get_session_documents as db_get_session_documents,
    delete_session_document as db_delete_session_document,
    clear_session_documents as db_clear_session_documents
)

from pydantic import BaseModel, Field
from typing import Optional, List


# Initialize FastAPI with /api/docs
app = FastAPI(
    title="Enterprise Agentic RAG API",
    description="""
## Enterprise Agentic RAG System API Documentation

Welcome to the interactive API documentation. You can test endpoints directly using the **Try it out** button or copy the generated **cURL** command below.

### Available Endpoints:
- **`POST /query`**: Primary endpoint for querying the knowledge base with guardrails, multi-vector search, reranking, and synthesis.
- **`GET /health`**: Health check and status endpoint.
- **`GET /graph`**: Visual workflow graph in PNG format.
- **`GET /api/docs`**: This interactive Swagger documentation.
    """,
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)

if logfire_token:
    logfire.instrument_fastapi(app)

# Flexible CORS for local dev, Vercel deployments, and custom domains
raw_origins = os.getenv("ALLOWED_ORIGINS", "")
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
if not allowed_origins:
    allowed_origins = ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=os.getenv("ALLOWED_ORIGIN_REGEX", r"^https:\/\/.*\.vercel\.app$"),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup_event():
    initialize_rails()
    try:
        from app.services.retrieval.vector_store import ensure_schema
        ensure_schema()
    except Exception as e:
        logfire.warning("Vector store schema check failed at startup: {err}", err=str(e))
    try:
        # The local embedding model is NOT warmed here: it loads lazily only when
        # Gemini is unavailable or locally-embedded points exist (saves RAM).
        from app.services.retrieval.ranking_service import rerank_documents
        rerank_documents("warmup", ["warmup query context"], top_n=1)
        logfire.info("Reranker warmed up.")
    except Exception as e:
        logfire.warning(f"Startup warmup skipped: {e}")


@app.get("/docs", include_in_schema=False)
def redirect_to_api_docs():
    """Redirects default /docs to /api/docs."""
    return RedirectResponse(url="/api/docs")


class QueryRequest(BaseModel):
    q: str = Field(
        ...,
        min_length=1,
        max_length=8000,
        description="The question or technical query for the enterprise knowledge base.",
        example="What is SRIOV and how is it used in networking?"
    )
    thread_id: Optional[str] = Field(
        default="default_user",
        description="Session or thread ID for conversational memory retention across turns.",
        example="session_user_01"
    )
    persona: Optional[str] = Field(
        default=None,
        description="Persona mode for the synthesis engine.",
        example="Enterprise Architect"
    )
    system_prompt: Optional[str] = Field(
        default=None,
        description="Custom system instruction addendum.",
        example="Focus on low-latency kernel and hardware bypass details."
    )
    temperature: Optional[float] = Field(
        default=0.1,
        description="LLM temperature (0.0 to 1.0).",
        example=0.1
    )
    top_k: Optional[int] = Field(
        default=5,
        description="Number of context chunks to rerank and keep.",
        example=5
    )
    filename: Optional[str] = Field(
        default=None,
        description="Optional filename of an uploaded document to prioritize in context.",
        example="architecture.pdf"
    )
    filenames: Optional[List[str]] = Field(
        default=None,
        description="Optional list of filenames of uploaded documents attached to this chat session.",
        example=["architecture.pdf", "benchmarks.txt"]
    )


class QueryResponse(BaseModel):
    question: str = Field(..., description="Original user question")
    answer: Optional[str] = Field(None, description="Synthesized answer from LLM or Guardrails")
    thought_process: List[str] = Field(default=[], description="Step-by-step reasoning and execution plan")
    status: Optional[str] = Field(None, description="Execution status of the pipeline")
    sources: List[str] = Field(default=[], description="Retrieved and reranked context chunks")
    active_documents: List[str] = Field(default=[], description="List of filenames currently attached to this chat session")


class CodeAssistRequest(BaseModel):
    prompt: str = Field(..., description="Coding question, debugging request, or optimization goal", example="Write a binary search algorithm")
    code: Optional[str] = Field(None, description="Optional existing code snippet to debug or refactor")
    language: Optional[str] = Field("python", description="Language: python or javascript")
    engine: Optional[str] = Field("groq", description="LLM Engine: groq or gemini")


class CodeAssistResponse(BaseModel):
    answer: str = Field(..., description="Explanation and full response")
    code: Optional[str] = Field(None, description="Extracted runnable code block")
    language: str = Field("python", description="Detected language")
    engine: str = Field("groq", description="Engine used")
    
    
@app.get("/", tags=["System"])
def home():
    """Service status and link to interactive API docs."""
    return {
        "message": "Enterprise LangGraph RAG API is live.",
        "docs": "/api/docs"
    }


@app.get("/health", tags=["System"])
def health():
    """Health check endpoint for Kubernetes, Docker, and monitoring."""
    return {
        "status": "healthy",
        "service": "Enterprise Agentic RAG API",
        "docs": "/api/docs"
    }


@app.get("/diagnostic", tags=["System"])
def diagnostic():
    """Subsystem connectivity and health diagnostic check."""
    report = {
        "groq": "unknown",
        "portkey": "unknown",
        "vector_store": "unknown",
        "database": "unknown"
    }

    # 1. Groq Test
    try:
        from groq import Groq
        if settings.GROQ_API_KEY:
            client = Groq(api_key=settings.GROQ_API_KEY)
            client.models.list()
            report["groq"] = f"ok (model: {settings.GROQ_MODEL})"
        else:
            report["groq"] = "missing GROQ_API_KEY"
    except Exception as e:
        report["groq"] = f"error: {str(e)[:100]}"

    # 2. Portkey Test
    if settings.PORTKEY_API_KEY and settings.PORTKEY_API_KEY.strip() and not settings.PORTKEY_API_KEY.strip().startswith("pk-dummy"):
        report["portkey"] = "configured"
    else:
        report["portkey"] = "disabled/dummy (using direct Groq fallback)"

    # 3. Vector store (pgvector on Neon)
    try:
        from app.services.retrieval.vector_store import health as vector_health
        report["vector_store"] = vector_health()
    except Exception as e:
        report["vector_store"] = f"error: {str(e)[:100]}"

    # 4. Database Test
    try:
        from app.services.session_store import get_db_connection
        conn, engine = get_db_connection()
        conn.close()
        report["database"] = f"ok ({engine})"
    except Exception as e:
        report["database"] = f"error: {str(e)[:100]}"

    return report


@app.get("/graph", tags=["Agent Workflow"])
def get_graph_image():
    """
    Returns the Mermaid image of the agent's workflow graph.
    """
    try:
        png_bytes = rag_agent.get_graph().draw_mermaid_png()
        return Response(content=png_bytes, media_type="image/png")
    except Exception as e:
        return {"error": f"Could not generate graph image: {e}"}
    
    
MAX_SESSION_DOCUMENTS = int(os.getenv("MAX_SESSION_DOCUMENTS", "3"))
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024
SESSION_ACTIVE_DOCS: dict[str, list[dict]] = {}


@app.post(
    "/query",
    response_model=QueryResponse,
    tags=["Agentic RAG"],
    summary="Execute Enterprise RAG Query",
    description="""
Executes the full LangGraph RAG flow with memory, NeMo Guardrails, multi-vector pgvector retrieval, and FlashRank cross-encoder reranking.

**Example cURL:**
```bash
curl -X POST "http://localhost:8000/query" \\
  -H "Content-Type: application/json" \\
  -d '{"q": "What is SRIOV and how is it used in networking?", "thread_id": "session_user_01"}'
```
"""
)
def query(request: QueryRequest):
    """
    Executes the LangGraph RAG flow with memory using a POST request.
    Retrieval is strictly isolated to the specified thread_id / session_id.
    """
    q = request.q.strip()
    if not q:
        raise HTTPException(status_code=422, detail="Query 'q' must not be empty.")
    thread_id = request.thread_id or "default_user"
    # Clamp tuning knobs: a huge top_k would pull thousands of chunks into RAM.
    request.top_k = max(1, min(int(request.top_k or 5), 20))
    request.temperature = max(0.0, min(float(request.temperature if request.temperature is not None else 0.1), 1.0))

    # Strictly resolve active uploaded documents for this session (zero cross-chat leakage)
    session_docs = SESSION_ACTIVE_DOCS.get(thread_id)
    if not session_docs:
        db_docs = db_get_session_documents(thread_id)
        if db_docs:
            SESSION_ACTIVE_DOCS[thread_id] = db_docs
            session_docs = db_docs
        else:
            session_docs = []
    session_filenames = [d["filename"] for d in session_docs if d.get("filename")]

    if request.filenames:
        effective_filenames = [f for f in request.filenames if f]
    elif request.filename:
        effective_filenames = [request.filename]
    else:
        effective_filenames = session_filenames

    initial_state = {
        "messages": [{"role": "user", "content": q}],
        "current_query": q,
        "documents": [],
        "plan": ["Start"],
        "status": "Initializing Graph...",
        "persona": request.persona,
        "system_prompt": request.system_prompt,
        "temperature": request.temperature if request.temperature is not None else 0.1,
        "top_k": request.top_k if request.top_k is not None else 5,
        "filename": effective_filenames[0] if effective_filenames else None,
        "filenames": effective_filenames,
        "session_id": thread_id,
    }

    # Configuration for Memory (Thread ID)
    config = {"configurable": {"thread_id": thread_id}}

    try:
        # Gate 1: NeMo Guardrails — blocks overt prompt injection, XSS script tags, SQL injections, and malicious jailbreaks
        rail_fired, rail_response = guard(q)
        if rail_fired:
            logfire.info(f"Request blocked by guardrails | thread={thread_id}")
            return {
                "question": q,
                "answer": rail_response,
                "thought_process": ["Intent: Security Gate Triggered", "Action: Zero-Trust Interception", "Retrieval: Skipped"],
                "status": "Blocked by guardrails.",
                "sources": [],
                "active_documents": effective_filenames
            }

        # Gate 2: LangGraph RAG pipeline
        final_output = rag_agent.invoke(initial_state, config=config)

        raw_docs = final_output.get("documents", [])
        extracted_sources = []
        for d in raw_docs:
            if isinstance(d, str) and d.startswith("SOURCE: "):
                src = d.split("\n")[0].replace("SOURCE: ", "").strip()
                if src and src not in extracted_sources:
                    extracted_sources.append(src)
            elif isinstance(d, dict) and "source" in d:
                src = d["source"]
                if src and src not in extracted_sources:
                    extracted_sources.append(src)

        # Include effective filenames in sources if retrieved docs are present
        for fn in effective_filenames:
            if fn not in extracted_sources and raw_docs:
                extracted_sources.insert(0, fn)

        if not extracted_sources and raw_docs:
            extracted_sources = [d[:80] + "..." if len(d) > 80 else d for d in raw_docs[:3]]

        return {
            "question": q,
            "answer": final_output.get("final_answer"),
            "thought_process": final_output.get("plan"),
            "status": final_output.get("status"),
            "sources": extracted_sources,
            "active_documents": effective_filenames
        }
    except Exception as e:
        import traceback
        err_msg = f"{type(e).__name__}: {str(e)}"
        logfire.error(f"Backend Execution Failed: {err_msg}\n{traceback.format_exc()}")
        return {
            "question": q,
            "answer": f"I apologize, but I encountered an internal error while processing your request: {err_msg}. Please verify API keys or retry.",
            "thought_process": [f"Error encountered during execution: {err_msg}"],
            "status": "error",
            "sources": [],
            "active_documents": effective_filenames
        }


@app.post(
    "/code/assist",
    response_model=CodeAssistResponse,
    tags=["Code Studio"],
    summary="AI Code Copilot (Groq & Gemini)",
    description="Generates, explains, and debugs code using Groq or Gemini with automatic runnable code extraction."
)
def code_assist(request: CodeAssistRequest):
    """
    Executes specialized coding copilot generation using Groq or Gemini.
    Protected by NeMo & Regex Security Gate to prevent prompt injection, script payloads, and SQL exploits.
    """
    rail_fired, rail_response = guard(request.prompt)
    if rail_fired:
        return {
            "answer": rail_response or "Security Guardrail Alert: Request blocked by safety guidelines.",
            "code": None,
            "language": request.language or "python",
            "engine": "guardrails-shield"
        }

    try:
        answer, code, lang, engine_used = generate_code_assistance(
            prompt=request.prompt,
            code_context=request.code,
            language=request.language or "python",
            engine=request.engine or "groq"
        )
        return {
            "answer": answer,
            "code": code,
            "language": lang,
            "engine": engine_used
        }
    except Exception as e:
        logfire.error(f"Code assist execution failed: {e}")
        return {
            "answer": f"Code generation encountered an error: {type(e).__name__}: {str(e)}. Please retry with another prompt or engine.",
            "code": None,
            "language": request.language or "python",
            "engine": "error"
        }


class UploadFileResponse(BaseModel):
    success: bool = Field(..., description="Whether file(s) passed guardrails and was successfully indexed")
    status: str = Field(..., description="Status: indexed, partial, blocked, empty, or error")
    safe: bool = Field(..., description="Whether document(s) passed security guardrails")
    filename: str = Field(..., description="Name of the processed file (or comma-separated list)")
    session_id: Optional[str] = Field(None, description="Session or conversation ID associated with the uploaded file")
    chunks_count: Optional[int] = Field(None, description="Number of text chunks extracted")
    points_indexed: Optional[int] = Field(None, description="Number of vector points stored in pgvector")
    preview: Optional[str] = Field(None, description="Document preview excerpt")
    guardrail_status: Optional[str] = Field(None, description="Status from NeMo Guardrails")
    message: Optional[str] = Field(None, description="Detailed status message")
    reason: Optional[str] = Field(None, description="Rejection reason if blocked")
    files: Optional[List[dict]] = Field(default=[], description="Detailed results for each file in batch")
    total_active_documents: Optional[int] = Field(None, description="Total active files currently attached to this chat session")


# ── Upload pipeline ─────────────────────────────────────────────────────────────
# All ingestion runs on ONE worker thread: files are embedded one at a time, so
# concurrent uploads can't stack model memory on a 512 MB instance, and the event
# loop stays free for queries and health checks.
import asyncio
import uuid as _uuid
from concurrent.futures import ThreadPoolExecutor

INGEST_EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ingest")
UPLOAD_JOBS: dict[str, dict] = {}
MAX_UPLOAD_JOBS = 200  # oldest finished jobs are dropped beyond this


def _ingest_one(content: bytes, filename: str, session_key: str) -> dict:
    """Parse, guard, embed and index one file, then record it on the session."""
    result = process_and_ingest_uploaded_file(content, filename, session_id=session_key)
    if result.get("success"):
        docs = SESSION_ACTIVE_DOCS.setdefault(session_key, [])
        entry = {
            "filename": filename,
            "chunks_count": result.get("chunks_count", 0),
            "points_indexed": result.get("points_indexed", 0),
            "preview": result.get("preview", ""),
        }
        idx = next((i for i, d in enumerate(docs) if d.get("filename") == filename), None)
        if idx is None:
            docs.append(entry)
        else:
            docs[idx] = entry
        save_session_document(
            session_id=session_key,
            filename=filename,
            chunks_count=entry["chunks_count"],
            points_indexed=entry["points_indexed"],
            preview=entry["preview"],
            file_type=filename.rsplit(".", 1)[-1].lower() if "." in filename else "txt",
        )
    return result


def _session_docs(session_key: str) -> list[dict]:
    docs = SESSION_ACTIVE_DOCS.get(session_key)
    if not docs:
        docs = db_get_session_documents(session_key) or []
        SESSION_ACTIVE_DOCS[session_key] = docs
    return docs


def _pending_filenames(session_key: str) -> set[str]:
    return {
        f["filename"]
        for j in UPLOAD_JOBS.values()
        if j["session_id"] == session_key and j["status"] in ("queued", "processing")
        for f in j["files"]
        if f.get("status") in ("queued", "processing")
    }


async def _read_and_check(
    files: Optional[List[UploadFile]], file: Optional[UploadFile], session_key: str
) -> tuple[list[tuple[str, bytes]], list[dict], Optional[str]]:
    """Collect files, enforce the per-chat limit and size cap.
    Returns (accepted [(name, bytes)], rejected results, limit_error)."""
    incoming: List[UploadFile] = []
    if files:
        incoming.extend(f for f in files if f and f.filename)
    if file and file.filename and file not in incoming:
        incoming.append(file)
    if not incoming:
        return [], [], "No valid files provided for upload."

    existing = {d.get("filename") for d in _session_docs(session_key)} | _pending_filenames(session_key)
    new_names = {u.filename for u in incoming} - existing  # re-uploads replace, so don't count
    if len(existing) + len(new_names) > MAX_SESSION_DOCUMENTS:
        return [], [], (
            f"Limit reached: a chat can hold at most {MAX_SESSION_DOCUMENTS} documents. "
            f"This chat has {len(existing)}; remove one before adding more."
        )

    accepted, rejected = [], []
    for u in incoming:
        content = await u.read(MAX_UPLOAD_BYTES + 1)  # never read more than the cap
        if len(content) > MAX_UPLOAD_BYTES:
            rejected.append({
                "success": False, "status": "too_large", "safe": True,
                "filename": u.filename, "session_id": session_key,
                "reason": f"'{u.filename}' is larger than the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB upload limit.",
            })
        else:
            accepted.append((u.filename, content))
    return accepted, rejected, None


def _summarize(session_key: str, results: list[dict]) -> dict:
    ok = [r for r in results if r.get("success")]
    names = ", ".join(r.get("filename", "") for r in results)
    total_chunks = sum(r.get("chunks_count") or 0 for r in ok)
    base = {
        "filename": names,
        "session_id": session_key,
        "files": results,
        "total_active_documents": len(SESSION_ACTIVE_DOCS.get(session_key, [])),
    }
    if ok and len(ok) == len(results):
        return {**base, "success": True, "status": "indexed", "safe": True,
                "chunks_count": total_chunks,
                "points_indexed": sum(r.get("points_indexed") or 0 for r in ok),
                "preview": ok[0].get("preview"),
                "guardrail_status": "Verified Safe (Guardrails, SQL & Script Scanners passed)",
                "message": f"Indexed {len(ok)} file(s) into this chat ({total_chunks} chunks)."}
    if ok:
        return {**base, "success": True, "status": "partial", "safe": True,
                "chunks_count": total_chunks,
                "points_indexed": sum(r.get("points_indexed") or 0 for r in ok),
                "preview": ok[0].get("preview"),
                "guardrail_status": "Partial (some files rejected)",
                "message": f"Indexed {len(ok)} file(s); {len(results) - len(ok)} rejected."}
    first = results[0] if results else {}
    reason = first.get("reason", "Files failed safety checks.")
    return {**base, "success": False, "status": first.get("status", "blocked"),
            "safe": first.get("safe", False), "reason": reason, "message": reason}


@app.post(
    "/upload",
    response_model=UploadFileResponse,
    tags=["Ingestion & Guardrails"],
    summary="Upload Document(s) and wait for indexing (synchronous)",
    description="Validates, chunks, embeds and indexes documents into pgvector, then returns. "
                "Large uploads can exceed proxy timeouts (~100 s); browsers should use POST /upload/async.",
)
async def upload_document(
    files: Optional[List[UploadFile]] = File(None),
    file: Optional[UploadFile] = File(None),
    session_id: Optional[str] = Form(None),
):
    session_key = session_id or "default_user"
    accepted, rejected, limit_error = await _read_and_check(files, file, session_key)
    if limit_error:
        return {"success": False, "status": "blocked", "safe": True, "filename": "",
                "session_id": session_key, "reason": limit_error, "message": limit_error,
                "files": [], "total_active_documents": len(_session_docs(session_key))}
    loop = asyncio.get_running_loop()
    results = list(rejected)
    for name, content in accepted:
        results.append(await loop.run_in_executor(INGEST_EXECUTOR, _ingest_one, content, name, session_key))
    return _summarize(session_key, results)


def _run_job(job_id: str, items: list[tuple[str, bytes]]):
    job = UPLOAD_JOBS[job_id]
    job["status"] = "processing"
    for i, (name, content) in enumerate(items):
        job["files"][i]["status"] = "processing"
        try:
            res = _ingest_one(content, name, job["session_id"])
        except Exception as e:
            logfire.error("Upload job {job} failed on {fn}: {err}", job=job_id, fn=name, err=str(e))
            res = {"success": False, "status": "error", "safe": True, "filename": name,
                   "session_id": job["session_id"], "reason": f"Ingestion failed: {e}"}
        job["files"][i] = res
    job["result"] = _summarize(job["session_id"], job["rejected"] + job["files"])
    job["status"] = "done"
    job["finished_at"] = time.time()


@app.post(
    "/upload/async",
    tags=["Ingestion & Guardrails"],
    summary="Upload Document(s) in the background",
    description="Accepts the files immediately and returns a job_id; poll GET /upload/jobs/{job_id} "
                "until status is 'done'. Avoids proxy timeouts on slow free-tier CPUs.",
    status_code=202,
)
async def upload_document_async(
    files: Optional[List[UploadFile]] = File(None),
    file: Optional[UploadFile] = File(None),
    session_id: Optional[str] = Form(None),
):
    session_key = session_id or "default_user"
    accepted, rejected, limit_error = await _read_and_check(files, file, session_key)
    if limit_error:
        raise HTTPException(status_code=409, detail=limit_error)

    # Drop the oldest finished jobs so the job table can't grow without bound.
    finished = sorted((j for j in UPLOAD_JOBS.values() if j["status"] == "done"), key=lambda j: j["finished_at"])
    for old in finished[: max(0, len(UPLOAD_JOBS) - MAX_UPLOAD_JOBS)]:
        UPLOAD_JOBS.pop(old["job_id"], None)

    job_id = _uuid.uuid4().hex
    job = {
        "job_id": job_id,
        "session_id": session_key,
        "status": "queued" if accepted else "done",
        "files": [{"filename": n, "status": "queued"} for n, _ in accepted],
        "rejected": rejected,
        "created_at": time.time(),
        "finished_at": time.time(),
        "result": None if accepted else _summarize(session_key, rejected),
    }
    UPLOAD_JOBS[job_id] = job
    if accepted:
        INGEST_EXECUTOR.submit(_run_job, job_id, accepted)
    return {k: job[k] for k in ("job_id", "session_id", "status", "files", "result")}


@app.get("/upload/jobs/{job_id}", tags=["Ingestion & Guardrails"], summary="Background upload status")
def upload_job_status(job_id: str):
    job = UPLOAD_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Unknown job_id (it may have expired after a server restart).")
    return {k: job[k] for k in ("job_id", "session_id", "status", "files", "result")}


@app.get("/session/{session_id}/documents", tags=["Ingestion & Guardrails"])
def get_session_documents(session_id: str):
    """Returns all active documents currently attached to this chat session."""
    db_docs = db_get_session_documents(session_id)
    if db_docs:
        SESSION_ACTIVE_DOCS[session_id] = db_docs
    docs = SESSION_ACTIVE_DOCS.get(session_id, [])
    return {"session_id": session_id, "documents": docs, "count": len(docs)}


@app.delete("/session/{session_id}/documents/{filename}", tags=["Ingestion & Guardrails"])
def delete_session_document(session_id: str, filename: str):
    """Deletes a specific document from a chat session and purges its vectors."""
    delete_document_chunks(filename=filename, session_id=session_id)
    db_delete_session_document(session_id, filename)
    if session_id in SESSION_ACTIVE_DOCS:
        SESSION_ACTIVE_DOCS[session_id] = [
            d for d in SESSION_ACTIVE_DOCS[session_id] if d.get("filename") != filename
        ]
    return {
        "success": True,
        "message": f"Document '{filename}' deleted from session '{session_id}'.",
        "session_id": session_id,
        "remaining_documents": SESSION_ACTIVE_DOCS.get(session_id, [])
    }


@app.delete("/session/{session_id}/documents", tags=["Ingestion & Guardrails"])
def clear_session_documents(session_id: str):
    """Clears all documents from a chat session and purges all its vectors."""
    delete_session_chunks(session_id=session_id)
    db_clear_session_documents(session_id)
    if session_id in SESSION_ACTIVE_DOCS:
        SESSION_ACTIVE_DOCS[session_id] = []
    return {
        "success": True,
        "message": f"All documents cleared for session '{session_id}'.",
        "session_id": session_id
    }
