from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    ForeignKey,
    Enum,
    UniqueConstraint,
    Numeric,
    DateTime,
    Text
)
from sqlalchemy.orm import relationship
from database import Base
from datetime import datetime


class Equipment(Base):
    __tablename__ = "equipment"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(50), unique=True, nullable=False)


class Rooms(Base):
    __tablename__ = "rooms"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    capacity = Column(Integer, nullable=False)
    type = Column(Enum("lecture", "lab"), nullable=False)
    building = Column(String(50))
    floor = Column(Integer)


class RoomEquipment(Base):
    __tablename__ = "room_equipment"
    room_id = Column(Integer, ForeignKey("rooms.id"), primary_key=True)
    equipment_id = Column(Integer, ForeignKey("equipment.id"), primary_key=True)


class Teachers(Base):
    __tablename__ = "teachers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    max_weekly_units = Column(Float, default=24.0)
    is_active        = Column(Integer, default=1, nullable=False)


class Courses(Base):
    __tablename__ = "courses"
    __table_args__ = (
        UniqueConstraint("code", "year_level", name="unique_code_year_level"),
    )
    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(20), nullable=False)
    name = Column(String(200), nullable=False)
    year_level = Column(Integer, nullable=False)


class Subjects(Base):
    __tablename__ = "subjects"
    id                  = Column(Integer, primary_key=True, index=True)
    code                = Column(String(20), unique=True, nullable=False)
    name                = Column(String(200), nullable=False)
    units               = Column(Float, nullable=False)
    hours               = Column(Float, nullable=False, default=1)    # ← new
    year_level          = Column(Integer, nullable=False, default=1)    # ← new
    type                = Column(Enum("lecture", "lab"), nullable=False)
    expected_enrollment = Column(Integer, nullable=False)
    modality            = Column(Enum("F2F", "HyperFlex", "Asynchronous"), nullable=False, default="Asynchronous")
    subject_group       = Column(String(20), nullable=True)
    course_id           = Column(Integer, ForeignKey("courses.id"), nullable=True) 


class TeacherExpertise(Base):
    __tablename__ = "teacher_expertise"
    teacher_id = Column(Integer, ForeignKey("teachers.id"), primary_key=True)
    subject_id = Column(Integer, ForeignKey("subjects.id"), primary_key=True)


class Timeslots(Base):
    __tablename__ = "timeslots"
    id = Column(Integer, primary_key=True, index=True)
    day_of_week = Column(Integer, nullable=False)
    start_time = Column(String(10), nullable=False)
    end_time = Column(String(10), nullable=False)


class TeacherAvailability(Base):
    __tablename__ = "teacher_availability"
    teacher_id = Column(Integer, ForeignKey("teachers.id"), primary_key=True)
    timeslot_id = Column(Integer, ForeignKey("timeslots.id"), primary_key=True)


class SubjectRequiredEquipment(Base):
    __tablename__ = "subject_required_equipment"
    subject_id = Column(Integer, ForeignKey("subjects.id"), primary_key=True)
    equipment_id = Column(Integer, ForeignKey("equipment.id"), primary_key=True)


class Sections(Base):
    __tablename__ = "sections"
    __table_args__ = (
        UniqueConstraint("course_id", "section_number", "semester", name="unique_course_section_semester"),
    )
    id             = Column(Integer, primary_key=True, index=True)
    course_id      = Column(Integer, ForeignKey("courses.id"), nullable=False)
    year_level     = Column(Integer, nullable=False, default=1)    # ← new
    section_number = Column(String(10), nullable=False)
    section_index  = Column(Integer, nullable=False)
    semester       = Column(String(20))
    academic_year  = Column(String(10))


class ClassInstances(Base):
    __tablename__ = "class_instances"
    id = Column(Integer, primary_key=True, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)
    section_id = Column(Integer, ForeignKey("sections.id"), nullable=False)
    instance_number = Column(Integer, nullable=False)
    subject_group = Column(String(20), nullable=False)
    duration_hours = Column(Float, default=1.0)


class Schedule(Base):
    __tablename__ = "schedule"
    __table_args__ = (
        UniqueConstraint("room_id", "timeslot_id", name="unique_room_time"),
        UniqueConstraint("teacher_id", "timeslot_id", name="unique_teacher_time"),
    )
    id                = Column(Integer, primary_key=True, index=True)
    class_instance_id = Column(Integer, ForeignKey("class_instances.id"), nullable=False)
    teacher_id        = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    room_id           = Column(Integer, ForeignKey("rooms.id"), nullable=True)
    timeslot_id       = Column(Integer, ForeignKey("timeslots.id"), nullable=False)
    semester          = Column(String(20))
    academic_year     = Column(String(10))
    published         = Column(Integer, default=0)    # ← new (0/1, bool)
    published_at      = Column(DateTime, nullable=True)  # ← new

class SolverRuns(Base):
    __tablename__ = "solver_runs"
    id              = Column(Integer, primary_key=True, autoincrement=True)
    course_id       = Column(Integer, ForeignKey("courses.id"), nullable=False)
    semester        = Column(String(20), nullable=False)
    academic_year   = Column(String(10), nullable=False)
    runtime_seconds = Column(Numeric(8, 2), nullable=False)
    status          = Column(String(20), nullable=False)
    conflicts       = Column(Integer, default=0)
    generated_at    = Column(DateTime, default=datetime.utcnow)    
    log             = Column(Text, nullable=True)

class SolverSettings(Base):
    __tablename__ = "solver_settings"
    id                  = Column(Integer, primary_key=True, default=1)
    slots_per_day       = Column(Integer, nullable=False, default=27)
    max_days_section    = Column(Integer, nullable=False, default=4)
    max_days_teacher    = Column(Integer, nullable=False, default=4)
    late_slot_start     = Column(Integer, nullable=False, default=22)
    time_limit_sec      = Column(Integer, nullable=False, default=60)
    w_teacher_days      = Column(Integer, nullable=False, default=2)
    w_load_balance      = Column(Integer, nullable=False, default=3)
    w_late_slots        = Column(Integer, nullable=False, default=3)
    w_room_compact      = Column(Integer, nullable=False, default=1)
    w_gaps              = Column(Integer, nullable=False, default=1)
    w_campus_grouping   = Column(Integer, nullable=False, default=5)
    max_classes_per_day = Column(Integer, nullable=False, default=4)
    campus_days_target  = Column(Integer, nullable=False, default=3)

class CourseSubject(Base):
    __tablename__ = "course_subjects"
    id         = Column(Integer, primary_key=True)
    course_id  = Column(Integer, ForeignKey("courses.id"), nullable=False)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)    