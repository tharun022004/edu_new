import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from pymongo import ASCENDING, DESCENDING, MongoClient

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

MONGODB_URI = os.getenv("MONGODB_URI", "mongodb://localhost:27017/education_portal")
_client = MongoClient(MONGODB_URI)
_database = _client["education_portal"]
_chat_history = _database["ai_chat_history"]
_index_initialized = False


def _ensure_index():
    global _index_initialized
    if not _index_initialized:
        _chat_history.create_index([("studentId", ASCENDING), ("timestamp", ASCENDING)])
        _index_initialized = True


def save_message(student_id: str, role: str, content: str, mode: str = "general"):
    _ensure_index()
    _chat_history.insert_one({
        "studentId": student_id,
        "role": role,
        "content": content,
        "mode": mode,
        "timestamp": datetime.now(timezone.utc)
    })


def get_chat_history(student_id: str, limit: int = 8):
    _ensure_index()
    messages = list(
        _chat_history.find(
            {"studentId": student_id},
            {"_id": 0, "role": 1, "content": 1, "timestamp": 1}
        )
        .sort([("timestamp", DESCENDING), ("_id", DESCENDING)])
        .limit(limit)
    )
    messages.reverse()
    return [
        {"role": message["role"], "content": message["content"]}
        for message in messages
    ]
