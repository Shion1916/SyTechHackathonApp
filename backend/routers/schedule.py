from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import SessionLocal
from models import (
    Schedule as ScheduleModel,
    ClassInstances,
    Subjects,
    Sections,
    Teachers,
    Rooms,
    Timeslots,
    SolverRuns,
)
from pydantic import BaseModel
from typing import Optional
from datetime import datetime
import json
import sys
import os
import logging
from sqlalchemy import func
import time as time_module
from fastapi.responses import StreamingResponse
import csv
import io




logger = logging.getLogger(__name__)

# sys.path.append(os.path.join(os.path.dirname(__file__), ".."))
from solver.claude_solver import RoomSyncSolver, load_from_db, load_solver_config, VIRTUAL_ROOM_ID
#from solver.claude_solver import RoomSyncSolver, load_from_db, VIRTUAL_ROOM_ID, SLOTS_PER_DAY


# ── Pydantic schemas ──────────────────────────────────────────────────────────

class ScheduledClass(BaseModel):
    id: int
    subjectCode: str
    subjectName: str
    sectionLabel: str
    teacher: str
    room: str
    day: int
    startHour: int
    startMinute: int
    duration: float
    colorIndex: int
    type: str
    conflicts: bool = False

class ScheduledClassOut(BaseModel):
    id: int
    subjectCode: str
    subjectName: str
    sectionLabel: str
    teacher: str
    room: str
    day: int
    startHour: int          # e.g. 7 for 07:30, 8 for 08:30
    startMinute: int        # 0 or 30
    duration: float
    colorIndex: int
    type: str    


class GenerateScheduleInput(BaseModel):
    courseId: int
    semester: str
    academic_year: str


#class GenerateScheduleResult(BaseModel):
#    status: str  # "ok" | "infeasible" | "partial"
#    conflicts: int
#    classes: list[ScheduledClass]

class GenerateScheduleResult(BaseModel):
    status: str
    conflicts: int
    classes: list[ScheduledClassOut]
    violations: list[str] = []
    suggestions: list[str] = []
    runtime_seconds: Optional[float] = None
    solver_log:      Optional[str] = None

class ScheduleSummary(BaseModel):
    sections:    dict   # { scheduled, planned }
    conflicts:   dict   # { count, status }
    utilization: dict   # { pct }
    last_run:    dict   # { runtime_seconds, generated_at }    

class SaveRunInput(BaseModel):
    course_id:       int
    semester:        str
    academic_year:   str
    runtime_seconds: float
    status:          str
    conflicts:       int = 0    
    log:             Optional[str] = None

class PublishInput(BaseModel):
    courseId:      int
    semester:      str
    academic_year: str    

class UnpublishInput(BaseModel):
    courseId:      int
    semester:      str
    academic_year: str    

router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# ── Endpoint ──────────────────────────────────────────────────────────────────

