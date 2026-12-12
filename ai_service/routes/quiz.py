import os
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, root_validator
from langchain_community.vectorstores import FAISS

from services.faiss_db import DB_PATH, get_embeddings, search_verified_content
from services.llm import generate_quiz

router = APIRouter()


class QuizRequest(BaseModel):
    subject: str
    chapter: Optional[str] = None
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


@router.post("/generate-quiz")
async def create_quiz(request: QuizRequest):
    try:
        if not os.path.exists(DB_PATH):
            return {
                "status": "success",
                "found": False,
                "subject": request.subject,
                "chapter": request.chapter or "all",
                "total_questions": 0,
                "quiz": [],
                "metadata": []
            }

        vector_db = FAISS.load_local(
            DB_PATH,
            get_embeddings(),
            allow_dangerous_deserialization=True
        )
        query = request.topic or request.chapter or request.subject
        matches = search_verified_content(
            vector_db,
            query,
            subject_id=(request.subject_id or request.subject).strip(),
            class_id=(request.class_id or "").strip(),
            chapter=request.chapter
        )
        if not matches:
            return {
                "status": "success",
                "found": False,
                "subject": request.subject,
                "chapter": request.chapter or "all",
                "total_questions": 0,
                "quiz": [],
                "metadata": []
            }

        context = "\n\n".join(match["document"].page_content for match in matches)
        quiz = generate_quiz(context)
        if not isinstance(quiz, list):
            raise HTTPException(status_code=500, detail="AI failed to generate a valid quiz. Try again.")

        return {
            "status": "success",
            "found": True,
            "subject": request.subject,
            "chapter": request.chapter or "all",
            "topic": request.topic or "General",
            "total_questions": len(quiz),
            "quiz": quiz,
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
