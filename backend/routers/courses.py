from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from database import SessionLocal
from models import Courses, Sections, Subjects, CourseSubject, Equipment, SubjectRequiredEquipment
from pydantic import BaseModel, Field, ConfigDict
from typing import Optional


class CourseCreate(BaseModel):
    code: str
    name: str
    year_level: int


class CourseUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    year_level: Optional[int] = None

class CourseSubjectLink(BaseModel):
    course_id:  int
    subject_id: int    


router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def _subject_to_dict(s: Subjects, db: Session) -> dict:
    equipment = db.query(Equipment.name)\
                  .join(SubjectRequiredEquipment, SubjectRequiredEquipment.equipment_id == Equipment.id)\
                  .filter(SubjectRequiredEquipment.subject_id == s.id)\
                  .all()
    equipment_ids = db.query(SubjectRequiredEquipment.equipment_id)\
                      .filter(SubjectRequiredEquipment.subject_id == s.id)\
                      .all()
    course_ids = db.query(CourseSubject.course_id)\
                   .filter(CourseSubject.subject_id == s.id)\
                   .all()
    return {
        "id":                s.id,
        "code":              s.code,
        "name":              s.name,
        "units":             s.units,
        "hours":             s.hours,
        "yearLevel":         s.year_level,
        "type":              s.type,
        "modality":          s.modality,
        "enrollment":        s.expected_enrollment,
        "courseId":          None,  # deprecated, kept for compatibility
        "courseIds":         [r[0] for r in course_ids],
        "group":             s.subject_group,
        "requiredEquipment": [r[0] for r in equipment_ids],
        "equipment":         [r[0] for r in equipment],
    }

@router.get("/courses")
def read_courses(
    semester: Optional[str] = Query(None),
    academic_year: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    from sqlalchemy import func, and_

    # Build the join condition with semester filter baked in
    # so courses with no matching sections still appear (with count=0)
    join_conditions = [Courses.id == Sections.course_id]
    if semester:
        join_conditions.append(Sections.semester == semester)
    if academic_year:
        join_conditions.append(Sections.academic_year == academic_year)

    query = (
        db.query(Courses, func.count(Sections.id).label("sections_count"))
        .outerjoin(Sections, and_(*join_conditions))
        .group_by(Courses.id)
        .order_by(Courses.year_level, Courses.code)
    )

    return [
        {
            "id":        course.id,
            "code":      course.code,
            "name":      course.name,
            "yearLevel": course.year_level,
            "sections":  sections_count,
        }
        for course, sections_count in query.all()
    ]


@router.get("/courses/{course_id}")
def read_course(course_id: int, db: Session = Depends(get_db)):
    course = db.query(Courses).filter(Courses.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    return {
        "id":        course.id,
        "code":      course.code,
        "name":      course.name,
        "yearLevel": course.year_level,
        "sections":  0,
    }


@router.post("/courses", status_code=201)
def create_course(course: CourseCreate, db: Session = Depends(get_db)):
    # Check for duplicate code
    existing = db.query(Courses).filter(Courses.code == course.code).filter(Courses.year_level == course.year_level).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Course code '{course.code}' and Year '{course.year_level}' already exists.")
    db_course = Courses(
        code=course.code,
        name=course.name,
        year_level=course.year_level,
    )
    db.add(db_course)
    db.commit()
    db.refresh(db_course)
    return {
        "id":        db_course.id,
        "code":      db_course.code,
        "name":      db_course.name,
        "yearLevel": db_course.year_level,
        "sections":  0,
    }


@router.put("/courses/{course_id}")
def update_course(course_id: int, course: CourseUpdate, db: Session = Depends(get_db)):
    db_course = db.query(Courses).filter(Courses.id == course_id).first()
    if not db_course:
        raise HTTPException(status_code=404, detail="Course not found")
    if course.code is not None:
        db_course.code = course.code
    if course.name is not None:
        db_course.name = course.name
    if course.year_level is not None:
        db_course.year_level = course.year_level
    db.commit()
    db.refresh(db_course)
    return {
        "id":        db_course.id,
        "code":      db_course.code,
        "name":      db_course.name,
        "yearLevel": db_course.year_level,
        "sections":  0,
    }

@router.delete("/courses/{course_id}")
def delete_course(course_id: int, db: Session = Depends(get_db)):
    db_course = db.query(Courses).filter(Courses.id == course_id).first()
    if not db_course:
        raise HTTPException(status_code=404, detail="Course not found")
    db.delete(db_course)
    db.commit()
    return {"message": "Course deleted"}

@router.post("/course-subjects")
def link_subject(payload: CourseSubjectLink, db: Session = Depends(get_db)):
    existing = db.query(CourseSubject).filter_by(
        course_id=payload.course_id, subject_id=payload.subject_id
    ).first()
    if not existing:
        db.add(CourseSubject(course_id=payload.course_id, subject_id=payload.subject_id))
        db.commit()
    return {"ok": True}

@router.delete("/course-subjects/{course_id}/{subject_id}")
def unlink_subject(course_id: int, subject_id: int, db: Session = Depends(get_db)):
    db.query(CourseSubject).filter_by(
        course_id=course_id, subject_id=subject_id
    ).delete()
    db.commit()
    return {"ok": True}    

@router.get("/course-subjects/{course_id}/subjects")
def list_subjects_by_course(course_id: int, db: Session = Depends(get_db)):
    rows = db.query(Subjects)\
             .join(CourseSubject, CourseSubject.subject_id == Subjects.id)\
             .filter(CourseSubject.course_id == course_id)\
             .all()
    return [_subject_to_dict(s, db) for s in rows]    