@router.post("/schedule/generate", response_model=GenerateScheduleResult)
def generate_schedule(input: GenerateScheduleInput, db: Session = Depends(get_db)):

    # ── Block if published ────────────────────────────────────────────────────
    published_count = (
        db.query(func.count(ScheduleModel.id))
        .join(ClassInstances, ScheduleModel.class_instance_id == ClassInstances.id)
        .join(Sections, ClassInstances.section_id == Sections.id)
        .filter(
            Sections.course_id          == input.courseId,
            ScheduleModel.semester      == input.semester,
            ScheduleModel.academic_year == input.academic_year,
            ScheduleModel.published     == 1,
        )
        .scalar() or 0
    )
    if published_count > 0:
        raise HTTPException(status_code=423, detail={
            "code":    "SCHEDULE_LOCKED",
            "message": "Schedule is published and locked. Unpublish first to regenerate.",
        })

    # ── Step 0: Delete existing UNPUBLISHED rows for this course FIRST ────────
    # Must happen before load_from_db so the solver sees clean slots
    existing_instance_ids = [
        row.id for row in (
            db.query(ClassInstances.id)
            .join(Sections, ClassInstances.section_id == Sections.id)
            .filter(Sections.course_id == input.courseId)
            .all()
        )
    ]
    if existing_instance_ids:
        db.query(ScheduleModel).filter(
            ScheduleModel.class_instance_id.in_(existing_instance_ids),
            ScheduleModel.semester      == input.semester,
            ScheduleModel.academic_year == input.academic_year,
            ScheduleModel.published     == 0,   # only delete unpublished
        ).delete(synchronize_session=False)
        db.commit()

    # ── Step 1: Load ──────────────────────────────────────────────────────────
    instances, teachers, rooms, cfg, reverse_ts, blocked_room_slots = load_from_db(
        db, input.semester, input.academic_year,
        exclude_course_id=input.courseId
    )

    # ── Step 2: Filter to requested course ────────────────────────────────────
    instances = [i for i in instances if i.course_id == input.courseId]
    if not instances:
        raise HTTPException(status_code=404,
            detail=f"No subjects found for course {input.courseId}")

    # ── Step 3: Sync ClassInstance rows ───────────────────────────────────────
    instance_number_counter: dict[tuple[int, int], int] = {}
    for inst in instances:
        key = (inst.subject_id, inst.section_id)
        instance_number_counter[key] = instance_number_counter.get(key, 0) + 1
        inst_num = instance_number_counter[key]
        existing = (
            db.query(ClassInstances)
            .filter(
                ClassInstances.subject_id      == inst.subject_id,
                ClassInstances.section_id      == inst.section_id,
                ClassInstances.instance_number == inst_num,
            )
            .first()
        )
        if not existing:
            ci = ClassInstances(
                subject_id      = inst.subject_id,
                section_id      = inst.section_id,
                instance_number = inst_num,
                subject_group   = inst.subject_group,
                duration_hours  = inst.duration / 2,
            )
            db.add(ci)
            db.commit()
            db.refresh(ci)
            inst.id = ci.id
        else:
            if existing.duration_hours != inst.duration / 2:
                existing.duration_hours = inst.duration / 2
                existing.subject_group  = inst.subject_group
                db.commit()
            inst.id = existing.id

    # ── Step 4: Run solver ────────────────────────────────────────────────────
    inst_map = {i.id: i for i in instances} 

    t0 = time_module.perf_counter()
    solver = RoomSyncSolver(instances, teachers, rooms, cfg, blocked_room_slots)
    result = solver.solve()
    # DEBUG — log what the solver assigned for these instances
    for cls in result.schedule:
        logger.error(
            "SCHEDULE: instance=%d subject=%d section=%d teacher=%d room=%d day=%d period=%d duration=%d",
            cls.instance_id,
            inst_map.get(cls.instance_id).subject_id if inst_map.get(cls.instance_id) else -1,
            inst_map.get(cls.instance_id).section_id if inst_map.get(cls.instance_id) else -1,
            cls.teacher_id,
            cls.room_id,
            cls.day,
            cls.start_period,
            cls.duration,
        )
    solver_log = "\n".join(solver.log_lines) if hasattr(solver, "log_lines") else None
    runtime    = round(time_module.perf_counter() - t0, 2)

    if not result.feasible:
        return GenerateScheduleResult(
            status="infeasible", conflicts=0, classes=[],
            violations=result.violations, suggestions=result.suggestions,
            solver_log=solver_log,
        )

    # ── Step 5: Save new schedule ─────────────────────────────────────────────
    seen_teacher_slots: set[tuple] = set()
    seen_room_slots:    set[tuple] = set()
    skip_count = 0

    for cls in result.schedule:
        timeslot_id = reverse_ts.get((cls.day, cls.start_period))
        if timeslot_id is None:
            logger.warning(
                "No timeslot for day=%d period=%d — skipping instance %d",
                cls.day, cls.start_period, cls.instance_id
            )
            skip_count += 1
            continue

        room_id = None if cls.room_id == VIRTUAL_ROOM_ID else cls.room_id

        # Check ALL slots this class occupies (multi-slot duration)
        occupied_timeslot_ids = []
        for k in range(cls.duration):
            tid = reverse_ts.get((cls.day, cls.start_period + k))
            if tid is not None:
                occupied_timeslot_ids.append(tid)

        conflict = False
        for tid in occupied_timeslot_ids:
            t_key = (cls.teacher_id, tid, input.semester, input.academic_year)
            r_key = (room_id, tid, input.semester, input.academic_year) if room_id else None

            if t_key in seen_teacher_slots:
                logger.error(
                    "SOLVER BUG — teacher conflict: teacher=%d timeslot=%d "
                    "instance=%d day=%d period=%d duration=%d",
                    cls.teacher_id, tid, cls.instance_id,
                    cls.day, cls.start_period, cls.duration
                )
                conflict = True
                break

            if r_key and r_key in seen_room_slots:
                logger.error(
                    "SOLVER BUG — room conflict: room=%d timeslot=%d "
                    "instance=%d day=%d period=%d duration=%d",
                    room_id, tid, cls.instance_id,
                    cls.day, cls.start_period, cls.duration
                )
                conflict = True
                break

        if conflict:
            skip_count += 1
            continue

        # Register all occupied slots
        for tid in occupied_timeslot_ids:
            seen_teacher_slots.add((cls.teacher_id, tid, input.semester, input.academic_year))
            if room_id:
                seen_room_slots.add((room_id, tid, input.semester, input.academic_year))

        db.add(ScheduleModel(
            class_instance_id = cls.instance_id,
            teacher_id        = cls.teacher_id,
            room_id           = room_id,
            timeslot_id       = timeslot_id,
            semester          = input.semester,
            academic_year     = input.academic_year,
        ))

    if skip_count:
        logger.error(
            "Skipped %d classes due to conflicts — solver constraints may need review",
            skip_count
        )

    db.commit()

    # ── Step 6: Build response ────────────────────────────────────────────────
    subject_cache  = {s.id: s   for s in db.query(Subjects).all()}
    section_cache  = {s.id: s   for s in db.query(Sections).all()}
    teacher_cache  = {t.id: t   for t in db.query(Teachers).all()}
    room_cache     = {r.id: r   for r in db.query(Rooms).all()}
    timeslot_cache = {ts.id: ts for ts in db.query(Timeslots).all()}

    classes_out = []
    for cls in result.schedule:
        inst    = inst_map.get(cls.instance_id)
        if not inst:
            continue
        subject = subject_cache.get(inst.subject_id)
        section = section_cache.get(inst.section_id)
        teacher = teacher_cache.get(cls.teacher_id)
        room    = room_cache.get(cls.room_id) if cls.room_id != VIRTUAL_ROOM_ID else None

        timeslot_id = reverse_ts.get((cls.day, cls.start_period))
        ts = timeslot_cache.get(timeslot_id) if timeslot_id else None
        if ts:
            t_parts  = str(ts.start_time).split(":")
            start_hr = int(t_parts[0])
            start_mn = int(t_parts[1])
        else:
            start_hr, start_mn = 7, 30

        classes_out.append(ScheduledClassOut(
            id           = cls.instance_id,
            subjectCode  = subject.code if subject else "",
            subjectName  = subject.name if subject else "",
            sectionLabel = section.section_number if section else "",
            teacher      = teacher.name if teacher else "",
            room         = room.name if room else "Asynchronous",
            day          = cls.day,
            startHour    = start_hr,
            startMinute  = start_mn,
            duration     = cls.duration / 2,
            colorIndex   = inst.subject_id % 10,
            type         = subject.type if subject else "",
        ))

    return GenerateScheduleResult(
        status   = "ok",
        conflicts = 0,
        classes   = classes_out,
        runtime_seconds = runtime,
        solver_log      = solver_log,
    )


