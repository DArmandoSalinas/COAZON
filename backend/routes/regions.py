"""Public region catalogue. Country is chosen by the user, not inferred."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import RegionWaitlist
from rate_limit import enforce_ip
from regions import REGIONS, normalize_country, public_profile, unavailable_message
from schemas import WaitlistIn
from fastapi import Request

router = APIRouter(prefix="/regions", tags=["regions"])


@router.get("")
def list_regions() -> dict:
    codes = sorted(code for code in REGIONS if code != "DEFAULT")
    return {"regions": [public_profile(code) for code in codes]}


@router.get("/{country}")
def get_region(country: str) -> dict:
    cc = normalize_country(country)
    if len(cc) != 2 or not cc.isalpha():
        raise HTTPException(status_code=422, detail="country must be an ISO-2 code")
    profile = public_profile(cc)
    if not profile["enabled"]:
        profile = {**profile, "message": unavailable_message("es")}
    return profile


@router.post("/waitlist", status_code=201)
def join_waitlist(body: WaitlistIn, request: Request, db: Session = Depends(get_db)) -> dict:
    """Opt-in notice for a closed region. This is not health data."""
    enforce_ip(request, "waitlist", limit=8)
    if not body.notify_opt_in:
        raise HTTPException(status_code=422, detail="Se necesita un consentimiento aparte para avisarte.")
    cc = normalize_country(body.country)
    db.add(RegionWaitlist(email=body.email.lower().strip(), country=cc, locale=body.locale))
    db.commit()
    return {"ok": True}
