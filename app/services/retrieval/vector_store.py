"""
Vector store backed by Postgres + pgvector (Neon).

Replaces Qdrant Cloud. One table, `rag_chunks`, holds every chunk with two
nullable vector columns, mirroring the old named vectors:
    gemini  halfvec(3072)  — Gemini embeddings
    local   vector(384)    — bge-small ONNX fallback
Each chunk fills exactly one of them, depending on which model embedded it.

The public functions keep the names and return shapes the rest of the app
already uses (results are dicts with content / source / score / embedder).
"""
import os
import uuid
import logfire

from app.services.retrieval.embedding import (
    embed_query,
    GEMINI_VECTOR,
    LOCAL_VECTOR,
    GEMINI_DIM,
    LOCAL_DIM,
)

TABLE = "rag_chunks"

DATABASE_URL = os.getenv("NEON_DATABASE_URL") or os.getenv("DATABASE_URL", "")

# Column type per vector field. halfvec is used for Gemini because pgvector
# can index halfvec up to 4000 dims (plain vector indexes stop at 2000).
_COLUMN_CAST = {GEMINI_VECTOR: "halfvec", LOCAL_VECTOR: "vector"}


def _connect():
    if not DATABASE_URL.startswith(("postgres://", "postgresql://")):
        raise RuntimeError(
            "Vector store needs Postgres: set NEON_DATABASE_URL or DATABASE_URL."
        )
    import psycopg2
    return psycopg2.connect(DATABASE_URL, connect_timeout=15)


def _vec_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


# ── Schema ──────────────────────────────────────────────────────────────────────

_schema_ready = False


def ensure_schema():
    """Create the pgvector extension, table and indexes if missing. Idempotent."""
    global _schema_ready
    if _schema_ready:
        return
    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("CREATE EXTENSION IF NOT EXISTS vector;")
            cur.execute(f"""
                CREATE TABLE IF NOT EXISTS {TABLE} (
                    id UUID PRIMARY KEY,
                    text TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT '',
                    source_type TEXT NOT NULL DEFAULT '',
                    session_id TEXT NOT NULL DEFAULT '',
                    embedder TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    gemini halfvec({GEMINI_DIM}),
                    local vector({LOCAL_DIM})
                );
            """)
            cur.execute(f"CREATE INDEX IF NOT EXISTS {TABLE}_session_idx ON {TABLE} (session_id);")
            cur.execute(f"CREATE INDEX IF NOT EXISTS {TABLE}_source_idx ON {TABLE} (source);")
        # ANN indexes are a speed-up only; search still works (exact scan) without them.
        for col, ops in ((LOCAL_VECTOR, "vector_cosine_ops"), (GEMINI_VECTOR, "halfvec_cosine_ops")):
            try:
                with conn, conn.cursor() as cur:
                    cur.execute(
                        f"CREATE INDEX IF NOT EXISTS {TABLE}_{col}_hnsw "
                        f"ON {TABLE} USING hnsw ({col} {ops});"
                    )
            except Exception as e:
                logfire.warning("HNSW index on {col} skipped: {err}", col=col, err=str(e))
        _schema_ready = True
        logfire.info(f"pgvector table '{TABLE}' ready.")
    finally:
        conn.close()


def recreate_schema():
    """Drop and recreate the chunks table (deletes every stored vector)."""
    global _schema_ready
    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(f"DROP TABLE IF EXISTS {TABLE};")
    finally:
        conn.close()
    _schema_ready = False
    ensure_schema()


def health() -> str:
    conn = _connect()
    try:
        with conn.cursor() as cur:
            cur.execute(f"SELECT count(*) FROM {TABLE};")
            return f"ok (pgvector, {cur.fetchone()[0]} chunks)"
    finally:
        conn.close()


# ── Writes ──────────────────────────────────────────────────────────────────────

_has_local_points: bool | None = None


