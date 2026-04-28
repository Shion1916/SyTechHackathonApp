from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from database import SessionLocal
from models import Subjects, Sections, SubjectRequiredEquipment
from pydantic import BaseModel
from typing import Optional
from sqlalchemy import or_

class SubjectCreate(BaseModel):
    code:                str
    name:                str
    units:               float
    hours:               float
    year_level:          int = 1          # ← new
    type:                str
    expected_enrollment: int
    modality:            str
    course_id:           Optional[int] = None   # ← nullable
    required_equipment:  list[int] = []
    subject_group:      str | None = None


class SubjectUpdate(BaseModel):
    code:                Optional[str]   = None
    name:                Optional[str]   = None
    units:               Optional[float] = None
    hours:               Optional[float]   = None   # ← new
    year_level:          Optional[int]   = None   # ← new
    type:                Optional[str]   = None
    expected_enrollment: Optional[int]   = None
    modality:            Optional[str]   = None
    course_id:           Optional[int]   = None
    required_equipment:  Optional[list[int]] = None


router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _subject_to_dict(subject, db):
    """Serialize a Subjects ORM row including required_equipment ids."""
    eq_ids = [
        row.equipment_id
        for row in db.query(SubjectRequiredEquipment)
        .filter(SubjectRequiredEquipment.subject_id == subject.id)
        .all()
    ]
    return {
        "id": subject.id,
        "code": subject.code,
        "name": subject.name,
        "units": float(subject.units),
        "hours": float(subject.hours) if subject.hours else 1.0,  # ← add
        "year_level": subject.year_level,                         # ← add
        "type": subject.type,
        "expected_enrollment": subject.expected_enrollment,
        "modality": subject.modality,
        "course_id": subject.course_id,
        "required_equipment": eq_ids,
    }


def _sync_equipment(subject_id: int, equipment_ids: list[int], db: Session):
    """Replace all required equipment rows for a subject."""
    db.query(SubjectRequiredEquipment).filter(
        SubjectRequiredEquipment.subject_id == subject_id
    ).delete()
    for eq_id in equipment_ids:
        db.add(SubjectRequiredEquipment(subject_id=subject_id, equipment_id=eq_id))


@router.get("/subjects/", response_model=None)
def read_subjects(
    courseId:   Optional[int] = Query(None),
    year_level: Optional[int] = Query(None),   # ← new
    semester:   Optional[str] = Query(None),
    academic_year: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(Subjects)

    if courseId and year_level:
        # Return course-specific + shared subjects at this year level
        query = query.filter(
            Subjects.year_level == year_level,
            or_(
                Subjects.course_id == courseId,
                Subjects.course_id == None,
            )
        )
    elif courseId:
        query = query.filter(Subjects.course_id == courseId)
    elif year_level:
        query = query.filter(Subjects.year_level == year_level)

    return [_subject_to_dict(s, db) for s in query.all()]


@router.get("/subjects/{subject_id}", response_model=None)
def read_subject(subject_id: int, db: Session = Depends(get_db)):
    subject = db.query(Subjects).filter(Subjects.id == subject_id).first()
    if subject is None:
        raise HTTPException(status_code=404, detail="Subject not found")
    return _subject_to_dict(subject, db)


@router.post("/subjects/", response_model=None)
def create_subject(subject: SubjectCreate, db: Session = Depends(get_db)):
    db_subject = Subjects(
        code                = subject.code,
        name                = subject.name,
        units               = subject.units,
        hours               = subject.hours,        # ← new
        year_level          = subject.year_level,   # ← new
        type                = subject.type,
        expected_enrollment = subject.expected_enrollment,
        modality            = subject.modality,
        course_id           = subject.course_id,    # nullable
        subject_group = subject.subject_group,
    )
    db.add(db_subject)
    db.commit()
    db.refresh(db_subject)
    _sync_equipment(db_subject.id, subject.required_equipment, db)
    db.commit()
    return _subject_to_dict(db_subject, db)


@router.put("/subjects/{subject_id}", response_model=None)
def update_subject(subject_id: int, subject: SubjectUpdate, db: Session = Depends(get_db)):
    db_subject = db.query(Subjects).filter(Subjects.id == subject_id).first()
    if db_subject is None:
        raise HTTPException(status_code=404, detail="Subject not found")
    for key, value in subject.dict(exclude_unset=True, exclude={"required_equipment"}).items():
        setattr(db_subject, key, value)
    if subject.required_equipment is not None:
        _sync_equipment(subject_id, subject.required_equipment, db)
    db.commit()
    db.refresh(db_subject)
    return _subject_to_dict(db_subject, db)


@router.delete("/subjects/{subject_id}")
def delete_subject(subject_id: int, db: Session = Depends(get_db)):
    db_subject = db.query(Subjects).filter(Subjects.id == subject_id).first()
    if db_subject is None:
        raise HTTPException(status_code=404, detail="Subject not found")
    db.delete(db_subject)
    db.commit()
    return {"message": "Subject deleted"}