"""Bounded AI endpoints. Every route degrades gracefully without an API key."""

from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

import ai_service
from database import get_db
from models import User
from rate_limit import enforce_ip
from routes.report import report_summary
from schemas import (
    AskRequest,
    AskResponse,
    NlLogRequest,
    NlLogResponse,
    ParsedMedication,
    ParsePrescriptionRequest,
    ParsePrescriptionResponse,
    SummaryResponse,
)
from security import get_current_user

router = APIRouter(prefix="/ai", tags=["ai"])
log = logging.getLogger("coazon.ai")

_NO_AI_NOTICE = "El asistente de IA no está configurado. Puedes ingresar los datos manualmente."


@router.get("/status")
def ai_status() -> dict:
    return {"ai_available": ai_service.is_ai_available()}


@router.post("/parse-prescription", response_model=ParsePrescriptionResponse)
def parse_prescription(
    body: ParsePrescriptionRequest,
    request: Request,
    user: User = Depends(get_current_user),
) -> ParsePrescriptionResponse:
    if not ai_service.is_ai_available():
        return ParsePrescriptionResponse(medications=[], ai_available=False, notice=_NO_AI_NOTICE)
    enforce_ip(request, "ai-ocr", limit=30, window_seconds=3600)
    try:
        raw = ai_service.parse_prescription(body.image_base64)
        meds = [ParsedMedication(**{k: v for k, v in m.items() if k in ParsedMedication.model_fields}) for m in raw]
        notice = (
            "Revisa y confirma cada medicamento antes de guardar. La lectura automática puede tener errores."
        )
        return ParsePrescriptionResponse(medications=meds, ai_available=True, notice=notice)
    except Exception as exc:  # noqa: BLE001
        log.warning("parse_prescription failed: %s", exc)
        return ParsePrescriptionResponse(medications=[], ai_available=True, notice="No se pudo leer la receta. Ingresa los datos manualmente.")


@router.post("/nl-log", response_model=NlLogResponse)
def nl_log(
    body: NlLogRequest,
    request: Request,
    user: User = Depends(get_current_user),
) -> NlLogResponse:
    """Parse free-text measurements.

    A deterministic local parser always runs first, so elders can type \"130\"
    or \"130/80\" even when OpenAI is unavailable. AI is only a fallback.
    """
    ai_on = ai_service.is_ai_available()
    if ai_on:
        enforce_ip(request, "ai-nl", limit=60, window_seconds=3600)
    try:
        data = ai_service.parse_nl_log(body.text, hint=body.hint)
        understood = bool(data.get("understood"))
        return NlLogResponse(
            metric_key=data.get("metric_key"),
            value=data.get("value"),
            value_secondary=data.get("value_secondary"),
            heart_rate=data.get("heart_rate"),
            understood=understood,
            ai_available=ai_on,
            notice="" if understood else (
                "Prueba con ejemplos: 130/80, glucosa 110, pulso 72, 78 kg."
                if not ai_on
                else "No se pudo interpretar. Intenta de nuevo o llena los campos."
            ),
        )
    except Exception as exc:  # noqa: BLE001
        log.warning("nl_log failed: %s", exc)
        # Last resort: local-only parse so a flaky AI never blocks logging.
        local = ai_service.parse_nl_log_local(body.text, hint=body.hint) or {}
        return NlLogResponse(
            metric_key=local.get("metric_key"),
            value=local.get("value"),
            value_secondary=local.get("value_secondary"),
            heart_rate=local.get("heart_rate"),
            understood=bool(local.get("understood")),
            ai_available=ai_on,
            notice="" if local.get("understood") else "No se pudo interpretar. Intenta de nuevo.",
        )


@router.post("/summary", response_model=SummaryResponse)
def ai_summary(
    request: Request,
    days: int = 30,
    local_date: str | None = None,
    local_hour: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SummaryResponse:
    if not ai_service.is_ai_available():
        return SummaryResponse(summary="", ai_available=False)
    enforce_ip(request, "ai-summary", limit=30, window_seconds=3600)
    summary = report_summary(
        days=days, local_date=local_date, local_hour=local_hour, user=user, db=db,
    )
    payload = summary.model_dump(mode="json", exclude={"disclaimer"})
    try:
        text = ai_service.summarize_report(json.dumps(payload, ensure_ascii=False))
        return SummaryResponse(summary=text, ai_available=True)
    except Exception as exc:  # noqa: BLE001
        log.warning("ai_summary failed: %s", exc)
        return SummaryResponse(summary="", ai_available=True)


@router.post("/ask", response_model=AskResponse)
def ai_ask(
    body: AskRequest,
    request: Request,
    user: User = Depends(get_current_user),
) -> AskResponse:
    if not ai_service.is_ai_available():
        return AskResponse(answer="El asistente no está disponible por ahora. Consulta a tu médico.", ai_available=False)
    enforce_ip(request, "ai-ask", limit=40, window_seconds=3600)
    try:
        return AskResponse(answer=ai_service.answer_question(body.question), ai_available=True)
    except Exception as exc:  # noqa: BLE001
        log.warning("ai_ask failed: %s", exc)
        return AskResponse(answer="No se pudo responder ahora. Consulta a tu médico.", ai_available=True)
