from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import SessionLocal
from models import SolverSettings
from pydantic import BaseModel
from typing import Optional

class SolverSettingsSchema(BaseModel):
    slots_per_day:       Optional[int] = None
    max_days_section:    Optional[int] = None
    max_days_teacher:    Optional[int] = None
    late_slot_start:     Optional[int] = None
    time_limit_sec:      Optional[int] = None
    w_teacher_days:      Optional[int] = None
    w_load_balance:      Optional[int] = None
    w_late_slots:        Optional[int] = None
    w_room_compact:      Optional[int] = None
    w_gaps:              Optional[int] = None
    w_campus_grouping:   Optional[int] = None
    max_classes_per_day: Optional[int] = None
    campus_days_target:  Optional[int] = None

router = APIRouter()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

@router.get("/settings/solver")
def get_solver_settings(db: Session = Depends(get_db)):
    row = db.query(SolverSettings).filter(SolverSettings.id == 1).first()
    if not row:
        row = SolverSettings(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    return {
        "slots_per_day":       row.slots_per_day,
        "max_days_section":    row.max_days_section,
        "max_days_teacher":    row.max_days_teacher,
        "late_slot_start":     row.late_slot_start,
        "time_limit_sec":      row.time_limit_sec,
        "w_teacher_days":      row.w_teacher_days,
        "w_load_balance":      row.w_load_balance,
        "w_late_slots":        row.w_late_slots,
        "w_room_compact":      row.w_room_compact,
        "w_gaps":              row.w_gaps,
        "w_campus_grouping":   row.w_campus_grouping,
        "max_classes_per_day": row.max_classes_per_day,
        "campus_days_target":  row.campus_days_target,
    }

@router.put("/settings/solver")
def update_solver_settings(payload: SolverSettingsSchema, db: Session = Depends(get_db)):
    row = db.query(SolverSettings).filter(SolverSettings.id == 1).first()
    if not row:
        row = SolverSettings(id=1)
        db.add(row)
    for field, value in payload.dict(exclude_unset=True).items():
        setattr(row, field, value)
    db.commit()
    db.refresh(row)
    return {"status": "saved"}