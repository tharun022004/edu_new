import os
import pickle
import hashlib
import re
from collections import Counter
from datetime import datetime, timezone
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import FAISS
from langchain_community.embeddings import HuggingFaceEmbeddings

# Ensure data folder exists
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
os.makedirs(DATA_DIR, exist_ok=True)

DB_PATH = os.path.join(DATA_DIR, "faiss_index")
embeddings = None
MIN_INDEX_TEXT_LENGTH = 1
MAX_L2_DISTANCE = 1.0

def get_embeddings():
    global embeddings
    if embeddings is None:
        try:
            embeddings = HuggingFaceEmbeddings(
                model_name="all-MiniLM-L6-v2",
                model_kwargs={"local_files_only": True}
            )
        except Exception:
            embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
    return embeddings

def _clean_value(value, fallback=""):
    if value is None:
        return fallback
    value = str(value).strip()
    return value if value else fallback

def _new_splitter():
    tokenizer = getattr(get_embeddings().client, "tokenizer", None)
    if tokenizer is None:
        raise RuntimeError("The embedding model tokenizer is unavailable for token-based chunking.")
    return RecursiveCharacterTextSplitter.from_huggingface_tokenizer(
        tokenizer,
        chunk_size=400,
        chunk_overlap=60,
        separators=["\n\n", "\n", ". ", "? ", "! ", "; ", ", ", " ", ""]
    )


def _clean_extracted_text(text):
    text = (text or "").replace("\f", "\n")
    lines = [line.strip() for line in text.splitlines()]
    line_counts = Counter(line.casefold() for line in lines if line)
    cleaned = []
    for line in lines:
        if not line:
            continue
        if re.fullmatch(r"[-–—]?\s*(?:page\s*)?\d+(?:\s*(?:of|/)\s*\d+)?\s*[-–—]?", line, re.IGNORECASE):
            continue
        if (
            len(line) <= 100
            and line_counts[line.casefold()] >= 3
            and not re.search(r"[.!?]$", line)
        ):
            continue
        cleaned.append(line)
    return "\n".join(cleaned).strip()


def _metadata_matches(metadata, subject_id, class_id, chapter=None):
    if metadata.get("verified") is not True:
        return False

    scope = _clean_value(metadata.get("scope"))
    stored_subject_id = _clean_value(metadata.get("subjectId"))
    stored_class_id = _clean_value(metadata.get("classId"))
    subject_match = bool(subject_id) and scope == "subject" and stored_subject_id == subject_id
    class_match = bool(class_id) and scope == "class" and stored_class_id == class_id
    if not (subject_match or class_match):
        return False

    requested_chapter = _clean_value(chapter)
    if requested_chapter and requested_chapter.lower() != "all":
        return _clean_value(metadata.get("chapter")) == requested_chapter
    return True


def search_verified_content(vector_db, query, subject_id=None, class_id=None, chapter=None):
    """Search the entire index, then strictly retain approved content in the requested scope."""
    total_vectors = int(getattr(vector_db.index, "ntotal", 0))
    if total_vectors <= 0:
        return []

    # Fetch every vector before metadata filtering so small classes cannot be hidden by global top-k.
    results = vector_db.similarity_search_with_score(
        query,
        k=total_vectors,
        fetch_k=total_vectors
    )
    matched = []
    for document, distance in results:
        metadata = getattr(document, "metadata", {}) or {}
        score = float(distance)
        if score > MAX_L2_DISTANCE:
            continue
        if _metadata_matches(metadata, subject_id, class_id, chapter):
            matched.append({"document": document, "score": score})
    return matched

