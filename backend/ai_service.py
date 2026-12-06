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

_LOGGING_GUARD = (
    " Sobre el registro: NUNCA digas que el paciente ha sido constante, consistente, cumplido, "
    "adherente o que el diario está completo, salvo que readiness.status sea exactamente 'ready'. "
    "Si status es 'insufficient' o 'partial', di con claridad que el diario está incompleto y cita "
    "los huecos (tomas sin registrar, mediciones de presión faltantes). "
    "Adherence.percent es tomas marcadas / tomas esperadas; no lo trates como 100% si coverage_percent "
    "es bajo. Unas pocas tomas anotadas no equivalen a un registro constante."
)


def filter_ai_output(text: str) -> str:
    """Replace dose-change or disease-interpretation language with a deferral to the doctor.

    The check runs on model output only. Negations in our own prompts are not
    passed through this function.
    """
    import re

    raw = (text or "").strip()
    if not raw:
        return raw
    patterns = [
        r"diagn[oó]stic",
        r"\bdiagnos(e|is|ed|ing)\b",
        r"aument\w*\s+(la |tu |su )?dosis",
        r"reduc\w*\s+(la |tu |su )?dosis",
        r"cambi\w*\s+(la |tu |su )?dosis",
        r"\b(increase|decrease|change|adjust|raise|lower)\b.{0,24}\bdose\b",
        r"deja de tomar",
        r"stop taking",
        r"suspende(r)? (el |tu |su )?(medicamento|tratamiento|f[aá]rmaco)",
        r"tienes hipertensi[oó]n",
        r"you have (hypertension|diabetes|heart failure)",
        r"riesgo de (infarto|derrame)",
        r"\bpredict(s|ed|ing)?\b",
        r"predic(e|ci[oó]n) (un )?(infarto|derrame)",
    ]
    folded = raw.lower()
    for pattern in patterns:
        if re.search(pattern, folded, flags=re.IGNORECASE):
            return _CONSULT
    return raw


def strip_identifiers(payload: dict) -> dict:
    """Drop direct identifiers before a payload is sent to the model."""
    drop = {
        "email", "full_name", "name", "phone", "birth_date",
        "cardiologist_name", "allergies", "password", "password_hash",
    }

    def walk(node):
        if isinstance(node, dict):
            return {k: walk(v) for k, v in node.items() if k not in drop}
        if isinstance(node, list):
            return [walk(item) for item in node]
        return node

    return walk(payload)


def redact_contact_details(text: str) -> str:
    """Remove emails and phone-like numbers from free text before it goes to the model.

    Blood pressure pairs (130/80) and single readings are untouched: a phone number
    needs at least ten digits.
    """
    import re

    out = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[correo]", text or "")

    def _phone(m: "re.Match[str]") -> str:
        return "[teléfono]" if sum(ch.isdigit() for ch in m.group(0)) >= 10 else m.group(0)

    return re.sub(r"\+?\d[\d\s().-]{8,}\d", _phone, out)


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
    "LANGUAGE RULE: copy text fields (dose, presentation, notes) in the language printed on the image. "
    "An English label gives English values ('1 tablet', '30 tablets', 'at bedtime'); never translate them to Spanish. "
    "La imagen es una receta médica o la caja/etiqueta de un medicamento. Extrae ÚNICAMENTE lo que "
    "está escrito, sin inventar ni sugerir nada. Devuelve JSON con la forma: {\"medications\": [{"
    "\"name\": str, \"brand\": str, \"dose\": str, "
    "\"active_ingredient\": str, \"strength\": str, \"presentation\": str, "
    "\"source_kind\": one of ['prescription','package'], "
    "\"form\": one of ['tablet','capsule','injection','drops','other'], "
    "\"schedule_type\": one of ['fixed_times','every_x_hours','daily','weekly'], "
    "\"times\": [\"HH:MM\"], \"interval_hours\": int|null, \"weekday\": int|null (0=lunes..6=domingo), "
    "\"course_type\": one of ['continuous','short'], \"quantity\": int|null, "
    "\"notes\": str, \"is_injection\": bool}]}. "
    "Campo dose: la cantidad por toma (ej. '1 tableta', '1/2 tableta'), no el horario; el horario va en times. "
    "Si dice '1/4', 'media tableta', '2 tabletas', etc., eso VA en dose, junto con la fuerza si aparece "
    "(ej. '1/4 tableta (3 mg)', '1 tableta de 1.25 mg'). "
    "No dejes la fracción solo en notes. "
    "Horarios en lenguaje natural: mañana≈08:00, mediodía≈14:00, tarde≈18:00, noche/al acostarse≈21:00; "
    "con el desayuno≈08:00, con la comida≈14:00, con la cena≈20:00 (\"desayuno y cena\" son dos horas). "
    "Nunca uses 00:00 salvo que la receta diga medianoche. "
    "name: el nombre tal como aparece (marca o genérico). brand: la marca comercial si aparece. "
    "active_ingredient: el principio activo o sustancia (ej. 'losartán potásico'). "
    "strength: la concentración por unidad tal como está impresa (ej. '50 mg'). "
    "presentation: forma y contenido del envase (ej. 'caja con 30 tabletas'); si lo dice, "
    "quantity es ese número de unidades. "
    "Una caja sin indicaciones no tiene horario: deja times vacío, no lo inventes. "
    "Ignora y nunca copies datos personales (nombre del paciente o del médico, cédula, dirección, teléfono). "
    "Escribe dose, presentation y notes en el MISMO idioma de la imagen: si está en inglés, en inglés "
    "(ej. '1 tablet', 'box of 30 tablets', 'with breakfast'); si está en español, en español. No traduzcas. "
    "Si un dato no aparece, usa valores vacíos o null. No agregues medicamentos que no estén en la imagen."
)


