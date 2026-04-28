# routers/reports.py
from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from database import SessionLocal
from models import Teachers, Subjects, Schedule, ClassInstances, Sections, Rooms
from sqlalchemy import func
import csv
import io
import logging

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/reports", tags=["reports"])

def get_db():
    db = SessionLocal()
    try: yield db
    finally: db.close()

# ── Load data ─────────────────────────────────────────────────────────────────
def _teacher_load(db: Session, semester: str, academic_year: str):
    rows = (
        db.query(
            Teachers.name,
            Teachers.max_weekly_units,
            Teachers.is_active,                  # ← fetch this
            func.coalesce(func.sum(Subjects.units), 0.0).label('assigned'),
            func.group_concat(Subjects.code.distinct()).label('subjs')
        )
        .select_from(Teachers)
        .outerjoin(Schedule, (Teachers.id == Schedule.teacher_id)
                   & (Schedule.semester == semester)
                   & (Schedule.academic_year == academic_year))
        .outerjoin(ClassInstances, Schedule.class_instance_id == ClassInstances.id)
        .outerjoin(Subjects, ClassInstances.subject_id == Subjects.id)
        # ← no is_active filter
        .group_by(Teachers.id, Teachers.name, Teachers.max_weekly_units, Teachers.is_active)
        .all()
    )
    return [
        {
            "name": f"{name} (inactive)" if not is_active else name,
            "max": float(max_u) if max_u else 0,
            "assigned": float(assigned) if assigned else 0,
            "pct": round((float(assigned or 0) / float(max_u or 1)) * 100, 1),
            "subjects": (subs or "").split(',') if subs else []
        }
        for name, max_u, is_active, assigned, subs in rows
    ]

def _room_util(db: Session, semester: str, academic_year: str):
    # Physical rooms only (exclude virtual id=99)
    rows = (
        db.query(
            Rooms.name,
            Rooms.type,
            Rooms.capacity,
            func.coalesce(func.sum(ClassInstances.duration_hours), 0.0).label("used"),
        )
        .select_from(Rooms)
        .outerjoin(
            Schedule,
            (Rooms.id == Schedule.room_id)
            & (Schedule.semester == semester)
            & (Schedule.academic_year == academic_year),
        )
        .outerjoin(ClassInstances, Schedule.class_instance_id == ClassInstances.id)
        .filter(Rooms.id != 99)
        .group_by(Rooms.id, Rooms.name, Rooms.type, Rooms.capacity)
        .all()
    )

    available = 6 * 13.5  # 6 days × 13.5h (07:30–21:00)

    # Async hours — room_id IS NULL in schedule
    async_hours = (
        db.query(func.coalesce(func.sum(ClassInstances.duration_hours), 0.0))
        .join(Schedule, Schedule.class_instance_id == ClassInstances.id)
        .filter(
            Schedule.room_id.is_(None),
            Schedule.semester == semester,
            Schedule.academic_year == academic_year,
        )
        .scalar() or 0.0
    )

    result = [
        {
            "name":     name,
            "type":     rtype,
            "capacity": cap,
            "used":     float(used or 0),
            "pct":      round((float(used or 0) / available) * 100, 1),
        }
        for name, rtype, cap, used in rows
    ]

    # Add virtual/async as its own row
    result.append({
        "name":     "Virtual",
        "type":     "asynchronous",
        "capacity": 999999,
        "used":     float(async_hours),
        "pct":      round((float(async_hours) / available) * 100, 1),
    })

    return sorted(result, key=lambda x: -x["pct"])

# ── CSV export ────────────────────────────────────────────────────────────────
@router.get("/export.csv")
def export_csv(
    semester: str = Query(...),
    academic_year: str = Query(...),
    db: Session = Depends(get_db)
):
    teachers = _teacher_load(db, semester, academic_year)
    rooms    = _room_util(db, semester, academic_year)

    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Faculty Load Report", f"Sem {semester} · {academic_year}"])
    w.writerow([])
    w.writerow(["Name", "Max Units", "Assigned", "Load %", "Subjects"])
    for t in teachers:
        w.writerow([t["name"], t["max"], t["assigned"], f'{t["pct"]}%', ", ".join(t["subjects"])])
    w.writerow([])
    w.writerow(["Room Utilisation Report", f"Sem {semester} · {academic_year}"])
    w.writerow([])
    w.writerow(["Room", "Type", "Capacity", "Used Hours", "Util %"])
    for r in rooms:
        w.writerow([r["name"], r["type"], r["capacity"], r["used"], f'{r["pct"]}%'])
    out.seek(0)
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f"attachment; filename=report_{semester}_{academic_year}.csv"})

# ── PDF export ────────────────────────────────────────────────────────────────
@router.get("/export.pdf")
def export_pdf(
    semester: str = Query(...),
    academic_year: str = Query(...),
    db: Session = Depends(get_db)
):
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet

    teachers = _teacher_load(db, semester, academic_year)
    rooms    = _room_util(db, semester, academic_year)

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4)
    styles = getSampleStyleSheet()
    elements = []

    elements.append(Paragraph(f"RoomSync Report — Sem {semester} · {academic_year}", styles["Title"]))
    elements.append(Spacer(1, 12))

    elements.append(Paragraph("Faculty Load Report", styles["Heading2"]))
    tbl = [["Name", "Max Units", "Assigned", "Load %", "Subjects"]]
    for t in teachers:
        tbl.append([t["name"], str(t["max"]), str(t["assigned"]), f'{t["pct"]}%', ", ".join(t["subjects"])])
    table = Table(tbl, repeatRows=1)
    table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.lightgrey),
        ('GRID', (0,0), (-1,-1), 0.5, colors.grey),
        ('FONTSIZE', (0,0), (-1,-1), 8),
    ]))
    elements.append(table)
    elements.append(Spacer(1, 24))

    elements.append(Paragraph("Room Utilisation Report", styles["Heading2"]))
    tbl2 = [["Room", "Type", "Capacity", "Used Hours", "Util %"]]
    for r in rooms:
        tbl2.append([r["name"], r["type"], str(r["capacity"]), str(r["used"]), f'{r["pct"]}%'])
    table2 = Table(tbl2, repeatRows=1)
    table2.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.lightgrey),
        ('GRID', (0,0), (-1,-1), 0.5, colors.grey),
        ('FONTSIZE', (0,0), (-1,-1), 8),
    ]))
    elements.append(table2)

    doc.build(elements)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f"attachment; filename=report_{semester}_{academic_year}.pdf"})

@router.get("/room-utilization")
def room_utilization(
    semester: str = Query(...),
    academic_year: str = Query(...),
    db: Session = Depends(get_db),
):
    return _room_util(db, semester, academic_year)                             