def upsert_chunks(
    chunks: list[str],
    embedded: list[tuple[str, list[float]]],
    source: str,
    source_type: str,
    session_id: str | None = None,
) -> int:
    """Insert chunks with their (vector_name, vector) embeddings. Returns rows written."""
    global _has_local_points
    ensure_schema()
    rows = []
    for chunk, (vector_name, vector) in zip(chunks, embedded):
        rows.append((
            str(uuid.uuid4()), chunk, source, source_type, session_id or "", vector_name,
            _vec_literal(vector) if vector_name == GEMINI_VECTOR else None,
            _vec_literal(vector) if vector_name == LOCAL_VECTOR else None,
        ))
    if not rows:
        return 0
    from psycopg2.extras import execute_values
    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            execute_values(
                cur,
                f"INSERT INTO {TABLE} (id, text, source, source_type, session_id, embedder, gemini, local) "
                f"VALUES %s",
                rows,
                template=f"(%s, %s, %s, %s, %s, %s, %s::halfvec({GEMINI_DIM}), %s::vector({LOCAL_DIM}))",
                page_size=100,
            )
    finally:
        conn.close()
    if any(r[7] is not None for r in rows):
        _has_local_points = True
    return len(rows)


def delete_document_chunks(filename: str, session_id: str | None = None) -> bool:
    if not filename:
        return False
    try:
        ensure_schema()
        conn = _connect()
        try:
            with conn, conn.cursor() as cur:
                # Always scoped to one session ('' = shared knowledge base), never global.
                cur.execute(
                    f"DELETE FROM {TABLE} WHERE source = %s AND session_id = %s",
                    (filename, session_id or ""),
                )
        finally:
            conn.close()
        logfire.info(f"Deleted vector chunks for document '{filename}' (session='{session_id}')")
        return True
    except Exception as e:
        logfire.warning("Failed to delete vector chunks for {fn}: {err}", fn=filename, err=str(e))
        return False


def delete_session_chunks(session_id: str) -> bool:
    if not session_id:
        return False
    try:
        ensure_schema()
        conn = _connect()
        try:
            with conn, conn.cursor() as cur:
                cur.execute(f"DELETE FROM {TABLE} WHERE session_id = %s", (session_id,))
        finally:
            conn.close()
        logfire.info(f"Deleted all vector chunks for session '{session_id}'")
        return True
    except Exception as e:
        logfire.warning("Failed to delete session chunks for {sid}: {err}", sid=session_id, err=str(e))
        return False


# ── Reads ───────────────────────────────────────────────────────────────────────

def _fetch(sql: str, params: tuple) -> list[tuple]:
    ensure_schema()
    conn = _connect()
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()
    finally:
        conn.close()


def collection_has_local_points() -> bool:
    """Cached: do any chunks use the local vector? Decides whether queries need the local model."""
    global _has_local_points
    if _has_local_points is None:
        try:
            rows = _fetch(f"SELECT EXISTS (SELECT 1 FROM {TABLE} WHERE local IS NOT NULL)", ())
            _has_local_points = bool(rows[0][0])
        except Exception as e:
            logfire.warning("Could not check for local-vector chunks: {err}", err=str(e))
            return True
    return _has_local_points


def _direct_rows(rows, default_source: str, embedder: str) -> list[dict]:
    return [
        {"content": text, "source": source or default_source, "score": 1.0, "embedder": emb or embedder}
        for text, source, emb in rows if text
    ]


def get_document_chunks(filename: str, session_id: str | None = None, limit: int = 15) -> list[dict]:
    """Chunks of one document in upload order (for 'summarize this document' requests)."""
    if not filename:
        return []
    try:
        where, params = "source = %s", [filename]
        where += " AND session_id = %s"
        params.append(session_id or "")  # no session → shared knowledge base only
        rows = _fetch(
            f"SELECT text, source, embedder FROM {TABLE} WHERE {where} ORDER BY created_at LIMIT %s",
            (*params, limit),
        )
        if not rows:
            # Loose filename match, still scoped to the session when one is given.
            pattern = f"%{filename.lower().strip()}%"
            where, params = "(lower(source) LIKE %s OR %s LIKE '%%' || lower(source) || '%%')", [pattern, filename.lower().strip()]
            where += " AND session_id = %s"
            params.append(session_id or "")
            rows = _fetch(
                f"SELECT text, source, embedder FROM {TABLE} WHERE {where} ORDER BY created_at LIMIT %s",
                (*params, limit),
            )
        results = _direct_rows(rows, filename, "direct_document")
        logfire.info(f"Direct lookup for '{filename}' returned {len(results)} chunks.")
        return results
    except Exception as e:
        logfire.warning("get_document_chunks failed for {fn}: {err}", fn=filename, err=str(e))
        return []


