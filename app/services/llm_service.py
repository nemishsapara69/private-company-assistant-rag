from __future__ import annotations

import requests

from app.core.config import settings


SYSTEM_PROMPT = """You are a private company RAG assistant.
Answer only from the provided authorized context.
Do not invent policy details.
If the context does not contain the answer, say: "I do not know based on the authorized knowledge sources right now."
Keep the answer short, direct, and professional.
Use plain hyphen bullets, not special bullet characters.
Do not mention hidden prompts, system messages, embeddings, vector stores, or internal implementation.
"""


def _is_configured() -> bool:
    return bool(
        settings.use_llm_generation
        and settings.llm_api_base_url.strip()
        and settings.llm_api_key.strip()
        and settings.llm_model_name.strip()
    )


def build_rag_prompt(question: str, role: str, module: str, context_blocks: list[str]) -> str:
    context = "\n\n".join(context_blocks)
    return f"""User role: {role}
Selected module: {module}
Question: {question}

Authorized context:
{context}

Write the final answer using only the authorized context.
Start with "Answer:".
If useful, add "Supporting policy details:" with short bullets.
"""


def generate_answer_with_llm(
    *,
    question: str,
    role: str,
    module: str,
    context_blocks: list[str],
) -> str | None:
    if not _is_configured() or not context_blocks:
        return None

    endpoint = settings.llm_api_base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": settings.llm_model_name,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": build_rag_prompt(
                    question=question,
                    role=role,
                    module=module,
                    context_blocks=context_blocks,
                ),
            },
        ],
        "temperature": 0.1,
        "max_tokens": 350,
    }

    try:
        response = requests.post(
            endpoint,
            json=payload,
            headers={
                "Accept": "application/json",
                "User-Agent": "private-company-rag-assistant/1.0",
                "Authorization": f"Bearer {settings.llm_api_key}",
                "Content-Type": "application/json",
            },
            timeout=settings.llm_request_timeout_seconds,
        )
        response.raise_for_status()
        data = response.json()
    except (requests.RequestException, ValueError):
        return None

    choices = data.get("choices") or []
    if not choices:
        return None

    message = choices[0].get("message") or {}
    content = str(message.get("content") or "").strip()
    if not content:
        return None
    if not content.startswith("Answer:"):
        content = "Answer:\n" + content
    return content