def index_content(
    text: str,
    subject: str,
    chapter: str,
    topic: str = "",
    class_id: str = "",
    teacher_id: str = "",
    source_type: str = "manual",
    scope: str = "class",
    subject_id: str = None,
    verified: bool = False
):
    text = _clean_extracted_text(text)
    if len(text) < MIN_INDEX_TEXT_LENGTH:
        return {
            "status": "failed",
            "chunks_stored": 0,
            "text_length": len(text),
            "reason": "No text available to index."
        }

    if scope not in ("subject", "class"):
        raise ValueError("scope must be either 'subject' or 'class'")

    chunks = _new_splitter().split_text(text)
    chunks = [chunk.strip() for chunk in chunks if chunk.strip()]
    if not chunks:
        return {
            "status": "failed",
            "chunks_stored": 0,
            "text_length": len(text),
            "reason": "No valid chunks were created from the extracted text."
        }

    now = datetime.now(timezone.utc).isoformat()
    subject_value = _clean_value(subject, "General")
    class_value = _clean_value(class_id)
    teacher_value = _clean_value(teacher_id)
    base_metadata = {
        "subject": subject_value,
        "scope": scope,
        "subjectId": _clean_value(subject_id, subject_value),
        "classId": class_value,
        "teacherId": teacher_value,
        "verified": verified is True,
        "chapter": _clean_value(chapter, "General"),
        "topic": _clean_value(topic, "General"),
        "class_id": class_value,
        "teacher_id": teacher_value,
        "source_type": _clean_value(source_type, "manual"),
        "text_length": len(text),
        "source_hash": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "created_at": now
    }
    metadatas = [base_metadata.copy() for _ in chunks]

    try:
        print(f"\n📚 Indexing {len(chunks)} chunks")
        print(f"   Subject: {base_metadata['subject']}")
        print(f"   Chapter: {base_metadata['chapter']}")
        print(f"   Topic: {base_metadata['topic']}")
        print(f"   Class ID: {base_metadata['class_id']}")
        print(f"   Teacher ID: {base_metadata['teacher_id']}")
        
        if os.path.exists(DB_PATH):
            print(f"   Loading existing FAISS index...")
            vector_db = FAISS.load_local(DB_PATH, get_embeddings(), allow_dangerous_deserialization=True)
            vector_db.add_texts(texts=chunks, metadatas=metadatas)
            print(f"   ✅ Added to existing index")
        else:
            print(f"   Creating new FAISS index...")
            vector_db = FAISS.from_texts(texts=chunks, embedding=get_embeddings(), metadatas=metadatas)
            print(f"   ✅ Created new index")

        vector_db.save_local(DB_PATH)
        print(f"   💾 Index saved to {DB_PATH}")

        verification = list_knowledge()
        matching_chunks = sum(
            item.get("chunks", 0)
            for item in verification.get("items", [])
            if item.get("subject") == base_metadata["subject"]
            and item.get("chapter") == base_metadata["chapter"]
            and item.get("topic") == base_metadata["topic"]
            and item.get("classId", "") == base_metadata["classId"]
            and item.get("teacherId", "") == base_metadata["teacherId"]
            and item.get("scope") == base_metadata["scope"]
        )

        print(f"   🔍 Verification: {matching_chunks} chunks found for this exact metadata")
        print(f"   📊 Total chunks in DB: {verification.get('total_chunks', 0)}\n")

        if matching_chunks <= 0:
            print(f"   ⚠️ WARNING: Chunks were saved but verification didn't find them!")
            return {
                "status": "failed",
                "chunks_stored": 0,
                "text_length": len(text),
                "reason": "FAISS save completed but verification did not find the indexed chunks."
            }

        return {
            "status": "success",
            "chunks_stored": len(chunks),
            "text_length": len(text),
            "metadata": base_metadata
        }
    except Exception as e:
        print(f"❌ Error storing content: {e}\n")
        return {
            "status": "failed",
            "chunks_stored": 0,
            "text_length": len(text),
            "reason": str(e)
        }

def process_and_store_content(
    text: str,
    subject: str,
    chapter: str,
    topic: str = "",
    class_id: str = "",
    teacher_id: str = "",
    source_type: str = "manual",
    scope: str = "class",
    subject_id: str = None,
    verified: bool = False
):
    return index_content(
        text, subject, chapter, topic, class_id, teacher_id, source_type,
        scope, subject_id, verified
    ).get("chunks_stored", 0)

def list_knowledge():
    if not os.path.exists(DB_PATH):
        return {
            "status": "success",
            "total_chunks": 0,
            "items": [],
            "subjects": []
        }

    pkl_path = os.path.join(DB_PATH, "index.pkl")
    if not os.path.exists(pkl_path):
        return {
            "status": "success",
            "total_chunks": 0,
            "items": [],
            "subjects": []
        }

    try:
        with open(pkl_path, "rb") as file:
            docstore, _ = pickle.load(file)

        docs = getattr(docstore, "_dict", {}).values()
        grouped = {}

        for doc in docs:
            metadata = getattr(doc, "metadata", {}) or {}
            subject = _clean_value(metadata.get("subject"), "General")
            chapter = _clean_value(metadata.get("chapter"), "General")
            topic = _clean_value(metadata.get("topic"), "General")
            class_id = _clean_value(metadata.get("classId"), _clean_value(metadata.get("class_id")))
            teacher_id = _clean_value(metadata.get("teacherId"), _clean_value(metadata.get("teacher_id")))
            subject_id = _clean_value(metadata.get("subjectId"), subject)
            scope = _clean_value(metadata.get("scope"), "class" if class_id else "subject")
            verified = metadata.get("verified") is True
            source_type = _clean_value(metadata.get("source_type"), "unknown")
            created_at = _clean_value(metadata.get("created_at"))
            key = (subject, subject_id, scope, chapter, topic, class_id, teacher_id, verified)

            if key not in grouped:
                grouped[key] = {
                    "subject": subject,
                    "subjectId": subject_id,
                    "scope": scope,
                    "chapter": chapter,
                    "topic": topic,
                    "classId": class_id,
                    "class_id": class_id,
                    "teacherId": teacher_id,
                    "teacher_id": teacher_id,
                    "verified": verified,
                    "source_type": source_type,
                    "text_length": int(metadata.get("text_length") or 0),
                    "chunks": 0,
                    "last_added": created_at
                }

            grouped[key]["chunks"] += 1
            grouped[key]["text_length"] = max(grouped[key].get("text_length", 0), int(metadata.get("text_length") or 0))
            if created_at and created_at > (grouped[key].get("last_added") or ""):
                grouped[key]["last_added"] = created_at

        items = sorted(
            grouped.values(),
            key=lambda item: (
                item["subject"].lower(),
                item["chapter"].lower(),
                item["topic"].lower()
            )
        )
        subjects = sorted({item["subject"] for item in items})

        return {
            "status": "success",
            "total_chunks": sum(item["chunks"] for item in items),
            "items": items,
            "subjects": subjects
        }
    except Exception as e:
        print(f"❌ Error in list_knowledge: {e}")
        return {
            "status": "error",
            "total_chunks": 0,
            "items": [],
            "subjects": [],
            "error": str(e)
        }


