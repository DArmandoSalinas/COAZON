"""Bounded AI helpers for COAZON.

Hard rules enforced here and in every prompt:
  * The AI NEVER diagnoses, prescribes, recommends, or changes doses.
  * It only reads/structures/summarizes information the user already has.
  * Any health-facing answer defers to the treating physician.

Everything degrades gracefully: with no OPENAI_API_KEY configured, callers get
`ai_available=False` and a clear notice instead of an error, so the app remains
fully usable (manual entry) without AI.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any

log = logging.getLogger("coazon.ai")

_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")

_CONSULT = "Consulta a tu médico."

_GUARDRAILS = (
    "Eres un asistente informativo dentro de COAZON, una app de seguimiento de salud cardíaca. "
    "REGLAS ABSOLUTAS: nunca diagnostiques, nunca recetes, nunca recomiendes iniciar, suspender ni "
    "cambiar dosis de medicamentos, y nunca interpretes síntomas como una indicación médica. "
    "Solo brindas información general y organizas datos que el paciente ya tiene. "
    "Termina siempre cualquier contenido relacionado con salud recomendando consultar al médico. "
    "No menciones ningún médico en específico; refiérete siempre a 'tu médico'."
)


def is_ai_available() -> bool:
    key = (os.getenv("OPENAI_API_KEY") or "").strip()
    return bool(key and key not in ("your-key-here", "sk-...", "sk-…"))


def _client():
    from openai import OpenAI

    return OpenAI(api_key=os.getenv("OPENAI_API_KEY", "").strip())


def _safe_json(text: str) -> dict[str, Any]:
    try:
        return json.loads(text)
    except Exception:  # noqa: BLE001
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end != -1:
            try:
                return json.loads(text[start : end + 1])
            except Exception:  # noqa: BLE001
                return {}
        return {}


# --- Prescription OCR --------------------------------------------------------

_OCR_INSTRUCTIONS = (
    "Lee la receta médica de la imagen y extrae ÚNICAMENTE lo que está escrito, sin inventar ni "
    "sugerir nada. Devuelve JSON con la forma: {\"medications\": [{"
    "\"name\": str, \"brand\": str, \"dose\": str, "
    "\"form\": one of ['tablet','capsule','injection','drops','other'], "
    "\"schedule_type\": one of ['fixed_times','every_x_hours','daily','weekly'], "
    "\"times\": [\"HH:MM\"], \"interval_hours\": int|null, \"weekday\": int|null (0=lunes..6=domingo), "
    "\"course_type\": one of ['continuous','short'], \"quantity\": int|null, "
    "\"notes\": str, \"is_injection\": bool}]}. "
    "Campo dose: escribe CÓMO se toma, no solo la concentración. "
    "Si dice '1/4', 'media tableta', '2 tabletas', etc., eso VA en dose, junto con la fuerza si aparece "
    "(ej. '1/4 tableta (3 mg)', '1 tableta de 1.25 mg'). "
    "No dejes la fracción solo en notes. "
    "Horarios en lenguaje natural: mañana≈08:00, mediodía≈14:00, tarde≈18:00, noche/al acostarse≈21:00. "
    "Nunca uses 00:00 salvo que la receta diga medianoche. "
    "Si un dato no aparece, usa valores vacíos o null. No agregues medicamentos que no estén en la receta."
)


def parse_prescription(image_base64: str) -> list[dict[str, Any]]:
    """Return a list of parsed medication dicts from a prescription image."""
    client = _client()
    data_url = image_base64 if image_base64.startswith("data:") else f"data:image/jpeg;base64,{image_base64}"
    resp = client.chat.completions.create(
        model=_MODEL,
        temperature=0,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": _GUARDRAILS + " " + _OCR_INSTRUCTIONS},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Extrae los medicamentos de esta receta."},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            },
        ],
    )
    data = _safe_json(resp.choices[0].message.content or "{}")
    meds = data.get("medications", [])
    return meds if isinstance(meds, list) else []


# --- Natural-language logging ------------------------------------------------

_NL_INSTRUCTIONS = (
    "Convierte la frase del paciente en una medición estructurada. Devuelve JSON: "
    "{\"metric_key\": one of ['blood_pressure','heart_rate','weight'] or null, "
    "\"value\": number|null, \"value_secondary\": number|null, \"heart_rate\": int|null, "
    "\"understood\": bool}. Para presión arterial: value=sistólica, value_secondary=diastólica. "
    "Para peso: value en kg. Si no entiendes, understood=false. No des consejos."
)


def parse_nl_log(text: str) -> dict[str, Any]:
    client = _client()
    resp = client.chat.completions.create(
        model=_MODEL,
        temperature=0,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": _GUARDRAILS + " " + _NL_INSTRUCTIONS},
            {"role": "user", "content": text},
        ],
    )
    return _safe_json(resp.choices[0].message.content or "{}")


# --- Descriptive summary -----------------------------------------------------

def summarize_report(report_json: str) -> str:
    client = _client()
    resp = client.chat.completions.create(
        model=_MODEL,
        temperature=0.2,
        messages=[
            {
                "role": "system",
                "content": _GUARDRAILS + (
                    " Escribe un resumen breve, descriptivo y factual (2-4 frases) de los datos para llevar "
                    "a la consulta. Describe tendencias observadas SIN recomendar cambios ni interpretar clínicamente."
                ),
            },
            {"role": "user", "content": f"Datos del periodo (JSON):\n{report_json}"},
        ],
    )
    text = (resp.choices[0].message.content or "").strip()
    if _CONSULT.lower() not in text.lower():
        text = f"{text}\n\n{_CONSULT}"
    return text


# --- Explain-my-plan Q&A -----------------------------------------------------

def answer_question(question: str) -> str:
    client = _client()
    resp = client.chat.completions.create(
        model=_MODEL,
        temperature=0.2,
        messages=[
            {
                "role": "system",
                "content": _GUARDRAILS + (
                    " Responde de forma general y educativa preguntas sobre para qué sirven los medicamentos "
                    "o qué significan términos, en máximo 4 frases. No des dosis ni indicaciones personales."
                ),
            },
            {"role": "user", "content": question},
        ],
    )
    text = (resp.choices[0].message.content or "").strip()
    if _CONSULT.lower() not in text.lower():
        text = f"{text}\n\n{_CONSULT}"
    return text
