"""Requested clinical studies (echocardiogram, labs, imaging, ...)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from database import get_db
from models import Study, User
from schemas import StudyIn, StudyOut
from consent import require_processing
from security import get_current_user

router = APIRouter(prefix="/studies", tags=["studies"], dependencies=[Depends(require_processing)])


@router.get("", response_model=list[StudyOut])
def list_studies(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[Study]:
    return db.query(Study).filter(Study.user_id == user.id).order_by(Study.id.desc()).all()


@router.post("", response_model=StudyOut, status_code=status.HTTP_201_CREATED)
def create_study(body: StudyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Study:
    study = Study(
        user_id=user.id,
        name=body.name,
        status=body.status,
        requested_date=body.requested_date,
        scheduled_date=body.scheduled_date,
        result_note=body.result_note,
    )
    db.add(study)
    db.commit()
    db.refresh(study)
    return study


@router.put("/{study_id}", response_model=StudyOut)
def update_study(study_id: int, body: StudyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Study:
    study = db.get(Study, study_id)
    if not study or study.user_id != user.id:
        raise HTTPException(status_code=404, detail="Study not found.")
    study.name = body.name
    study.status = body.status
    study.requested_date = body.requested_date
    study.scheduled_date = body.scheduled_date
    study.result_note = body.result_note
    db.commit()
    db.refresh(study)
    return study


@router.delete("/{study_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_study(study_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    study = db.get(Study, study_id)
    if not study or study.user_id != user.id:
        raise HTTPException(status_code=404, detail="Study not found.")
    db.delete(study)
    db.commit()
