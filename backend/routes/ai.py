"""Bounded AI endpoints. Every route degrades gracefully without an API key."""

from __future__ import annotations

import base64
import json
import logging

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

import ai_service
from image_meta import UnsupportedImage, strip_metadata
from consent import has_current_grant, require_processing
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

def strip_image_metadata_b64(image_base64: str) -> str:
    """Drop EXIF/GPS/XMP from a base64 (or data-URL) image before it leaves for the AI provider."""
    prefix = ""
    payload = image_base64
    if payload.startswith("data:"):
        head, _, payload = payload.partition(",")
        prefix = head + ","
    raw = base64.b64decode(payload, validate=False)
    clean, kind = strip_metadata(raw)
    mime = {"jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "heif": "image/heic"}[kind]
    if not prefix:
        prefix = f"data:{mime};base64,"
    return prefix + base64.b64encode(clean).decode("ascii")


router = APIRouter(prefix="/ai", tags=["ai"], dependencies=[Depends(require_processing)])
log = logging.getLogger("coazon.ai")

_NO_AI_NOTICE = "El asistente de IA no está configurado. Puedes ingresar los datos manualmente."
_CONSENT_NOTICE = "Las funciones de IA están apagadas. Puedes activarlas en Privacidad y datos."


def _ai_allowed(db: Session, user: User) -> bool:
    return has_current_grant(db, user.id, "ai_processing")


@router.get("/status")
def ai_status(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    if not _ai_allowed(db, user):
        return {"ai_available": False, "reason": "consent_required"}
    return {"ai_available": ai_service.is_ai_available(), "reason": ""}


@router.post("/parse-prescription", response_model=ParsePrescriptionResponse)
def parse_prescription(
    body: ParsePrescriptionRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ParsePrescriptionResponse:
    # The image is sent to the model and is not written to the database.
    if not _ai_allowed(db, user):
        return ParsePrescriptionResponse(
            medications=[], ai_available=False, notice=_CONSENT_NOTICE, reason="consent_required",
        )
    if not ai_service.is_ai_available():
        return ParsePrescriptionResponse(medications=[], ai_available=False, notice=_NO_AI_NOTICE)
    enforce_ip(request, "ai-ocr", limit=30, window_seconds=3600)
    try:
        clean_image = strip_image_metadata_b64(body.image_base64)
    except (UnsupportedImage, ValueError):
        return ParsePrescriptionResponse(medications=[], ai_available=True, notice="No se pudo leer la imagen. Ingresa los datos manualmente.")
    try:
        raw = ai_service.parse_prescription(clean_image)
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
    db: Session = Depends(get_db),
) -> NlLogResponse:
    """Parse free-text measurements.

    A deterministic local parser always runs first, so a number can be logged
    even when OpenAI is unavailable. The model is only a fallback, and only
    with ai_processing consent. Nothing from the local parser leaves the server.
    """
    if not _ai_allowed(db, user):
        local = ai_service.parse_nl_log_local(body.text, hint=body.hint) or {}
        return NlLogResponse(
            metric_key=local.get("metric_key"),
            value=local.get("value"),
            value_secondary=local.get("value_secondary"),
            heart_rate=local.get("heart_rate"),
            understood=bool(local.get("understood")),
            ai_available=False,
            reason="consent_required",
            notice="" if local.get("understood") else _CONSENT_NOTICE,
        )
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
    tz: str | None = Query(default=None, max_length=64),
    tz_offset: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SummaryResponse:
    if not _ai_allowed(db, user):
        return SummaryResponse(summary="", ai_available=False, reason="consent_required")
    if not ai_service.is_ai_available():
        return SummaryResponse(summary="", ai_available=False)
    enforce_ip(request, "ai-summary", limit=30, window_seconds=3600)
    summary = report_summary(
        days=days, local_date=local_date, local_hour=local_hour, lang=None,
        tz=tz, tz_offset=tz_offset, user=user, db=db,
    )
    payload = ai_service.strip_identifiers(summary.model_dump(mode="json", exclude={"disclaimer", "dose_notes"}))
    try:
        text = ai_service.filter_ai_output(
            ai_service.summarize_report(json.dumps(payload, ensure_ascii=False))
        )
        return SummaryResponse(summary=text, ai_available=True)
    except Exception as exc:  # noqa: BLE001
        log.warning("ai_summary failed: %s", exc)
        return SummaryResponse(summary="", ai_available=True)


@router.post("/ask", response_model=AskResponse)
def ai_ask(
    body: AskRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AskResponse:
    if not _ai_allowed(db, user):
        return AskResponse(answer="Consulta a tu médico.", ai_available=False, reason="consent_required")
    if not ai_service.is_ai_available():
        return AskResponse(answer="El asistente no está disponible por ahora. Consulta a tu médico.", ai_available=False)
    enforce_ip(request, "ai-ask", limit=40, window_seconds=3600)
    try:
        answer = ai_service.filter_ai_output(ai_service.answer_question(body.question))
        return AskResponse(answer=answer, ai_available=True)
    except Exception as exc:  # noqa: BLE001
        log.warning("ai_ask failed: %s", exc)
        return AskResponse(answer="No se pudo responder ahora. Consulta a tu médico.", ai_available=True)
