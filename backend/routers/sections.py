from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from database import SessionLocal
from models import Sections, Courses
from pydantic import BaseModel
from typing import Optional

router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _to_dict(s: Sections):
    return {
        "id":            s.id,
        "courseId":      s.course_id,
        "sectionNumber": s.section_number,
        "sectionIndex":  s.section_index,
        "yearLevel":     s.year_level,
        "semester":      s.semester,
        "academicYear":  s.academic_year,
    }


class SectionCreate(BaseModel):
    course_id:      int
    section_number: str
    section_index:  int
    year_level:     int = 1
    semester:       Optional[str] = None
    academic_year:  Optional[str] = None


class SectionUpdate(BaseModel):
    section_number: Optional[str] = None
    section_index:  Optional[int] = None
    year_level:     Optional[int] = None
    semester:       Optional[str] = None
    academic_year:  Optional[str] = None


class SectionBulkCreate(BaseModel):
    course_id:     int
    count:         int
    year_level:    int = 1
    semester:      Optional[str] = None
    academic_year: Optional[str] = None


@router.get("/sections")
def read_sections(
    course_id:     Optional[int] = Query(None),
    semester:      Optional[str] = Query(None),
    academic_year: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(Sections)
    if course_id:     q = q.filter(Sections.course_id     == course_id)
    if semester:      q = q.filter(Sections.semester      == semester)
    if academic_year: q = q.filter(Sections.academic_year == academic_year)
    return [_to_dict(s) for s in q.order_by(Sections.section_index).all()]


@router.get("/sections/{section_id}")
def read_section(section_id: int, db: Session = Depends(get_db)):
    s = db.query(Sections).filter(Sections.id == section_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Section not found")
    return _to_dict(s)


@router.post("/sections", status_code=201)
def create_section(payload: SectionCreate, db: Session = Depends(get_db)):
    existing = db.query(Sections).filter(
        Sections.course_id      == payload.course_id,
        Sections.section_number == payload.section_number,
        Sections.semester       == payload.semester,
        Sections.academic_year  == payload.academic_year,
    ).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Section '{payload.section_number}' already exists for this course and semester."
        )
    s = Sections(
        course_id      = payload.course_id,
        section_number = payload.section_number,
        section_index  = payload.section_index,
        year_level     = payload.year_level,
        semester       = payload.semester,
        academic_year  = payload.academic_year,
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return _to_dict(s)


@router.post("/sections/bulk", status_code=201)
def create_sections_bulk(payload: SectionBulkCreate, db: Session = Depends(get_db)):
    """
    Auto-generate N sections.
    Naming: <COURSE_CODE>-<YEAR_LEVEL><2-digit-index>
    e.g. BSIT-401, BSIT-402, BSIT-403
    Continues from the highest existing index for this course+semester.
    """
    if payload.count < 1 or payload.count > 50:
        raise HTTPException(status_code=422, detail="Count must be between 1 and 50.")

    course = db.query(Courses).filter(Courses.id == payload.course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found.")

    from sqlalchemy import func
    max_index = db.query(func.max(Sections.section_index)).filter(
        Sections.course_id     == payload.course_id,
        Sections.semester      == payload.semester,
        Sections.academic_year == payload.academic_year,
    ).scalar() or 0

    created = []
    for i in range(1, payload.count + 1):
        idx    = max_index + i
        number = f"{course.code}-{payload.year_level}{idx:02d}"

        exists = db.query(Sections).filter(
            Sections.course_id      == payload.course_id,
            Sections.section_number == number,
            Sections.semester       == payload.semester,
            Sections.academic_year  == payload.academic_year,
        ).first()
        if exists:
            continue

        s = Sections(
            course_id      = payload.course_id,
            section_number = number,
            section_index  = idx,
            year_level     = payload.year_level,
            semester       = payload.semester,
            academic_year  = payload.academic_year,
        )
        db.add(s)
        created.append(s)

    db.commit()
    for s in created:
        db.refresh(s)

    return {
        "created":  len(created),
        "sections": [_to_dict(s) for s in created],
    }


@router.put("/sections/{section_id}")
def update_section(section_id: int, payload: SectionUpdate, db: Session = Depends(get_db)):
    s = db.query(Sections).filter(Sections.id == section_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Section not found")
    if payload.section_number is not None: s.section_number = payload.section_number
    if payload.section_index  is not None: s.section_index  = payload.section_index
    if payload.year_level     is not None: s.year_level     = payload.year_level
    if payload.semester       is not None: s.semester       = payload.semester
    if payload.academic_year  is not None: s.academic_year  = payload.academic_year
    db.commit()
    db.refresh(s)
    return _to_dict(s)


@router.delete("/sections/{section_id}")
def delete_section(section_id: int, db: Session = Depends(get_db)):
    s = db.query(Sections).filter(Sections.id == section_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Section not found")
    db.delete(s)
    db.commit()
    return {"message": f"Section '{s.section_number}' deleted."}