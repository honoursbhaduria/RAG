import os
import time
import logfire
from langchain_google_genai import GoogleGenerativeAIEmbeddings
from app.config import settings

BATCH_SIZE = 50

# ── Named vector fields in Qdrant ───────────────────────────────────────────────
# A single collection stores BOTH embedding types side by side, so documents
# embedded with Gemini and documents embedded with the local fallback can coexist.
GEMINI_VECTOR = "gemini"
LOCAL_VECTOR = "local"

GEMINI_DIM = 3072   # models/gemini-embedding-2-preview
LOCAL_DIM = 768     # BAAI/bge-base-en-v1.5 via fastembed (ONNX, no torch)

LOCAL_MODEL_NAME = "BAAI/bge-base-en-v1.5"
LOCAL_CACHE_DIR = os.getenv("FASTEMBED_CACHE_DIR", "/tmp/fastembed")

# How long to wait before re-probing Gemini after a failure. Prevents one
# transient error (or a key that gets fixed later) from disabling Gemini for
# the lifetime of the process.
GEMINI_RETRY_COOLDOWN_S = 300

VECTOR_DIMS = {
    GEMINI_VECTOR: GEMINI_DIM,
    LOCAL_VECTOR: LOCAL_DIM,
}

_gemini_model = None
_local_model = None
_gemini_probed_at: float | None = None


# ── Model initialisation ─────────────────────────────────────────────────────────

def _get_gemini():
    """Return a working Gemini embeddings model, or None if unavailable.

    A successful probe is cached for the life of the process; a failed probe is
    retried after GEMINI_RETRY_COOLDOWN_S seconds.
    """
    global _gemini_model, _gemini_probed_at
    if _gemini_model is not None:
        return _gemini_model
    if _gemini_probed_at is not None and time.time() - _gemini_probed_at < GEMINI_RETRY_COOLDOWN_S:
        return None
    _gemini_probed_at = time.time()

    if not settings.GEMINI_API_KEY:
        logfire.info("No GEMINI_API_KEY set — using local embeddings only.")
        return None

    try:
        model = GoogleGenerativeAIEmbeddings(
            model="models/gemini-embedding-2-preview",
            google_api_key=settings.GEMINI_API_KEY,
        )
        model.embed_query("probe")
        logfire.info("Gemini embeddings ready (gemini-embedding-2-preview, 3072-dim).")
        _gemini_model = model
    except Exception as e:
        logfire.warning("Gemini probe failed: {err}. Local fallback will be used.", err=str(e))
        _gemini_model = None
    return _gemini_model


def _mark_gemini_failed():
    """Drop the cached Gemini model so the next call waits out the cooldown, then re-probes."""
    global _gemini_model, _gemini_probed_at
    _gemini_model = None
    _gemini_probed_at = time.time()


_local_error: str | None = None


def _get_local():
    """Lazy-load the fastembed (ONNX) fallback, 768-dim. Loaded once.

    fastembed runs on onnxruntime, which FlashRank already pulls in, so this
    works on the slim production image without torch / sentence-transformers.
    """
    global _local_model, _local_error
    if _local_model is not None or _local_error is not None:
        return _local_model
    try:
        from fastembed import TextEmbedding
        _local_model = TextEmbedding(model_name=LOCAL_MODEL_NAME, cache_dir=LOCAL_CACHE_DIR)
        logfire.info(f"Local embedding fallback loaded ({LOCAL_MODEL_NAME}, {LOCAL_DIM}-dim).")
    except Exception as e:
        _local_error = f"{type(e).__name__}: {e}"
        logfire.error("Local embedding fallback unavailable: {err}", err=_local_error)
        _local_model = None
    return _local_model


def _local_encode(texts: list[str]) -> list[list[float]]:
    local_model = _get_local()
    if local_model is None:
        raise RuntimeError(
            "No embedding backend available: Gemini failed (check GEMINI_API_KEY) and the "
            f"local fallback could not load ({_local_error})."
        )
    return [v.tolist() for v in local_model.embed(texts, batch_size=16)]


# ── Low-level embedding calls ─────────────────────────────────────────────────────

