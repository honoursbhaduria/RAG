import os
import time
import logfire
from langchain_google_genai import GoogleGenerativeAIEmbeddings
from app.config import settings

BATCH_SIZE = 50

# ── Named vector fields (pgvector columns) ───────────────────────────────────────────────
# One table stores BOTH embedding types side by side, so documents
# embedded with Gemini and documents embedded with the local fallback can coexist.
GEMINI_VECTOR = "gemini"
LOCAL_VECTOR = "local"

GEMINI_DIM = 3072   # models/gemini-embedding-2-preview
LOCAL_DIM = 384     # BAAI/bge-small-en-v1.5 (ONNX, no torch)

LOCAL_MODEL_NAME = "BAAI/bge-small-en-v1.5"
# Quantized ONNX export of bge-small (same files fastembed uses), ~67 MB on disk.
LOCAL_MODEL_REPO = "qdrant/bge-small-en-v1.5-onnx-q"
LOCAL_MODEL_FILES = ["model_optimized.onnx", "tokenizer.json", "config.json"]
LOCAL_MAX_TOKENS = 512
LOCAL_BATCH_SIZE = 1   # attention buffers scale with batch*seq^2; 1 keeps the peak ~40 MB
# Kept inside the project dir so a model downloaded at build time survives into runtime.
LOCAL_CACHE_DIR = os.getenv(
    "LOCAL_MODEL_CACHE_DIR",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".cache", "models"),
)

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
_local_failed_at: float = 0.0
LOCAL_RETRY_COOLDOWN_S = 120


def download_local_model() -> str:
    """Fetch the local model files (idempotent). Run at build time so runtime never downloads."""
    from huggingface_hub import snapshot_download
    return snapshot_download(
        repo_id=LOCAL_MODEL_REPO,
        allow_patterns=LOCAL_MODEL_FILES,
        cache_dir=LOCAL_CACHE_DIR,
    )


class _LocalEncoder:
    """bge-small via onnxruntime + tokenizers: CLS pooling, L2-normalised.

    Runs the ONNX session directly (instead of through fastembed) so we can turn
    off the CPU memory arena and memory-pattern planning: ~100 MB resident
    instead of ~280 MB, which is what lets it fit on a 512 MB instance.
    Output matches fastembed's BAAI/bge-small-en-v1.5 embeddings exactly.
    """

    def __init__(self, model_dir: str):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        self._np = __import__("numpy")
        self.tokenizer = Tokenizer.from_file(os.path.join(model_dir, "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=LOCAL_MAX_TOKENS)
        self.tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")

        so = ort.SessionOptions()
        so.intra_op_num_threads = 1
        so.inter_op_num_threads = 1
        so.enable_cpu_mem_arena = False
        so.enable_mem_pattern = False
        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
        self.session = ort.InferenceSession(
            os.path.join(model_dir, "model_optimized.onnx"), so, providers=["CPUExecutionProvider"]
        )
        self.input_names = {i.name for i in self.session.get_inputs()}

    def embed(self, texts: list[str]) -> list[list[float]]:
        np = self._np
        out: list[list[float]] = []
        for i in range(0, len(texts), LOCAL_BATCH_SIZE):
            enc = self.tokenizer.encode_batch(texts[i : i + LOCAL_BATCH_SIZE])
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self.input_names:
                feed["token_type_ids"] = np.zeros_like(ids)
            cls = self.session.run(None, feed)[0][:, 0]
            cls = cls / np.maximum(np.linalg.norm(cls, axis=1, keepdims=True), 1e-12)
            out.extend(cls.astype(float).tolist())
        return out


def _get_local():
    """Lazy-load the local 384-dim fallback once. Returns None if it can't load."""
    global _local_model, _local_error, _local_failed_at
    if _local_model is not None:
        return _local_model
    if _local_error is not None and time.time() - _local_failed_at < LOCAL_RETRY_COOLDOWN_S:
        return None
    try:
        _local_model = _LocalEncoder(download_local_model())
        logfire.info(f"Local embedding fallback loaded ({LOCAL_MODEL_NAME}, {LOCAL_DIM}-dim).")
    except Exception as e:
        _local_error = f"{type(e).__name__}: {e}"
        _local_failed_at = time.time()
        logfire.error("Local embedding fallback unavailable: {err}", err=_local_error)
        _local_model = None
    return _local_model


def release_memory():
    """Return freed heap pages to the OS (glibc only). Keeps RSS flat on small instances."""
    try:
        import ctypes
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except Exception:
        pass


def _local_encode(texts: list[str]) -> list[list[float]]:
    local_model = _get_local()
    if local_model is None:
        raise RuntimeError(
            "No embedding backend available: Gemini failed (check GEMINI_API_KEY) and the "
            f"local fallback could not load ({_local_error})."
        )
    return local_model.embed(texts)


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
    shifts to the local bge-small model (384-dim) for the remainder of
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
                    "Shifting to the local fallback (384-dim) for the rest of this document.",
                    start=i, err=str(e),
                )

        with logfire.span("Embed batch (local)", start=i, size=len(batch)):
            vecs = _local_embed_documents(batch)
        results.extend((LOCAL_VECTOR, v) for v in vecs)

    if gemini_exhausted:
        release_memory()
    return results


# ── Query API ───────────────────────────────────────────────────────────────────

def embed_query(query: str, include_local: bool = True) -> dict[str, list[float]]:
    """Embed a query with the available models. {vector_name: vector}.

    The local model is used when include_local is True (the collection holds
    locally-embedded points) or when Gemini is unavailable. Skipping it
    otherwise keeps the ONNX model out of RAM on small instances.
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

