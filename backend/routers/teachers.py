from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import SessionLocal
from models import Teachers, TeacherExpertise, TeacherAvailability, Subjects, Schedule, ClassInstances, Timeslots
from sqlalchemy import func
from pydantic import BaseModel
from typing import Optional


class TeacherCreate(BaseModel):
    name:             str
    max_weekly_units: float
    expertise_ids:    list[int] = []
    is_active:        bool = True   # ← new


class TeacherUpdate(BaseModel):
    name:             Optional[str]   = None
    max_weekly_units: Optional[float] = None
    expertise_ids:    Optional[list[int]] = None
    is_active:        Optional[bool]  = None   # ← new


class TeacherResponse(BaseModel):
    id:            int
    name:          str
    maxUnits:      float
    assignedUnits: float
    expertise:     list[str]
    expertiseIds:  list[int]
    isActive:      bool        # ← new


class AvailabilitySlot(BaseModel):
    timeslot_id: int
    day:         int
    period:      int
    start_time:  str
    end_time:    str


router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _sync_expertise(teacher_id: int, subject_ids: list[int], db: Session):
    db.query(TeacherExpertise).filter(
        TeacherExpertise.teacher_id == teacher_id
    ).delete()
    db.flush()
    for sid in subject_ids:
        db.add(TeacherExpertise(teacher_id=teacher_id, subject_id=sid))


def _build_response(
    teacher_id:    int,
    db:            Session,
    semester:      str = None,
    academic_year: str = None,
) -> TeacherResponse:
    row = (
        db.query(Teachers.id, Teachers.name, Teachers.max_weekly_units, Teachers.is_active)
        .filter(Teachers.id == teacher_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Teacher not found")

    expertise_rows = (
        db.query(TeacherExpertise.subject_id, Subjects.code)
        .join(Subjects, TeacherExpertise.subject_id == Subjects.id)
        .filter(TeacherExpertise.teacher_id == teacher_id)
        .all()
    )
    expertise_ids   = [r.subject_id for r in expertise_rows]
    expertise_codes = [r.code for r in expertise_rows]

    assigned_q = (
        db.query(func.sum(Subjects.units))
        .join(ClassInstances, Subjects.id == ClassInstances.subject_id)
        .join(Schedule, ClassInstances.id == Schedule.class_instance_id)
        .filter(Schedule.teacher_id == teacher_id)
    )
    if semester:
        assigned_q = assigned_q.filter(Schedule.semester == semester)
    if academic_year:
        assigned_q = assigned_q.filter(Schedule.academic_year == academic_year)
    assigned = assigned_q.scalar() or 0

    return TeacherResponse(
        id=row.id,
        name=row.name,
        maxUnits=float(row.max_weekly_units),
        assignedUnits=float(assigned),
        expertise=expertise_codes,
        expertiseIds=expertise_ids,
        isActive=bool(row.is_active),
    )


@router.get("/teachers/", response_model=list[TeacherResponse])
def read_teachers(
    semester:      Optional[str]  = None,
    academic_year: Optional[str]  = None,
    is_active:     Optional[bool] = None,   # ← new filter
    db: Session = Depends(get_db)
):
    query = db.query(Teachers.id)
    if is_active is not None:
        query = query.filter(Teachers.is_active == (1 if is_active else 0))
    ids = [r.id for r in query.all()]
    return [_build_response(tid, db, semester, academic_year) for tid in ids]


@router.get("/teachers/{teacher_id}", response_model=TeacherResponse)
def read_teacher(teacher_id: int, db: Session = Depends(get_db)):
    return _build_response(teacher_id, db)


@router.post("/teachers/", response_model=TeacherResponse)
def create_teacher(teacher: TeacherCreate, db: Session = Depends(get_db)):
    db_teacher = Teachers(
        name             = teacher.name,
        max_weekly_units = teacher.max_weekly_units,
        is_active        = 1 if teacher.is_active else 0,
    )
    db.add(db_teacher)
    db.commit()
    db.refresh(db_teacher)
    _sync_expertise(db_teacher.id, teacher.expertise_ids, db)
    db.commit()
    return _build_response(db_teacher.id, db)


@router.put("/teachers/{teacher_id}", response_model=TeacherResponse)
def update_teacher(teacher_id: int, teacher: TeacherUpdate, db: Session = Depends(get_db)):
    db_teacher = db.query(Teachers).filter(Teachers.id == teacher_id).first()
    if db_teacher is None:
        raise HTTPException(status_code=404, detail="Teacher not found")
    if teacher.name is not None:
        db_teacher.name = teacher.name
    if teacher.max_weekly_units is not None:
        db_teacher.max_weekly_units = teacher.max_weekly_units
    if teacher.is_active is not None:
        db_teacher.is_active = 1 if teacher.is_active else 0
    if teacher.expertise_ids is not None:
        _sync_expertise(teacher_id, teacher.expertise_ids, db)
    db.commit()
    return _build_response(teacher_id, db)


@router.delete("/teachers/{teacher_id}")
def delete_teacher(teacher_id: int, db: Session = Depends(get_db)):
    db_teacher = db.query(Teachers).filter(Teachers.id == teacher_id).first()
    if db_teacher is None:
        raise HTTPException(status_code=404, detail="Teacher not found")
    db.delete(db_teacher)
    db.commit()
    return {"message": "Teacher deleted"}


# ── Availability endpoints ────────────────────────────────────────────────────

@router.get("/teachers/{teacher_id}/availability", response_model=list[AvailabilitySlot])
def get_availability(teacher_id: int, db: Session = Depends(get_db)):
    rows = (
        db.query(
            TeacherAvailability.timeslot_id,
            Timeslots.day_of_week,
            Timeslots.start_time,
            Timeslots.end_time,
        )
        .join(Timeslots, TeacherAvailability.timeslot_id == Timeslots.id)
        .filter(TeacherAvailability.teacher_id == teacher_id)
        .order_by(Timeslots.day_of_week, Timeslots.start_time)
        .all()
    )

    result = []
    for row in rows:
        # Convert start_time to period number (07:30 = 1, 08:30 = 2, ...)
        st = row.start_time
        if hasattr(st, "seconds"):
            total_minutes = st.seconds // 60
        else:
            parts = str(st).split(":")
            total_minutes = int(parts[0]) * 60 + int(parts[1])
        period = (total_minutes - 7 * 60 - 30) // 60 + 1

        result.append(AvailabilitySlot(
            timeslot_id = row.timeslot_id,
            day         = row.day_of_week,
            period      = period,
            start_time  = str(row.start_time)[:5],
            end_time    = str(row.end_time)[:5],
        ))
    return result


@router.put("/teachers/{teacher_id}/availability")
def set_availability(teacher_id: int, timeslot_ids: list[int], db: Session = Depends(get_db)):
    """Replace all availability for a teacher with the given timeslot IDs."""
    db.query(TeacherAvailability).filter(
        TeacherAvailability.teacher_id == teacher_id
    ).delete()
    db.flush()
    for ts_id in timeslot_ids:
        db.add(TeacherAvailability(teacher_id=teacher_id, timeslot_id=ts_id))
    db.commit()
    return {"updated": len(timeslot_ids)}