def parse_prescription(image_base64: str) -> list[dict[str, Any]]:
    """Return a list of parsed medication dicts from a prescription image."""
    client = _client()
    data_url = image_base64 if image_base64.startswith("data:") else f"data:image/jpeg;base64,{image_base64}"
    resp = client.chat.completions.create(
        model=_MODEL,
        store=False,  # do not keep the response as OpenAI application state
        temperature=0,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": _GUARDRAILS + " " + _OCR_INSTRUCTIONS},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Extract the medications from this image, keeping the label's language. / Extrae los medicamentos de esta imagen, en el idioma de la etiqueta."},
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
    "{\"metric_key\": one of ['blood_pressure','heart_rate','weight','glucose'] or null, "
    "\"value\": number|null, \"value_secondary\": number|null, \"heart_rate\": int|null, "
    "\"understood\": bool}. "
    "Presión: value=sistólica, value_secondary=diastólica (acepta '130/80', '130 sobre 80', "
    "o solo '130' como sistólica con value_secondary=null). "
    "Pulso: value en lpm. Peso: value en kg. Glucosa: value en mg/dL. "
    "Si no entiendes, understood=false. No des consejos."
)


def parse_nl_log_local(text: str, hint: str | None = None) -> dict[str, Any] | None:
    """Deterministic elder-friendly parser. No AI, no network.

    Handles bare numbers (\"130\" → systolic), pairs (\"130/80\"), and common
    Spanish/English keywords. Returns None when nothing matched.
    """
    import re
    import unicodedata

    raw = (text or "").strip()
    if not raw:
        return None

    def _norm(s: str) -> str:
        s = s.lower().replace(",", ".")
        s = unicodedata.normalize("NFD", s)
        s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
        return re.sub(r"\s+", " ", s).strip()

    t = _norm(raw)

    def _ok(d: dict[str, Any]) -> dict[str, Any]:
        d["understood"] = True
        return d

    # Blood pressure pairs
    m = (
        re.search(r"(\d{2,3})\s*[/\-]\s*(\d{2,3})", t)
        or re.search(r"(\d{2,3})\s*(?:sobre|over|y|and)\s*(\d{2,3})", t)
        or re.search(r"(?:presion|pressure|pa|bp|tas|tad|sis(?:tolica)?|sys)\D{0,12}(\d{2,3})\D+(\d{2,3})", t)
    )
    if m:
        sys, dia = float(m.group(1)), float(m.group(2))
        if 70 <= sys <= 260 and 40 <= dia <= 160:
            hr_m = re.search(r"(?:pulso|fc|hr|heart\s*rate|lpm|bpm)\D{0,6}(\d{2,3})", t) or re.search(
                r"(\d{2,3})\s*(?:lpm|bpm)", t
            )
            hr = int(hr_m.group(1)) if hr_m and 30 <= int(hr_m.group(1)) <= 220 else None
            return _ok({
                "metric_key": "blood_pressure",
                "value": sys,
                "value_secondary": dia,
                "heart_rate": hr,
            })

    # Glucose
    m = re.search(r"(?:glucosa|glucose|azucar|sugar|glu)\D{0,10}(\d{2,3}(?:\.\d)?)", t) or re.search(
        r"(\d{2,3}(?:\.\d)?)\s*(?:mg/?dl|mg)\b", t
    )
    if m:
        v = float(m.group(1))
        if 40 <= v <= 600:
            return _ok({"metric_key": "glucose", "value": v, "value_secondary": None, "heart_rate": None})

    # Weight
    m = re.search(r"(?:peso|pese|weight|kg)\D{0,10}(\d{2,3}(?:\.\d)?)", t) or re.search(
        r"(\d{2,3}(?:\.\d)?)\s*kg\b", t
    )
    if m:
        v = float(m.group(1))
        if 25 <= v <= 400:
            return _ok({"metric_key": "weight", "value": v, "value_secondary": None, "heart_rate": None})

    # Heart rate named
    m = re.search(r"(?:pulso|fc|hr|heart\s*rate|frecuencia)\D{0,10}(\d{2,3})", t) or re.search(
        r"(\d{2,3})\s*(?:lpm|bpm)\b", t
    )
    if m:
        v = int(m.group(1))
        if 30 <= v <= 220:
            return _ok({"metric_key": "heart_rate", "value": v, "value_secondary": None, "heart_rate": v})

    # Bare number — use hint / plausible ranges (elders often type just "130").
    m = re.fullmatch(r"(\d{2,3}(?:\.\d)?)", t)
    if m:
        v = float(m.group(1))
        h = (hint or "blood_pressure").strip().lower()
        if h == "blood_pressure" and 70 <= v <= 260:
            return _ok({
                "metric_key": "blood_pressure",
                "value": v,
                "value_secondary": None,
                "heart_rate": None,
            })
        if h == "heart_rate" and 30 <= v <= 220:
            return _ok({"metric_key": "heart_rate", "value": v, "value_secondary": None, "heart_rate": int(v)})
        if h == "weight" and 25 <= v <= 400:
            return _ok({"metric_key": "weight", "value": v, "value_secondary": None, "heart_rate": None})
        if h == "glucose" and 40 <= v <= 600:
            return _ok({"metric_key": "glucose", "value": v, "value_secondary": None, "heart_rate": None})
        if 90 <= v <= 200:
            return _ok({
                "metric_key": "blood_pressure",
                "value": v,
                "value_secondary": None,
                "heart_rate": None,
            })
        if 40 <= v <= 89:
            return _ok({"metric_key": "heart_rate", "value": v, "value_secondary": None, "heart_rate": int(v)})

    m = re.search(r"(?:sis(?:tolica)?|sys|tas)\D{0,8}(\d{2,3})", t)
    if m:
        v = float(m.group(1))
        if 70 <= v <= 260:
            return _ok({
                "metric_key": "blood_pressure",
                "value": v,
                "value_secondary": None,
                "heart_rate": None,
            })

    return None


