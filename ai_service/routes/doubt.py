import os
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, root_validator
from langchain_community.vectorstores import FAISS

from services.faiss_db import DB_PATH, get_embeddings, search_verified_content
from services.llm import generate_answer

router = APIRouter()


class DoubtRequest(BaseModel):
    question: str
    subject: str
    chapter: Optional[str] = None
    student_id: str
    topic: Optional[str] = None
    subject_id: Optional[str] = None
    class_id: Optional[str] = None
    teacher_id: Optional[str] = None

    @root_validator(pre=True)
    def normalize_identifiers(cls, values):
        values = dict(values or {})
        for alias, field in (
            ("subjectId", "subject_id"),
            ("classId", "class_id"),
            ("teacherId", "teacher_id"),
        ):
            if alias in values and field not in values:
                values[field] = values.pop(alias)
        return values


@router.post("/ask-doubt")
async def ask_doubt(request: DoubtRequest):
    try:
        if not request.question.strip():
            raise HTTPException(status_code=400, detail="Question cannot be empty")

        if not os.path.exists(DB_PATH):
            return {
                "status": "success",
                "found": False,
                "answer": "I couldn't find verified content for this class or subject.",
                "metadata": []
            }

        vector_db = FAISS.load_local(
            DB_PATH,
            get_embeddings(),
            allow_dangerous_deserialization=True
        )
        matches = search_verified_content(
            vector_db,
            request.question,
            subject_id=(request.subject_id or request.subject).strip(),
            class_id=(request.class_id or "").strip(),
            chapter=request.chapter
        )
        if not matches:
            return {
                "status": "success",
                "found": False,
                "answer": "I couldn't find verified content for this class, subject, or chapter.",
                "metadata": []
            }

        context = "\n\n".join(match["document"].page_content for match in matches)
        if not context.strip():
            return {
                "status": "success",
                "found": False,
                "answer": "I couldn't find verified content for this class, subject, or chapter.",
                "metadata": []
            }

        answer = generate_answer(request.question, context)
        return {
            "status": "success",
            "found": True,
            "answer": answer,
            "metadata": [
                {
                    "subjectId": match["document"].metadata.get("subjectId"),
                    "classId": match["document"].metadata.get(
                        "classId",
                        match["document"].metadata.get("class_id")
                    ),
                    "chapter": match["document"].metadata.get("chapter"),
                    "topic": match["document"].metadata.get("topic"),
                    "scope": match["document"].metadata.get("scope"),
                    "score": match["score"]
                }
                for match in matches
            ]
        }
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))