def remove_content(subject: str, chapter: str, topic: str = None, class_id: str = None, teacher_id: str = None):
    """
    Remove all documents matching the provided metadata by rebuilding the FAISS index without them.
    Returns number of chunks removed.
    """
    if not os.path.exists(DB_PATH):
        return 0

    pkl_path = os.path.join(DB_PATH, "index.pkl")
    if not os.path.exists(pkl_path):
        return 0

    with open(pkl_path, "rb") as file:
        docstore, _ = pickle.load(file)

    docs = list(getattr(docstore, "_dict", {}).values())

    keep_texts = []
    keep_metas = []
    removed = 0

    for doc in docs:
        metadata = getattr(doc, "metadata", {}) or {}
        s = _clean_value(metadata.get("subject"), "General")
        ch = _clean_value(metadata.get("chapter"), "General")
        tp = _clean_value(metadata.get("topic"), "General")
        cid = _clean_value(metadata.get("classId"), _clean_value(metadata.get("class_id")))
        tid = _clean_value(metadata.get("teacherId"), _clean_value(metadata.get("teacher_id")))

        match = True
        if _clean_value(subject) and s != _clean_value(subject):
            match = False
        if _clean_value(chapter) and ch != _clean_value(chapter):
            match = False
        if topic is not None and _clean_value(topic) and tp != _clean_value(topic):
            match = False
        if class_id is not None and _clean_value(class_id) and cid != _clean_value(class_id):
            match = False
        if teacher_id is not None and _clean_value(teacher_id) and tid != _clean_value(teacher_id):
            match = False

        if match:
            removed += 1
            continue

        content = getattr(doc, "page_content", None)
        if content is None:
            content = getattr(doc, "text", "")
        keep_texts.append(content)
        keep_metas.append(metadata)

    if keep_texts:
        vector_db = FAISS.from_texts(texts=keep_texts, embedding=get_embeddings(), metadatas=keep_metas)
        vector_db.save_local(DB_PATH)
    else:
        for filename in os.listdir(DB_PATH):
            file_path = os.path.join(DB_PATH, filename)
            if os.path.isfile(file_path):
                os.remove(file_path)
        os.rmdir(DB_PATH)

    return removed


def verify_content(scope, chapter, verified, subject_id=None, class_id=None):
    if not os.path.exists(DB_PATH):
        return 0

    vector_db = FAISS.load_local(DB_PATH, get_embeddings(), allow_dangerous_deserialization=True)
    updated = 0
    docs = getattr(vector_db.docstore, "_dict", {}).values()
    for doc in docs:
        metadata = getattr(doc, "metadata", {}) or {}
        stored_class_id = _clean_value(metadata.get("classId"), _clean_value(metadata.get("class_id")))
        stored_subject_id = _clean_value(metadata.get("subjectId"), _clean_value(metadata.get("subject_id"), metadata.get("subject")))
        stored_scope = _clean_value(metadata.get("scope"), "class" if stored_class_id else "subject")
        if stored_scope != scope or _clean_value(metadata.get("chapter")) != chapter:
            continue
        if class_id and stored_class_id != class_id:
            continue
        if subject_id and stored_subject_id != subject_id:
            continue
        metadata["scope"] = scope
        metadata["subjectId"] = stored_subject_id
        metadata["classId"] = stored_class_id
        metadata["teacherId"] = _clean_value(metadata.get("teacherId"), _clean_value(metadata.get("teacher_id")))
        metadata["verified"] = verified is True
        updated += 1

    if updated:
        vector_db.save_local(DB_PATH)
    return updated
