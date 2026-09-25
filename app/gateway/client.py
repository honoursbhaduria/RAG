import logfire
from portkey_ai import Portkey, createHeaders, PORTKEY_GATEWAY_URL
from langchain_openai import ChatOpenAI

from app.config import settings


# Production gateway config:
#   - Fallback: primary @rag/llama-3.3-70b-versatile → @brag/llama-3.1-8b-instant on failure
#   - Cache: semantic mode (requires Portkey Enterprise — silently falls back to simple on free/starter)
#   - Retry: 2 attempts on rate limit / server error before triggering the fallback target
GATEWAY_CONFIG = {
    "strategy": {"mode": "fallback"},
    "cache": {"mode": "simple"},
    "retry": {
        "attempts": 2,
        "on_status_codes": [429, 503]
    },
    "targets": [
        {"override_params": {"model": f"@{settings.GROQ_SLUG}/{settings.GROQ_MODEL}"}},
        {"override_params": {"model": f"@{settings.GROQ_SLUG_2}/{settings.GROQ_FALLBACK_MODEL}"}},
    ]
}

portkey_client = Portkey(
    api_key=settings.PORTKEY_API_KEY or "pk-dummy-key",
    config=GATEWAY_CONFIG
)


def get_langchain_llm(feature: str = "rag"):
    """
    Returns a resilient LLM with multi-tier automatic fallbacks:
      Tier 1: Portkey-backed ChatOpenAI (if PORTKEY_API_KEY is configured and valid)
      Tier 2: Direct ChatGroq using primary settings.GROQ_MODEL
      Tier 3: Direct ChatGroq using fallback settings.GROQ_FALLBACK_MODEL
    """
    from langchain_groq import ChatGroq

    # Primary Groq LLM
    primary_groq = ChatGroq(
        api_key=settings.GROQ_API_KEY,
        model=settings.GROQ_MODEL,
        temperature=0,
    )

    # Fallback Groq LLM (e.g. gpt-oss-20b or backup key)
    fallback_groq = ChatGroq(
        api_key=settings.GROQ_FALLBACK_API_KEY or settings.GROQ_API_KEY,
        model=settings.GROQ_FALLBACK_MODEL,
        temperature=0,
    )

    # Portkey LLM (if valid key provided)
    has_portkey = bool(
        settings.PORTKEY_API_KEY
        and settings.PORTKEY_API_KEY.strip()
        and not settings.PORTKEY_API_KEY.strip().startswith("pk-dummy")
    )

    if has_portkey:
        try:
            api_key = settings.PORTKEY_API_KEY.strip()
            portkey_llm = ChatOpenAI(
                api_key=api_key,
                base_url=PORTKEY_GATEWAY_URL,
                model=f"@{settings.GROQ_SLUG}/{settings.GROQ_MODEL}",
                temperature=0,
                default_headers=createHeaders(
                    api_key=api_key,
                    config=GATEWAY_CONFIG,
                    metadata={
                        "feature": feature,
                        "_user": "rag-system",
                        "environment": "production"
                    }
                )
            )
            return portkey_llm.with_fallbacks([primary_groq, fallback_groq])
        except Exception as e:
            logfire.warning(f"Failed to initialize Portkey ChatOpenAI ({e}); falling back to direct ChatGroq.")

    return primary_groq.with_fallbacks([fallback_groq])

def extract_cache_status(response) -> str:
    """
    Pull x-portkey-cache-status from the Portkey native client response headers.
    Tries multiple attribute paths defensively — returns 'MISS' if not found.
    """
    for attr in ("_raw_response", "_response", "_http_response"):
        raw = getattr(response, attr, None)
        if raw is not None:
            status = getattr(raw, "headers", {}).get("x-portkey-cache-status", "")
            if status:
                return status.upper()
    return "MISS"


def generate_completion(prompt: str, feature: str = "rag", temperature: float = 0.1):
    """
    Generates a completion using resilient multi-tier fallback:
      Tier 1: Portkey gateway (if PORTKEY_API_KEY is configured and valid)
      Tier 2: Direct Groq API with settings.GROQ_MODEL
      Tier 3: Direct Groq API with settings.GROQ_FALLBACK_MODEL
    Returns (content, cache_status).
    """
    temp = max(0.0, min(1.0, float(temperature)))
    has_portkey = bool(
        settings.PORTKEY_API_KEY
        and settings.PORTKEY_API_KEY.strip()
        and not settings.PORTKEY_API_KEY.strip().startswith("pk-dummy")
    )

    # Tier 1: Portkey gateway
    if has_portkey:
        try:
            response = portkey_client.chat.completions.create(
                messages=[{"role": "user", "content": prompt}],
                temperature=temp
            )
            content = response.choices[0].message.content
            cache_status = extract_cache_status(response)
            return content, cache_status
        except Exception as e:
            logfire.warning(f"Portkey gateway completion failed ({e}). Falling back to direct Groq.")

    # Tier 2: Direct Groq primary model
    from groq import Groq
    if settings.GROQ_API_KEY:
        try:
            groq_client = Groq(api_key=settings.GROQ_API_KEY)
            response = groq_client.chat.completions.create(
                model=settings.GROQ_MODEL,
                messages=[{"role": "user", "content": prompt}],
                temperature=temp
            )
            content = response.choices[0].message.content
            return content, "MISS"
        except Exception as e:
            logfire.warning(f"Groq primary model {settings.GROQ_MODEL} failed ({e}). Falling back to {settings.GROQ_FALLBACK_MODEL}.")

        # Tier 3: Direct Groq fallback model / key
        try:
            fallback_key = settings.GROQ_FALLBACK_API_KEY or settings.GROQ_API_KEY
            fallback_client = Groq(api_key=fallback_key)
            response = fallback_client.chat.completions.create(
                model=settings.GROQ_FALLBACK_MODEL,
                messages=[{"role": "user", "content": prompt}],
                temperature=temp
            )
            content = response.choices[0].message.content
            return content, "MISS"
        except Exception as e2:
            logfire.error(f"Groq fallback model {settings.GROQ_FALLBACK_MODEL} failed: {e2}")

    raise RuntimeError("All LLM providers (Portkey and Groq) failed to generate completion. Verify GROQ_API_KEY.")