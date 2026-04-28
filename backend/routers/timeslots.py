from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import SessionLocal
from models import Timeslots, TeacherAvailability, Schedule as ScheduleModel, SolverSettings
from pydantic import BaseModel
from typing import Optional
import datetime

router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class TimeslotConfig(BaseModel):
    school_start:   str  # "07:00"
    class_start:    str  # "07:30" — first schedulable slot
    school_end:     str  # "21:00"
    interval_min:   int  # 30


def _parse_time(t: str) -> datetime.time:
    parts = t.split(":")
    return datetime.time(int(parts[0]), int(parts[1]))


def _add_minutes(t: datetime.time, minutes: int) -> datetime.time:
    total = t.hour * 60 + t.minute + minutes
    return datetime.time(total // 60, total % 60)


def _fmt(t: datetime.time) -> str:
    return t.strftime("%H:%M:%S")


@router.get("/timeslots/config")
def get_timeslot_config(db: Session = Depends(get_db)):
    """Derive current config from the timeslots table."""
    rows = db.query(Timeslots).filter(Timeslots.day_of_week == 1).order_by(Timeslots.start_time).all()
    if not rows:
        return {
            "school_start": "07:00",
            "class_start":  "07:30",
            "school_end":   "21:00",
            "interval_min": 30,
            "total_slots":  0,
        }

    def to_hhmm(t) -> str:
        if hasattr(t, "seconds"):
            h, m = divmod(t.seconds // 60, 60)
        else:
            parts = str(t).split(":")
            h, m = int(parts[0]), int(parts[1])
        return f"{h:02d}:{m:02d}"

    first_start = to_hhmm(rows[0].start_time)
    last_end    = to_hhmm(rows[-1].end_time)

    # Detect interval from first two rows
    if len(rows) >= 2:
        def to_min(t) -> int:
            if hasattr(t, "seconds"):
                return t.seconds // 60
            parts = str(t).split(":")
            return int(parts[0]) * 60 + int(parts[1])
        interval = to_min(rows[1].start_time) - to_min(rows[0].start_time)
    else:
        interval = 30

    # class_start is first slot at or after 07:30
    class_start = first_start
    for row in rows:
        hhmm = to_hhmm(row.start_time)
        h, m = map(int, hhmm.split(":"))
        if h * 60 + m >= 7 * 60 + 30:
            class_start = hhmm
            break

    return {
        "school_start": first_start,
        "class_start":  class_start,
        "school_end":   last_end,
        "interval_min": interval,
        "total_slots":  len(rows),
    }


@router.post("/timeslots/regenerate")
def regenerate_timeslots(payload: TimeslotConfig, db: Session = Depends(get_db)):
    """
    Truncate timeslots (and cascading teacher_availability + unpublished schedule),
    then regenerate from school_start to school_end in interval_min steps.
    """
    # Validate times
    try:
        t_start = _parse_time(payload.school_start)
        t_end   = _parse_time(payload.school_end)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid time format. Use HH:MM.")

    if t_start >= t_end:
        raise HTTPException(status_code=422, detail="school_start must be before school_end.")
    if payload.interval_min not in (15, 30, 60):
        raise HTTPException(status_code=422, detail="interval_min must be 15, 30, or 60.")

    total_minutes = (t_end.hour * 60 + t_end.minute) - (t_start.hour * 60 + t_start.minute)
    slots_per_day = total_minutes // payload.interval_min

    # ── Cascade delete ────────────────────────────────────────────────────────
    # 1. Delete unpublished schedule rows
    db.query(ScheduleModel).filter(ScheduleModel.published == 0).delete(synchronize_session=False)
    # 2. Delete all teacher availability
    db.query(TeacherAvailability).delete(synchronize_session=False)
    # 3. Delete all timeslots
    db.query(Timeslots).delete(synchronize_session=False)
    db.commit()

    # ── Regenerate ────────────────────────────────────────────────────────────
    DAYS = 6  # Mon–Sat
    new_rows = []
    slot_id  = 1

    for day in range(1, DAYS + 1):
        current = t_start
        for _ in range(slots_per_day):
            next_t = _add_minutes(current, payload.interval_min)
            new_rows.append(Timeslots(
                id          = slot_id,
                day_of_week = day,
                start_time  = _fmt(current),
                end_time    = _fmt(next_t),
            ))
            slot_id  += 1
            current   = next_t

    db.bulk_save_objects(new_rows)
    db.commit()

    # ── Auto-update solver_settings ───────────────────────────────────────────
    settings = db.query(SolverSettings).filter(SolverSettings.id == 1).first()
    if settings:
        settings.slots_per_day = slots_per_day
    else:
        db.add(SolverSettings(id=1, slots_per_day=slots_per_day))
    db.commit()

    return {
        "created":       len(new_rows),
        "slots_per_day": slots_per_day,
        "school_start":  payload.school_start,
        "school_end":    payload.school_end,
        "interval_min":  payload.interval_min,
        "warning":       "All teacher availability and unpublished schedules have been cleared. solver_settings.slots_per_day updated automatically.",
    }


@router.get("/timeslots")
def get_timeslots(db: Session = Depends(get_db)):
    rows = db.query(Timeslots).order_by(Timeslots.day_of_week, Timeslots.start_time).all()
    return [
        {
            "id":          r.id,
            "day_of_week": r.day_of_week,
            "start_time":  str(r.start_time)[:5],
            "end_time":    str(r.end_time)[:5],
        }
        for r in rows
    ]