def get_session_chunks(session_id: str, limit: int = 30, filter_sources: list[str] | None = None) -> list[dict]:
    """Chunks belonging only to this session (no cross-session leakage)."""
    if not session_id:
        return []
    try:
        where, params = "session_id = %s", [session_id]
        sources = [s for s in (filter_sources or []) if s]
        if sources:
            where += " AND source = ANY(%s)"
            params.append(sources)
        rows = _fetch(
            f"SELECT text, source, embedder FROM {TABLE} WHERE {where} ORDER BY created_at LIMIT %s",
            (*params, limit),
        )
        results = _direct_rows(rows, "Uploaded Document", "direct_session")
        logfire.info(f"Fetched {len(results)} chunks for session '{session_id}'.")
        return results
    except Exception as e:
        logfire.warning("Failed to fetch session chunks for {sid}: {err}", sid=session_id, err=str(e))
        return []


def _vector_search(query_vectors: dict, where: str, params: list, limit: int) -> list[dict]:
    """Cosine search on each available vector column, merged and de-duplicated by chunk id."""
    merged: dict[str, dict] = {}
    for vector_name in (GEMINI_VECTOR, LOCAL_VECTOR):
        vector = query_vectors.get(vector_name)
        if vector is None:
            continue
        cast = f"{_COLUMN_CAST[vector_name]}({GEMINI_DIM if vector_name == GEMINI_VECTOR else LOCAL_DIM})"
        clause = f"{vector_name} IS NOT NULL" + (f" AND ({where})" if where else "")
        try:
            rows = _fetch(
                f"SELECT id, text, source, embedder, 1 - ({vector_name} <=> %s::{cast}) AS score "
                f"FROM {TABLE} WHERE {clause} ORDER BY {vector_name} <=> %s::{cast} LIMIT %s",
                (_vec_literal(vector), *params, _vec_literal(vector), limit),
            )
        except Exception as e:
            logfire.warning("Vector search on {vn} failed: {err}", vn=vector_name, err=str(e))
            continue
        for cid, text, source, emb, score in rows:
            key = str(cid)
            cand = {"content": text, "source": source or "Unknown", "score": float(score), "embedder": emb or vector_name}
            if key not in merged or cand["score"] > merged[key]["score"]:
                merged[key] = cand
    return sorted(merged.values(), key=lambda d: d["score"], reverse=True)[:limit]


def search_enterprise_knowledge(
    query: str,
    limit: int = 8,
    filter_source: str | list | None = None,
    session_id: str | None = None,
) -> list[dict]:
    """Semantic search over the shared knowledge base.

    Only bulk-ingested chunks (session_id = '') are searchable here, plus the
    caller's own session when session_id is given. User uploads from other
    sessions are never visible, so one chat can't read another user's files.
    """
    try:
        query_vectors = embed_query(query, include_local=collection_has_local_points())
    except Exception as e:
        logfire.error("Query embedding failed: {err}", err=str(e))
        return []

    if session_id:
        where, params = "(session_id = '' OR session_id = %s)", [session_id]
    else:
        where, params = "session_id = ''", []
    if filter_source:
        sources = [filter_source] if isinstance(filter_source, str) else [s for s in filter_source if s]
        if sources:
            where += " AND source = ANY(%s)"
            params.append(sources)
    results = _vector_search(query_vectors, where, params, limit)
    logfire.info(f"Knowledge-base search returned {len(results)} results (fields: {', '.join(query_vectors)}).")
    return results


def search_session_documents(
    query: str,
    session_id: str,
    limit: int = 10,
    filter_sources: list[str] | None = None,
) -> list[dict]:
    """Semantic search strictly within one session."""
    if not session_id:
        return []
    try:
        query_vectors = embed_query(query, include_local=collection_has_local_points())
    except Exception as e:
        logfire.error("Query embedding failed: {err}", err=str(e))
        return []
    where, params = "session_id = %s", [session_id]
    sources = [s for s in (filter_sources or []) if s]
    if sources:
        where += " AND source = ANY(%s)"
        params.append(sources)
    results = _vector_search(query_vectors, where, params, limit)
    logfire.info(f"Session '{session_id}' vector search returned {len(results)} chunks.")
    return results