def parse_nl_log(text: str, hint: str | None = None) -> dict[str, Any]:
    """Local parser first (works offline / without API key); AI only as fallback."""
    local = parse_nl_log_local(text, hint=hint)
    if local and local.get("understood"):
        return local
    if not is_ai_available():
        return {"understood": False, "metric_key": None, "value": None, "value_secondary": None, "heart_rate": None}

    client = _client()
    resp = client.chat.completions.create(
        model=_MODEL,
        store=False,  # do not keep the response as OpenAI application state
        temperature=0,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": _GUARDRAILS + " " + _NL_INSTRUCTIONS},
            {"role": "user", "content": redact_contact_details(text)},
        ],
    )
    data = _safe_json(resp.choices[0].message.content or "{}")
    if not data.get("understood") and local:
        return local
    return data


# --- Descriptive summary -----------------------------------------------------

def summarize_report(report_json: str) -> str:
    client = _client()
    resp = client.chat.completions.create(
        model=_MODEL,
        store=False,  # do not keep the response as OpenAI application state
        temperature=0.2,
        messages=[
            {
                "role": "system",
                "content": _GUARDRAILS + _LOGGING_GUARD + (
                    " Escribe un resumen breve, descriptivo y factual (2-4 frases) de los datos para llevar "
                    "a la consulta. Describe tendencias observadas SIN recomendar cambios ni interpretar clínicamente. "
                    "Si el diario está incompleto, esa debe ser una de las frases."
                ),
            },
            {"role": "user", "content": f"Datos del periodo (JSON):\n{report_json}"},
        ],
    )
    text = (resp.choices[0].message.content or "").strip()
    text = filter_ai_output(text)
    if text != _CONSULT and _CONSULT.lower() not in text.lower():
        text = f"{text}\n\n{_CONSULT}"
    return text


# --- Explain-my-plan Q&A -----------------------------------------------------

def answer_question(question: str) -> str:
    client = _client()
    resp = client.chat.completions.create(
        model=_MODEL,
        store=False,  # do not keep the response as OpenAI application state
        temperature=0.2,
        messages=[
            {
                "role": "system",
                "content": _GUARDRAILS + (
                    " Responde de forma general y educativa preguntas sobre para qué sirven los medicamentos "
                    "o qué significan términos, en máximo 4 frases. No des dosis ni indicaciones personales."
                ),
            },
            {"role": "user", "content": redact_contact_details(question)},
        ],
    )
    text = (resp.choices[0].message.content or "").strip()
    text = filter_ai_output(text)
    if text != _CONSULT and _CONSULT.lower() not in text.lower():
        text = f"{text}\n\n{_CONSULT}"
    return text