@router.get("/schedule/", response_model=list[ScheduledClass])
def read_schedule(
    courseId:      Optional[int] = None,
    semester:      Optional[str] = None,   # ← add
    academic_year: Optional[str] = None,   # ← add
    sectionLabel:  Optional[str] = None,   # ← add
    db: Session = Depends(get_db)
):
    query = (
        db.query(
            ScheduleModel.id,
            Subjects.code.label("subjectCode"),
            Subjects.name.label("subjectName"),
            Sections.section_number.label("sectionLabel"),
            Teachers.name.label("teacher"),
            Rooms.name.label("room"),
            Timeslots.day_of_week.label("day"),
            Timeslots.start_time,
            ClassInstances.duration_hours,
            Subjects.type,
        )
        .join(ClassInstances, ScheduleModel.class_instance_id == ClassInstances.id)
        .join(Subjects, ClassInstances.subject_id == Subjects.id)
        .join(Sections, ClassInstances.section_id == Sections.id)
        .join(Teachers, ScheduleModel.teacher_id == Teachers.id)
        .outerjoin(Rooms, ScheduleModel.room_id == Rooms.id)      # ← outerjoin for async
        .join(Timeslots, ScheduleModel.timeslot_id == Timeslots.id)
    )

    if courseId:
        query = query.filter(Sections.course_id == courseId)
    if semester:
        query = query.filter(ScheduleModel.semester == semester)
    if academic_year:
        query = query.filter(ScheduleModel.academic_year == academic_year)
    if sectionLabel:
        query = query.filter(Sections.section_number == sectionLabel)

    results = query.all()

    scheduled_classes = []
    for idx, row in enumerate(results):
        # start_time can be timedelta (MariaDB) or string — handle both
        st = row.start_time
        if hasattr(st, "seconds"):
            total_minutes = st.seconds // 60          # timedelta → minutes
        else:
            parts = str(st).split(":")
            total_minutes = int(parts[0]) * 60 + int(parts[1])

        start_hr  = total_minutes // 60
        start_mn  = total_minutes % 60
        duration = float(row.duration_hours) if row.duration_hours else 1.0
        color_idx = max(1, min(7, (idx % 7) + 1))

        scheduled_classes.append(
            ScheduledClass(
                id           = row.id,
                subjectCode  = row.subjectCode,
                subjectName  = row.subjectName,
                sectionLabel = row.sectionLabel,
                teacher      = row.teacher,
                room         = row.room if row.room else "Asynchronous",
                day          = row.day,
                startHour    = start_hr,
                startMinute  = start_mn,
                duration     = duration,
                colorIndex   = color_idx,
                type         = row.type,
                conflicts    = False,
            )
        )

    return scheduled_classes

