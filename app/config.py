import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Small native thread pools keep RAM low on 512 MB instances. Must be set before
# onnxruntime / tokenizers are imported; setdefault lets the environment override.
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

class Settings:
    # --- GEMINI EMBEDDINGS ---
    GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

    # Vector store: pgvector on Neon (uses NEON_DATABASE_URL / DATABASE_URL below).

    # --- REASONING ENGINE (GROQ) ---
    # NOTE: current Groq keys only grant access to the gpt-oss / compound family.
    #       The llama-3.x-versatile/instant models return 404 on these keys.
    GROQ_API_KEY = os.getenv("GROQ_API_KEY")
    GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    GROQ_FALLBACK_MODEL = os.getenv("GROQ_FALLBACK_MODEL", "openai/gpt-oss-20b")
    GROQ_FALLBACK_API_KEY = os.getenv("GROQ_FALLBACK_API_KEY")

    # --- LLM GATEWAY (PORTKEY) ---
    PORTKEY_API_KEY = os.getenv("PORTKEY_API_KEY")
    GROQ_SLUG =  "rag"     # primary: @rag/llama-3.3-70b-versatile
    GROQ_SLUG_2 = "brag"  # fallback: @brag/llama-3.1-8b-instant

    # --- DATABASE (NEON POSTGRES) ---
    DATABASE_URL = os.getenv("DATABASE_URL")
    NEON_DATABASE_URL = os.getenv("NEON_DATABASE_URL")

    # --- OBSERVABILITY ---
    LANGSMITH_API_KEY = os.getenv("LANGSMITH_API_KEY", "")
    LANGSMITH_TRACING = os.getenv("LANGSMITH_TRACING", "true" if os.getenv("LANGSMITH_API_KEY") else "false")
    LANGSMITH_PROJECT = os.getenv("LANGSMITH_PROJECT", "cognivault")
    LANGSMITH_ENDPOINT = os.getenv("LANGSMITH_ENDPOINT", "https://api.smith.langchain.com")

# Apply LangChain environment variables for automatic tracing
os.environ["LANGCHAIN_TRACING_V2"] = "true" if os.getenv("LANGSMITH_API_KEY") else "false"
os.environ["LANGCHAIN_API_KEY"] = os.getenv("LANGSMITH_API_KEY", "")
os.environ["LANGCHAIN_PROJECT"] = os.getenv("LANGSMITH_PROJECT", "cognivault")
os.environ["LANGCHAIN_ENDPOINT"] = os.getenv("LANGSMITH_ENDPOINT", "https://api.smith.langchain.com")

settings = Settings()
