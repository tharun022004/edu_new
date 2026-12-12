from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, root_validator
from services.llm import generate_chat_response
from db.student_db import save_message, get_chat_history

router = APIRouter()

class ChatRequest(BaseModel):
    student_id: str
    message: str
    mode: str = "general"

    @root_validator(pre=True)
    def normalize_student_id(cls, values):
        values = dict(values or {})
        if "student_id" not in values:
            values["student_id"] = values.get("studentId") or values.get("userId")
        return values

@router.post("/chat")
async def general_chat(request: ChatRequest):
    try:
        if not request.message.strip():
            raise HTTPException(status_code=400, detail="Message cannot be empty")
        if not request.student_id.strip():
            raise HTTPException(status_code=400, detail="Authenticated student ID is required")

        print(f"[CHAT] Student {request.student_id}: {request.message}")

        save_message(request.student_id, "user", request.message, request.mode)

        history = get_chat_history(request.student_id)

        ai_response = generate_chat_response(
            request.student_id,
            request.message,
            history
        )

        save_message(request.student_id, "assistant", ai_response, request.mode)

        return {
            "status": "success",
            "reply": ai_response
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))