@router.get("/schedule/summary")
def schedule_summary(
    courseId:      int,
    semester:      Optional[str] = None,
    academic_year: Optional[str] = None,
    db: Session = Depends(get_db)
):

    cfg = load_solver_config(db)

    # ── Planned sections ──────────────────────────────────────────────────────
    planned_q = (
        db.query(func.count(Sections.id))
        .filter(Sections.course_id == courseId)
    )
    if semester:
        planned_q = planned_q.filter(Sections.semester == semester)
    if academic_year:
        planned_q = planned_q.filter(Sections.academic_year == academic_year)
    planned_sections = planned_q.scalar() or 0

    # ── Scheduled sections ────────────────────────────────────────────────────
    scheduled_q = (
        db.query(Sections.id)
        .join(ClassInstances, ClassInstances.section_id == Sections.id)
        .join(ScheduleModel, ScheduleModel.class_instance_id == ClassInstances.id)
        .filter(Sections.course_id == courseId)
    )
    if semester:
        scheduled_q = scheduled_q.filter(ScheduleModel.semester == semester)
    if academic_year:
        scheduled_q = scheduled_q.filter(ScheduleModel.academic_year == academic_year)
    scheduled_sections = len(scheduled_q.distinct().all())

    # ── Room utilization (physical rooms only, excludes virtual/NULL) ─────────
    scheduled_hours_q = (
        db.query(func.sum(ClassInstances.duration_hours))
        .join(ScheduleModel, ScheduleModel.class_instance_id == ClassInstances.id)
        .join(Sections, ClassInstances.section_id == Sections.id)
        .filter(
            Sections.course_id       == courseId,
            ScheduleModel.room_id.isnot(None),   # excludes async/virtual
        )
    )
    if semester:
        scheduled_hours_q = scheduled_hours_q.filter(ScheduleModel.semester == semester)
    if academic_year:
        scheduled_hours_q = scheduled_hours_q.filter(ScheduleModel.academic_year == academic_year)

    scheduled_hours = float(scheduled_hours_q.scalar() or 0)

    # Physical rooms only (virtual room id=99 is not in the rooms table)
    total_rooms     = db.query(func.count(Rooms.id)).scalar() or 1
    available_hours = total_rooms * 6 * (cfg.slots_per_day // 2)   # 6 days × 12 slots
    utilization_pct = round((scheduled_hours / available_hours) * 100, 1)

    # ── Published status ──────────────────────────────────────────────────────
    published_q = (
        db.query(func.count(ScheduleModel.id))
        .join(ClassInstances, ScheduleModel.class_instance_id == ClassInstances.id)
        .join(Sections, ClassInstances.section_id == Sections.id)
        .filter(
            Sections.course_id     == courseId,
            ScheduleModel.published == 1,
        )
    )
    if semester:
        published_q = published_q.filter(ScheduleModel.semester == semester)
    if academic_year:
        published_q = published_q.filter(ScheduleModel.academic_year == academic_year)
    published_count = published_q.scalar() or 0

    # ── Conflict count (double-bookings in saved schedule) ────────────────────
    # Teacher double-booking: same teacher, same timeslot, more than once
    from sqlalchemy import text
    conflict_count = 0
    if semester and academic_year:
        teacher_conflicts = db.execute(text("""
            SELECT COUNT(*) FROM (
                SELECT teacher_id, timeslot_id
                FROM schedule
                WHERE semester = :sem
                  AND academic_year = :ay
                  AND teacher_id IS NOT NULL
                  AND published = 0
                GROUP BY teacher_id, timeslot_id
                HAVING COUNT(*) > 1
            ) t
        """), {"sem": semester, "ay": academic_year}).scalar() or 0

        room_conflicts = db.execute(text("""
            SELECT COUNT(*) FROM (
                SELECT room_id, timeslot_id
                FROM schedule
                WHERE semester = :sem
                  AND academic_year = :ay
                  AND room_id IS NOT NULL
                  AND published = 0
                GROUP BY room_id, timeslot_id
                HAVING COUNT(*) > 1
            ) t
        """), {"sem": semester, "ay": academic_year}).scalar() or 0

        conflict_count = teacher_conflicts + room_conflicts

    # ── Last solver run ───────────────────────────────────────────────────────
    last_run_q = db.query(SolverRuns).filter(SolverRuns.course_id == courseId)
    if semester:
        last_run_q = last_run_q.filter(SolverRuns.semester == semester)
    if academic_year:
        last_run_q = last_run_q.filter(SolverRuns.academic_year == academic_year)
    last_run_row = last_run_q.order_by(SolverRuns.generated_at.desc()).first()

    return {
        "sections": {
            "scheduled": scheduled_sections,
            "planned":   planned_sections,
        },
        "conflicts": {
            "count":     conflict_count,
            "status":    "infeasible" if conflict_count > 0 else "ok",
        },
        "utilization": {
            "pct": utilization_pct,
        },
        "published": {
            "count":       published_count,
            "is_published": published_count > 0,
        },
        "last_run": {
            "runtime_seconds": float(last_run_row.runtime_seconds) if last_run_row else None,
            "generated_at":    last_run_row.generated_at.isoformat() if last_run_row else None,
            "status":          last_run_row.status if last_run_row else None,
        },
    }

@router.post("/schedule/runs")
def save_run(payload: SaveRunInput, db: Session = Depends(get_db)):
    run = SolverRuns(
        course_id       = payload.course_id,
        semester        = payload.semester,
        academic_year   = payload.academic_year,
        runtime_seconds = payload.runtime_seconds,
        status          = payload.status,
        conflicts       = payload.conflicts,
        generated_at    = datetime.utcnow(),
        log             = payload.log,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return { "id": run.id, "generated_at": run.generated_at.isoformat() }  

@router.get("/schedule/runs")
def get_runs(
    semester:      Optional[str] = None,
    academic_year: Optional[str] = None,
    db: Session = Depends(get_db)
):
    query = db.query(SolverRuns).order_by(SolverRuns.generated_at.desc())
    if semester:
        query = query.filter(SolverRuns.semester == semester)
    if academic_year:
        query = query.filter(SolverRuns.academic_year == academic_year)

    return [
        {
            "id":              run.id,
            "course_id":       run.course_id,
            "semester":        run.semester,
            "academic_year":   run.academic_year,
            "runtime_seconds": float(run.runtime_seconds),
            "status":          run.status,
            "conflicts":       run.conflicts,
            "generated_at":    run.generated_at.isoformat(),
            "log":             run.log,
        }
        for run in query.limit(50).all()
    ]

@router.get("/schedule/export.csv")
def export_csv(
    courseId:      Optional[int] = None,
    semester:      Optional[str] = None,
    academic_year: Optional[str] = None,
    db: Session = Depends(get_db)
):
    # Reuse the same query logic as read_schedule
    classes = read_schedule(
        courseId=courseId,
        semester=semester,
        academic_year=academic_year,
        db=db
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Section", "Subject Code", "Subject Name", "Type",
        "Teacher", "Room", "Day", "Start Hour", "Duration"
    ])
    days = {1:"Mon", 2:"Tue", 3:"Wed", 4:"Thu", 5:"Fri", 6:"Sat"}
    for cls in classes:
        writer.writerow([
            cls.sectionLabel,
            cls.subjectCode,
            cls.subjectName,
            cls.type,
            cls.teacher,
            cls.room,
            days.get(cls.day, cls.day),
            f"{cls.startHour:02d}:30",
            f"{cls.duration}h",
        ])

    output.seek(0)
    filename = f"schedule_{semester or 'all'}_{academic_year or 'all'}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.get("/schedule/export.pdf")
def export_pdf(
    courseId:      Optional[int] = None,
    semester:      Optional[str] = None,
    academic_year: Optional[str] = None,
    db: Session = Depends(get_db)
):
    # Requires: pip install reportlab --break-system-packages
    from reportlab.lib.pagesizes import landscape, A4
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph
    from reportlab.lib.styles import getSampleStyleSheet

    classes = read_schedule(
        courseId=courseId,
        semester=semester,
        academic_year=academic_year,
        db=db
    )

    buffer = io.BytesIO()
    doc    = SimpleDocTemplate(buffer, pagesize=landscape(A4))
    styles = getSampleStyleSheet()
    days   = {1:"Mon", 2:"Tue", 3:"Wed", 4:"Thu", 5:"Fri", 6:"Sat"}

    data = [[
        "Section", "Subject Code", "Subject", "Type",
        "Teacher", "Room", "Day", "Start", "Duration"
    ]]
    for cls in classes:
        data.append([
            cls.sectionLabel,
            cls.subjectCode,
            cls.subjectName[:30],
            cls.type,
            cls.teacher[:20],
            cls.room,
            days.get(cls.day, cls.day),
            f"{cls.startHour:02d}:30",
            f"{cls.duration}h",
        ])

    table = Table(data, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND",  (0, 0), (-1, 0),  colors.HexColor("#1e293b")),
        ("TEXTCOLOR",   (0, 0), (-1, 0),  colors.white),
        ("FONTSIZE",    (0, 0), (-1, 0),  8),
        ("FONTSIZE",    (0, 1), (-1, -1), 7),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ("GRID",        (0, 0), (-1, -1), 0.25, colors.HexColor("#e2e8f0")),
        ("TOPPADDING",  (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))

    doc.build([
        Paragraph(
            f"Schedule — Semester {semester} · {academic_year}",
            styles["Title"]
        ),
        table,
    ])

    buffer.seek(0)
    filename = f"schedule_{semester or 'all'}_{academic_year or 'all'}.pdf"
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )          

@router.post("/schedule/publish")
def publish_schedule(payload: PublishInput, db: Session = Depends(get_db)):
    # Find all schedule rows for this course+semester
    rows = (
        db.query(ScheduleModel)
        .join(ClassInstances, ScheduleModel.class_instance_id == ClassInstances.id)
        .join(Sections, ClassInstances.section_id == Sections.id)
        .filter(
            Sections.course_id    == payload.courseId,
            ScheduleModel.semester     == payload.semester,
            ScheduleModel.academic_year == payload.academic_year,
            ScheduleModel.published    == 0,
        )
        .all()
    )

    if not rows:
        raise HTTPException(status_code=404, detail="No unpublished schedule found")

    now = datetime.utcnow()
    for row in rows:
        row.published    = 1
        row.published_at = now
    db.commit()

    return {
        "status":    "published",
        "locked":    len(rows),
        "course_id": payload.courseId,
        "semester":  payload.semester,
    }


@router.get("/schedule/published-slots")
def get_published_slots(
    semester:      str,
    academic_year: str,
    db: Session = Depends(get_db)
):
    """Used by solver to pre-block published assignments."""
    rows = (
        db.query(
            Schedule.teacher_id,
            Schedule.room_id,
            Schedule.timeslot_id,
        )
        .filter(
            Schedule.semester      == semester,
            Schedule.academic_year == academic_year,
            Schedule.published     == 1,
        )
        .all()
    )
    return [
        {
            "teacher_id":  r.teacher_id,
            "room_id":     r.room_id,
            "timeslot_id": r.timeslot_id,
        }
        for r in rows
    ]

@router.post("/schedule/unpublish")
def unpublish_schedule(payload: UnpublishInput, db: Session = Depends(get_db)):
    rows = (
        db.query(ScheduleModel)
        .join(ClassInstances, ScheduleModel.class_instance_id == ClassInstances.id)
        .join(Sections, ClassInstances.section_id == Sections.id)
        .filter(
            Sections.course_id          == payload.courseId,
            ScheduleModel.semester      == payload.semester,
            ScheduleModel.academic_year == payload.academic_year,
            ScheduleModel.published     == 1,
        )
        .all()
    )

    if not rows:
        raise HTTPException(status_code=404, detail="No published schedule found")

    for row in rows:
        row.published    = 0
        row.published_at = None
    db.commit()

    return {
        "status":    "unpublished",
        "unlocked":  len(rows),
        "course_id": payload.courseId,
        "semester":  payload.semester,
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