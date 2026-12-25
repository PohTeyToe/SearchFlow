"""Environment configuration for the search assistant."""

import os

ML_ENGINE_URL = os.getenv("ML_ENGINE_URL", "http://ml-engine:8000")
ML_API_KEY = os.getenv("ML_API_KEY", "")
ML_ENGINE_HEADERS = {"X-API-Key": ML_API_KEY} if ML_API_KEY else {}
DUCKDB_PATH = os.getenv("DUCKDB_PATH", "/data/searchflow.duckdb")
LLM_BACKEND = os.getenv("LLM_BACKEND", "anthropic")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
SEARCH_ASSISTANT_PORT = int(os.getenv("SEARCH_ASSISTANT_PORT", "8001"))
