import re
from typing import List
import logfire

# Sentence boundary: end punctuation followed by whitespace.
_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")


def _split_long(piece: str, chunk_size: int) -> List[str]:
    """Break a piece longer than chunk_size on lines, then sentences, then words."""
    if len(piece) <= chunk_size:
        return [piece]
    for splitter in (lambda s: s.split("\n"), _SENTENCE_RE.split, lambda s: s.split(" ")):
        parts = [p for p in splitter(piece) if p.strip()]
        if len(parts) > 1:
            break
    else:
        # A single unbreakable run (e.g. a long token): hard cut.
        return [piece[i:i + chunk_size] for i in range(0, len(piece), chunk_size)]

    out, cur = [], ""
    for part in parts:
        if len(part) > chunk_size:
            if cur:
                out.append(cur)
                cur = ""
            out.extend(_split_long(part, chunk_size))
        elif len(cur) + len(part) + 1 <= chunk_size:
            cur = f"{cur} {part}" if cur else part
        else:
            out.append(cur)
            cur = part
    if cur:
        out.append(cur)
    return out


def chunk_text(text: str, chunk_size: int = 1500, overlap: int = 150) -> List[str]:
    """
    Paragraph-aware chunker.

    Packs paragraphs into chunks of at most ~chunk_size characters. Paragraphs
    longer than that (common in PDFs, which often have no blank lines) are split
    on line breaks, then sentences, then words, so no chunk exceeds what the
    embedding models actually read (bge-small truncates at 512 tokens).
    Each chunk after the first starts with the last `overlap` characters of the
    previous one, so facts that straddle a boundary stay retrievable.
    """
    with logfire.span("✂️ Text Chunking", text_length=len(text)):
        if not text or not text.strip():
            return []

        body = chunk_size - overlap
        pieces: List[str] = []
        for para in re.split(r"\n\s*\n", text):
            para = para.strip()
            if para:
                pieces.extend(_split_long(para, body))

        chunks: List[str] = []
        current = ""
        for p in pieces:
            if current and len(current) + len(p) + 2 > body:
                chunks.append(current)
                current = p
            else:
                current = f"{current}\n\n{p}" if current else p
        if current:
            chunks.append(current)

        if overlap > 0 and len(chunks) > 1:
            with_overlap = [chunks[0]]
            for prev, cur in zip(chunks, chunks[1:]):
                tail = prev[-overlap:]
                # Start the overlap at a word boundary.
                cut = tail.find(" ")
                if 0 <= cut < len(tail) - 1:
                    tail = tail[cut + 1:]
                with_overlap.append(f"{tail} {cur}")
            chunks = with_overlap

        valid_chunks = [c for c in chunks if c.strip()]
        logfire.info(f"✅ Generated {len(valid_chunks)} chunks")
        return valid_chunks
