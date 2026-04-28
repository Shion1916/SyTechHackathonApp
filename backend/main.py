from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from database import engine, SessionLocal
from models import Base
from routers.courses import router as courses_router
from routers.subjects import router as subjects_router
from routers.teachers import router as teachers_router
from routers.rooms import router as rooms_router
from routers.equipment import router as equipment_router
from routers.schedule import router as schedule_router
from routers.sections import router as sections_router
from routers.reports import router as reports_router
from routers.timeslots import router as timeslots_router
from routers import settings as settings_router
from sqlalchemy.orm import Session
from sqlalchemy import text

# Create tables
Base.metadata.create_all(bind=engine)

app = FastAPI(title="roomsync API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:11038",
        "http://127.0.0.1:11038",
    ],  # frontend port
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(courses_router)
app.include_router(subjects_router)
app.include_router(teachers_router)
app.include_router(rooms_router)
app.include_router(equipment_router)
app.include_router(schedule_router)
app.include_router(sections_router)
app.include_router(reports_router)
app.include_router(timeslots_router)
app.include_router(settings_router.router)


@app.get("/")
def read_root():
    return {"message": "Welcome to roomsync API"}


@app.get("/semesters", response_model=list[dict])
def get_semesters():
    db = SessionLocal()
    try:
        result = db.execute(
            text(
                "SELECT DISTINCT semester, academic_year FROM sections ORDER BY academic_year DESC, semester"
            )
        ).fetchall()
        return [{"semester": row[0], "academic_year": row[1]} for row in result]
    finally:
        db.close()
