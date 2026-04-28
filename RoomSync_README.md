# RoomSync — Automated Class Scheduling System

> An intelligent timetabling solution that uses constraint programming (Google OR-Tools CP-SAT) to generate optimized class schedules for academic institutions.

---

## Table of Contents

1. [Overview](#overview)
2. [System Architecture](#system-architecture)
3. [Database Schema](#database-schema)
4. [Data Flow](#data-flow)
5. [Core Modules](#core-modules)
6. [Scheduling Engine](#scheduling-engine)
7. [API Reference](#api-reference)
8. [Setup & Configuration](#setup--configuration)
9. [Diagrams (PlantUML)](#diagrams-plantuml)

---

## Overview

RoomSync automates the creation of academic class schedules by solving a constraint satisfaction problem across teachers, rooms, subjects, sections, and timeslots. It supports multiple modalities (Face-to-Face, HyperFlex, Asynchronous), enforces hard constraints (no double-booking, workload limits, room-type matching), and optimizes soft constraints (teacher day compactness, load balance, gap minimization).

### Key Features

- **Constraint-based solver** — Powered by Google OR-Tools CP-SAT with configurable time limits and worker threads
- **Hard + soft constraint system** — 12 hard constraints (HC2.1–HC2.12) and 5 soft constraints (SC3.1–SC3.5) with tunable penalty weights
- **Publish/lock workflow** — Published schedules are locked from regeneration until explicitly unpublished
- **Multi-course isolation** — Each course's schedule is generated independently; blocked slots from other courses are respected
- **Export support** — CSV and PDF exports for schedules and reports (faculty load, room utilization)
- **Solver diagnostics** — Infeasible runs return violations and suggestions for resolution

---

## System Architecture

RoomSync is a full-stack web application with three main layers:

```
┌─────────────────────────────────────┐
│   Frontend  (React + TypeScript)    │
│   Vite · Typed API Client (api.ts)  │
└──────────────────┬──────────────────┘
                   │ HTTP REST / JSON
┌──────────────────▼──────────────────┐
│   Backend  (Python · FastAPI)       │
│   API Routers · Solver · Services   │
└──────────────────┬──────────────────┘
                   │ SQLAlchemy ORM
┌──────────────────▼──────────────────┐
│   Database  (SQLite / MariaDB)      │
│   Master data · Schedule · Solver   │
└─────────────────────────────────────┘
```

### Frontend

Built with **React + TypeScript (Vite)**. Key pages:

| Page | Description |
|---|---|
| Courses | Manage degree programs |
| Subjects | Define subjects, units, modality |
| Teachers | Manage faculty, availability, expertise |
| Rooms | Define rooms, capacity, equipment |
| Sections | Configure course sections per semester |
| Schedule | Generate, view, publish, and export timetables |
| Reports | Faculty load and room utilization reports |
| Settings | Solver weights and timeslot configuration |

### Backend

Built with **Python + FastAPI + Uvicorn**. Organized into:

- **API Routers** — `/courses`, `/subjects`, `/teachers`, `/rooms`, `/equipment`, `/sections`, `/schedule`, `/timeslots`, `/semesters`, `/reports`, `/settings/solver`
- **Solver Module** (`claude_solver.py`) — Loads data, builds the CP-SAT model, applies constraints, extracts and persists results
- **Services** — Report generation (ReportLab PDF), timeslot management, solver settings, bulk section creation

### Database

Supports **SQLite** (development) and **MariaDB** (production) via SQLAlchemy ORM.

---

## Database Schema

### Master Data

| Table | Purpose |
|---|---|
| `Courses` | Degree programs (code, name, year level) |
| `Subjects` | Individual subjects with units, hours, type, modality |
| `CourseSubjects` | Many-to-many junction between courses and subjects |
| `Teachers` | Faculty members with max weekly unit load |
| `Rooms` | Physical spaces with capacity and type |
| `Equipment` | Equipment inventory (projectors, computers, etc.) |
| `Timeslots` | All possible day/time slots |

### Junction Tables

| Table | Purpose |
|---|---|
| `TeacherExpertise` | Which subjects a teacher can handle |
| `TeacherAvailability` | Which timeslots a teacher is available |
| `RoomEquipment` | Equipment installed in each room |
| `SubjectRequiredEquipment` | Equipment required to teach a subject |

### Scheduling Tables

| Table | Purpose |
|---|---|
| `Sections` | Course sections per semester/academic year |
| `ClassInstances` | Individual class meetings to be scheduled |
| `Schedule` | Final assignments: class + teacher + room + timeslot |

### Solver Metadata

| Table | Purpose |
|---|---|
| `SolverRuns` | History of solver executions with status and logs |
| `SolverSettings` | Configurable weights and limits for the solver |

---

## Data Flow

### Level 0 — System Context

Four actors interact with RoomSync:

- **Admin** — Manages all master data (courses, subjects, teachers, rooms, equipment)
- **Scheduler** — Triggers schedule generation and monitors solver status
- **Viewer** — Browses and exports the published schedule
- **OR-Tools Solver** — External constraint solver that receives class instances and returns optimized assignments

### Level 1 — Main Processes

| Process | Description |
|---|---|
| P1 Master Data Management | CRUD for courses, subjects, teachers, rooms, equipment |
| P2 Section Management | Create and configure sections per semester |
| P3 Schedule Generation | Invoke solver, persist results |
| P4 Schedule Management | View, publish, unpublish, and export schedules |
| P5 Reporting | Faculty load and room utilization analytics |
| P6 Settings Management | Adjust solver weights and timeslot configuration |

### Level 2 — Schedule Generation Detail (P3)

```
POST /schedule/generate
       │
       ▼
P3.1 Validate publish lock
       │ (423 LOCKED if published rows exist)
       ▼
P3.2 Delete unpublished rows for this course
       │
       ▼
P3.3 load_from_db()
     - Timeslot map
     - Rooms, teachers, availability, expertise
     - Sections and subjects
     - Blocked slots from other courses
       │
       ▼
P3.4 RoomSyncSolver (CP-SAT)
     - Build variables
     - Apply hard + soft constraints
     - Solve (max 60s, 8 workers)
       │
       ├── INFEASIBLE → return violations + suggestions
       │
       └── FEASIBLE ▼
P3.5 Persist assignments (INSERT Schedule rows)
P3.6 Build response → ScheduledClass[], runtime_seconds
```

---

## Core Modules

### `claude_solver.py` — Solver Module

The heart of RoomSync. Responsible for translating scheduling data into a CP-SAT constraint model and extracting the solution.

#### Key Methods

| Method | Description |
|---|---|
| `load_from_db()` | Reads all scheduling data from the database; builds timeslot maps and blocked slot sets |
| `_validate_domains()` | Pre-checks that every class instance has at least one valid teacher and room |
| `_build_variables()` | Creates CP-SAT decision variables for teacher, day, start time, and room per class instance |
| `_build_shared_booleans()` | Builds reusable boolean literals for interval and overlap constraints |
| `_add_hard_constraints()` | Enforces all HC rules (see below) |
| `_add_soft_constraints()` | Adds penalty terms for SC rules (see below) |
| `_extract_schedule()` | Reads variable values from the solved model and constructs `ScheduledClass` objects |

### Report Service

Generates faculty load and room utilization reports. Supports both CSV and ReportLab PDF output.

### Timeslot Service

Handles timeslot regeneration based on solver settings (slots per day, late slot threshold). Cascades deletes to teacher availability when timeslots are removed.

---

## Scheduling Engine

### Hard Constraints

All hard constraints must be satisfied for a schedule to be valid.

| ID | Description |
|---|---|
| HC2.1 | Classes within the same subject group are assigned to the same teacher |
| HC2.3 | A teacher is only assigned during their declared availability |
| HC2.4 | A teacher's total weekly units must not exceed their maximum |
| HC2.5 | A teacher cannot be assigned two classes at the same time |
| HC2.7 | Asynchronous subjects must be assigned to a virtual room |
| HC2.10 | A room cannot host two classes at the same time |
| HC2.11 | Classes in the same section cannot overlap in time |
| HC2.12 | The number of days a section meets per week must not exceed the configured maximum |

### Soft Constraints (Penalty-Based)

Soft constraints are minimized during optimization. Weights are configurable via `SolverSettings`.

| ID | Description | Weight Key |
|---|---|---|
| SC3.1 | Minimize the number of teaching days per teacher | `w_teacher_days` |
| SC3.2 | Balance teaching load evenly across teachers | `w_load_balance` |
| SC3.3 | Penalize assignments to late timeslots | `w_late_slots` |
| SC3.4 | Prefer room assignments that are compact (same building) | `w_room_compact` |
| SC3.5 | Minimize gaps between consecutive classes for teachers | `w_gaps` |
| SC3.6 | Group campus classes on the same days | `w_campus_grouping` |

### Solver Configuration

Configured via the `SolverSettings` table and exposed through `/settings/solver`.

| Setting | Description |
|---|---|
| `slots_per_day` | Number of timeslots generated per day |
| `max_days_section` | Maximum days per week a section can have classes |
| `max_days_teacher` | Maximum teaching days per week per teacher |
| `late_slot_start` | Slot index from which "late slot" penalty applies |
| `time_limit_sec` | Maximum solver runtime in seconds (default: 60) |
| `max_classes_per_day` | Maximum classes a section can have in one day |
| `campus_days_target` | Target number of on-campus days for campus grouping |

---

## API Reference

### Schedule Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/schedule/generate` | Run the solver for a course + semester |
| `GET` | `/schedule` | Retrieve scheduled classes (filterable) |
| `PUT` | `/schedule/publish` | Publish (lock) a course's schedule |
| `PUT` | `/schedule/unpublish` | Unpublish (unlock) a course's schedule |
| `GET` | `/schedule/export/csv` | Export schedule as CSV |
| `GET` | `/schedule/export/pdf` | Export schedule as PDF |

### Generate Request Body

```json
{
  "courseId": 1,
  "semester": "1st",
  "academic_year": "2024-2025"
}
```

### Generate Response

```json
{
  "status": "ok",
  "classes": [ ... ],
  "runtime_seconds": 4.21,
  "solver_log": "OPTIMAL solution found."
}
```

**Error Response (locked):**

```json
{
  "status": "error",
  "code": "SCHEDULE_LOCKED",
  "message": "Published schedules cannot be regenerated. Unpublish first."
}
```

**Infeasible Response:**

```json
{
  "status": "infeasible",
  "violations": [ "No available teacher for Subject X in Section 1A" ],
  "suggestions": [ "Check teacher availability for Subject X" ]
}
```

### Master Data Endpoints

| Resource | Base Path |
|---|---|
| Courses | `/courses` |
| Subjects | `/subjects` |
| Teachers | `/teachers` |
| Rooms | `/rooms` |
| Equipment | `/equipment` |
| Sections | `/sections` |
| Timeslots | `/timeslots` |

All resources support standard `GET` (list + detail), `POST` (create), `PUT` (update), and `DELETE` operations.

### Report Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/reports/faculty-load` | Teacher load report |
| `GET` | `/reports/room-utilization` | Room usage report |
| `GET` | `/reports/export/csv` | Export reports as CSV |
| `GET` | `/reports/export/pdf` | Export reports as PDF |

---

## Setup & Configuration

### Prerequisites

- Python 3.10+
- Node.js 18+ (frontend)
- OR-Tools (`pip install ortools`)
- SQLite (dev) or MariaDB (prod)

### Backend Setup

```bash
# Install dependencies
pip install fastapi uvicorn sqlalchemy ortools reportlab

# Start the API server
uvicorn main:app --reload --port 8000
```

### Frontend Setup

```bash
# Install dependencies
npm install

# Configure API base URL
echo "VITE_API_URL=http://localhost:8000" > .env

# Start dev server
npm run dev
```

### Initial Data Setup

1. Add **timeslots** via `/timeslots` or use `POST /timeslots/regenerate` with solver settings
2. Add **equipment** types
3. Add **rooms** and assign equipment
4. Add **teachers**, set max weekly units, and configure availability and expertise
5. Add **courses** and **subjects**, link them via course-subject associations
6. Create **sections** per course, semester, and academic year
7. Configure **solver settings** via `/settings/solver`

---

## Diagrams (PlantUML)

All system diagrams are available as PlantUML source. Paste any snippet at [plantuml.com](https://www.plantuml.com/plantuml/uml) or render locally with the VS Code PlantUML extension.

| Diagram | Description |
|---|---|
| **ERD (Class Diagram)** | Full entity-relationship diagram with all tables and foreign keys |
| **DFD Level 0** | Context diagram — system vs. external actors |
| **DFD Level 1** | Main processes and data stores |
| **DFD Level 2** | Expanded P3 (Schedule Generation), P4 (Management), and P5 (Reporting) |
| **Architecture** | Component-level view of frontend, backend, solver, and database |
| **Sequence Diagram** | End-to-end flow of a schedule generation request |

---

## Glossary

| Term | Definition |
|---|---|
| **Class Instance** | A single schedulable unit: one subject + one section, with a set duration |
| **Subject Group** | A tag grouping class instances that must share the same teacher |
| **Timeslot** | A specific day-of-week + start-time + end-time combination |
| **Published** | A schedule row flagged as finalized and locked from re-generation |
| **Blocked Slot** | A room or teacher slot occupied by another course's published schedule |
| **CP-SAT** | Constraint Programming — Boolean Satisfiability; the OR-Tools solver algorithm |
| **Modality** | Delivery mode of a subject: Face-to-Face (F2F), HyperFlex, or Asynchronous |

---

*RoomSync — Built with FastAPI, React, and Google OR-Tools.*