def _is_rate_limit(err: Exception) -> bool:
    e = str(err).lower()
    return any(x in e for x in ("429", "rate", "quota", "resource_exhausted"))


GEMINI_MAX_ATTEMPTS = 4


def _gemini_embed_documents(batch: list[str]) -> list[list[float]]:
    """
    Embed a batch with Gemini, retrying rate-limits with exponential backoff
    (1s → 2s → 4s → 8s) for up to GEMINI_MAX_ATTEMPTS attempts.
    Raises after the 4th failed attempt so the caller falls back to the local model.
    """
    model = _get_gemini()
    for attempt in range(GEMINI_MAX_ATTEMPTS):
        try:
            return model.embed_documents(batch)
        except Exception as e:
            if _is_rate_limit(e) and attempt < GEMINI_MAX_ATTEMPTS - 1:
                wait = 2 ** attempt
                logfire.warning(
                    f"Gemini rate limit — retrying in {wait}s "
                    f"(attempt {attempt + 1}/{GEMINI_MAX_ATTEMPTS})."
                )
                time.sleep(wait)
            else:
                raise
    raise RuntimeError(
        f"Gemini rate limit persisted after {GEMINI_MAX_ATTEMPTS} attempts."
    )


def _local_embed_documents(batch: list[str]) -> list[list[float]]:
    return _local_encode(batch)


# ── Ingestion API ─────────────────────────────────────────────────────────────────

def embed_documents_with_fallback(chunks: list[str]) -> list[tuple[str, list[float]]]:
    """
    Embed document chunks for ingestion.

    Tries Gemini first (3072-dim). If a batch still fails after
    GEMINI_MAX_ATTEMPTS (4) rate-limited attempts, the pipeline permanently
    shifts to the local fastembed model (768-dim) for the remainder of
    the call — so ingestion always completes instead of dying on quota.

    Returns a list of (vector_name, vector) tuples aligned with `chunks`, where
    vector_name is GEMINI_VECTOR ("gemini") or LOCAL_VECTOR ("local"). Each
    point is stored under the named vector field matching its producer.
    """
    results: list[tuple[str, list[float]]] = []
    gemini_exhausted = _get_gemini() is None

    for i in range(0, len(chunks), BATCH_SIZE):
        batch = chunks[i : i + BATCH_SIZE]

        if not gemini_exhausted:
            try:
                with logfire.span("Embed batch (gemini)", start=i, size=len(batch)):
                    vecs = _gemini_embed_documents(batch)
                results.extend((GEMINI_VECTOR, v) for v in vecs)
                continue
            except Exception as e:
                gemini_exhausted = True
                _mark_gemini_failed()
                logfire.warning(
                    "Gemini failed on batch @{start} ({err}). "
                    "Shifting to the local fallback (768-dim) for the rest of this document.",
                    start=i, err=str(e),
                )

        with logfire.span("Embed batch (local)", start=i, size=len(batch)):
            vecs = _local_embed_documents(batch)
        results.extend((LOCAL_VECTOR, v) for v in vecs)

    return results


# ── Query API ───────────────────────────────────────────────────────────────────

def embed_query(query: str, include_local: bool = True) -> dict[str, list[float]]:
    """Embed a query with the available models. {vector_name: vector}.

    The local model is used when include_local is True (the collection holds
    locally-embedded points) or when Gemini is unavailable. Skipping it
    otherwise keeps the ~200 MB ONNX model out of RAM on small instances.
    """
    out: dict[str, list[float]] = {}

    gemini = _get_gemini()
    if gemini is not None:
        try:
            out[GEMINI_VECTOR] = gemini.embed_query(query)
        except Exception as e:
            _mark_gemini_failed()
            logfire.warning("Gemini query embed failed: {err}", err=str(e))

    if include_local or not out:
        try:
            out[LOCAL_VECTOR] = _local_encode([query])[0]
        except Exception as e:
            logfire.warning("Local query embed failed/unavailable: {err}", err=str(e))

    if not out:
        raise RuntimeError(
            "Query embedding failed: Gemini unavailable (check GEMINI_API_KEY) and "
            f"local fallback unavailable ({_local_error})."
        )
    return out

