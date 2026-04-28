"""
RoomSync Scheduler — OR-Tools CP-SAT Solver
============================================
Now uses 30-minute slots. All settings loaded from DB via solver_settings table.
"""

from __future__ import annotations
import logging, math
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Optional
from ortools.sat.python import cp_model

logger = logging.getLogger(__name__)

# ── Defaults (overridden by DB settings at runtime) ───────────────────────────
SLOTS_PER_DAY       = 27   # 07:30–20:30, 26 × 30-min slots
DAYS                = list(range(1, 7))
VIRTUAL_ROOM_ID     = 99
UNIT_SCALE          = 2
MAX_DAYS_TEACHER    = 4
MAX_DAYS_SECTION    = 4
TIME_LIMIT_SEC      = 60
LATE_SLOT_START     = 22   # slot 22 = 18:30 in 30-min blocks
W_TEACHER_DAYS      = 2
W_LOAD_BALANCE      = 3
W_LATE_SLOTS        = 3
W_ROOM_COMPACT      = 1
W_GAPS              = 1
W_CAMPUS_GROUPING   = 5
MAX_CLASSES_PER_DAY = 4
CAMPUS_DAYS_TARGET  = 3


@dataclass
class SolverConfig:
    """Runtime config loaded from DB, replaces module-level constants."""
    slots_per_day:       int = SLOTS_PER_DAY
    max_days_section:    int = MAX_DAYS_SECTION
    max_days_teacher:    int = MAX_DAYS_TEACHER
    late_slot_start:     int = LATE_SLOT_START
    time_limit_sec:      int = TIME_LIMIT_SEC
    w_teacher_days:      int = W_TEACHER_DAYS
    w_load_balance:      int = W_LOAD_BALANCE
    w_late_slots:        int = W_LATE_SLOTS
    w_room_compact:      int = W_ROOM_COMPACT
    w_gaps:              int = W_GAPS
    w_campus_grouping:   int = W_CAMPUS_GROUPING
    max_classes_per_day: int = MAX_CLASSES_PER_DAY
    campus_days_target:  int = CAMPUS_DAYS_TARGET


# ── Data classes ──────────────────────────────────────────────────────────────

@dataclass
class ClassInstance:
    id:                  int
    subject_id:          int
    section_id:          int
    course_id:           int
    subject_group:       str
    duration:            int    # in 30-min SLOTS (hours * 2)
    units_scaled:        int
    modality:            str
    required_room_type:  str
    expected_enrollment: int
    suitable_rooms:      list[int]
    eligible_teachers:   list[int]
    is_oncampus:         bool   # F2F or HyperFlex


@dataclass
class Teacher:
    id:               int
    name:             str
    max_units_scaled: int
    available_slots:  set[tuple[int, int]]


@dataclass
class Room:
    id:       int
    name:     str
    type:     str
    capacity: int


@dataclass
class ScheduledClass:
    instance_id:  int
    subject_id:   int
    section_id:   int
    teacher_id:   int
    room_id:      int
    day:          int
    start_period: int   # 30-min slot number within day (1–26)
    duration:     int   # in 30-min slots


@dataclass
class DiagnosticResult:
    feasible:    bool
    status:      str
    schedule:    list[ScheduledClass] = field(default_factory=list)
    violations:  list[str]           = field(default_factory=list)
    suggestions: list[str]           = field(default_factory=list)


# ── Solver ────────────────────────────────────────────────────────────────────

class RoomSyncSolver:
    def __init__(
        self,
        instances:  list[ClassInstance],
        teachers:   dict[int, Teacher],
        rooms:      dict[int, Room],
        config:     SolverConfig = None,
        blocked_room_slots: dict[int, set] = None,
    ):
        self.instances = instances
        self.teachers  = teachers
        self.rooms     = rooms
        self.cfg       = config or SolverConfig()
        self.blocked_room_slots = blocked_room_slots or {}
        self.log_lines: list[str] = []

        self.model = cp_model.CpModel()
        self._v: dict = {}
        self._groups: dict = {}
        self._b_assigned: dict = {}
        self._b_on_day: dict  = {}

    def solve(self) -> DiagnosticResult:
        # ADD THIS BLOCK
        for t_id, teacher in self.teachers.items():
            sole = [i for i in self.instances if i.eligible_teachers == [t_id]]
            sole_load = sum(i.units_scaled for i in sole)
            logger.error(
                "Teacher %d: max=%d, sole_load=%d, subjects=%s",
                t_id, teacher.max_units_scaled, sole_load,
                [i.subject_id for i in sole]
            )
        # END BLOCK

        early_errors = self._validate_domains()
        if early_errors:
            self.log_lines = [f"[PRE-SOLVE] {e}" for e in early_errors]
            return DiagnosticResult(
                feasible=False, status="DATA_ERROR",
                violations=early_errors,
                suggestions=_suggest_for_violations(early_errors),
            )

        self._build_variables()
        self._build_shared_booleans()
        self._add_hard_constraints()
        self._add_soft_constraints()

        cp_solver = cp_model.CpSolver()
        cp_solver.parameters.max_time_in_seconds = self.cfg.time_limit_sec
        cp_solver.parameters.num_workers          = 8
        cp_solver.parameters.log_search_progress  = True

        log_buffer: list[str] = []
        cp_solver.log_callback = log_buffer.append

        status      = cp_solver.Solve(self.model)
        status_name = cp_solver.StatusName(status)

        log_buffer.insert(0,
            f"Instances: {len(self.instances)} | "
            f"Teachers: {len(self.teachers)} | "
            f"Rooms: {len(self.rooms)} | "
            f"SLOTS_PER_DAY: {self.cfg.slots_per_day}"
        )
        log_buffer.append(f"Status: {status_name}")
        log_buffer.append(f"Wall time: {cp_solver.WallTime():.2f}s")
        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            log_buffer.append(f"Objective: {cp_solver.ObjectiveValue()}")

        self.log_lines = log_buffer
        logger.info("Solver: %s (%.2f s)", status_name, cp_solver.WallTime())

        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return DiagnosticResult(
                feasible=True, status=status_name,
                schedule=self._extract_schedule(cp_solver),
            )
        return self._diagnose(status_name)

    # ── Validation ────────────────────────────────────────────────────────────

    def _validate_domains(self) -> list[str]:
        errors = []
        # DEBUG — log every teacher's load breakdown
        for t_id, teacher in self.teachers.items():
            sole_subjects = [i for i in self.instances if i.eligible_teachers == [t_id]]
            shared_subjects = [i for i in self.instances if t_id in i.eligible_teachers and len(i.eligible_teachers) > 1]
            logger.error(
                "TEACHER %d (%s): max_units_scaled=%d | "
                "sole=%d instances / %d scaled_units | "
                "shared=%d instances / %d scaled_units | "
                "sole_subjects=%s",
                t_id, teacher.name,
                teacher.max_units_scaled,
                len(sole_subjects), sum(i.units_scaled for i in sole_subjects),
                len(shared_subjects), sum(i.units_scaled for i in shared_subjects),
                [i.subject_id for i in sole_subjects],
            )

        cfg = self.cfg
        groups: dict[tuple, list[ClassInstance]] = defaultdict(list)
        for inst in self.instances:
            groups[(inst.section_id, inst.subject_group)].append(inst)
        self._groups = dict(groups)

        for (sec, grp), insts in groups.items():
            eligible = set(insts[0].eligible_teachers)
            for inst in insts[1:]:
                eligible &= set(inst.eligible_teachers)
            if not eligible:
                errors.append(
                    f"[HC 2.1/2.2] No single teacher covers ALL subjects in group "
                    f"'{grp}' (section {sec}): {[i.subject_id for i in insts]}."
                )

        for inst in self.instances:
            if not inst.eligible_teachers:
                errors.append(
                    f"[HC 2.2] Subject {inst.subject_id} (section {inst.section_id}) "
                    f"has NO teacher with expertise."
                )
            if not inst.suitable_rooms:
                errors.append(
                    f"[HC 2.7/2.8] Subject {inst.subject_id} (section {inst.section_id}, "
                    f"type={inst.required_room_type}, enrollment={inst.expected_enrollment}) "
                    f"has NO suitable room."
                )
            if inst.duration > cfg.slots_per_day:
                errors.append(
                    f"[CONFIG] Instance {inst.id}: duration {inst.duration} slots "
                    f"exceeds SLOTS_PER_DAY={cfg.slots_per_day}."
                )

        total_req = sum(i.units_scaled for i in self.instances)
        total_cap = sum(t.max_units_scaled for t in self.teachers.values())
        if total_req > total_cap:
            errors.append(
                f"[HC 2.4] Required {total_req/UNIT_SCALE:.1f} units exceed "
                f"capacity {total_cap/UNIT_SCALE:.1f}."
            )
        return errors

    # ── Variables ─────────────────────────────────────────────────────────────

    def _build_variables(self):
        v   = self._v
        m   = self.model
        cfg = self.cfg

        v["teacher"] = {}; v["day"] = {}; v["start"] = {}; v["room"] = {}
        v["abs_start"] = {}; v["abs_end"] = {}; v["interval"] = {}

        for inst in self.instances:
            i         = inst.id
            max_start = int(cfg.slots_per_day - inst.duration + 1)

            v["teacher"][i] = m.NewIntVarFromDomain(
                cp_model.Domain.FromValues(sorted(inst.eligible_teachers)), f"teacher_{i}")
            v["day"][i]     = m.NewIntVar(1, 6, f"day_{i}")
            v["start"][i]   = m.NewIntVar(1, max_start, f"start_{i}")
            v["room"][i]    = m.NewIntVarFromDomain(
                cp_model.Domain.FromValues(sorted(inst.suitable_rooms)), f"room_{i}")

            abs_s = m.NewIntVar(0, 6 * cfg.slots_per_day, f"abs_s_{i}")
            abs_e = m.NewIntVar(0, 6 * cfg.slots_per_day, f"abs_e_{i}")
            m.Add(abs_s == (v["day"][i] - 1) * cfg.slots_per_day + (v["start"][i] - 1))
            m.Add(abs_e == abs_s + inst.duration)
            v["abs_start"][i] = abs_s
            v["abs_end"][i]   = abs_e
            v["interval"][i]  = m.NewIntervalVar(abs_s, inst.duration, abs_e, f"iv_{i}")

        v["group_teacher"] = {}
        for (sec, grp), insts in self._groups.items():
            eligible = set(insts[0].eligible_teachers)
            for inst in insts[1:]:
                eligible &= set(inst.eligible_teachers)
            v["group_teacher"][(sec, grp)] = m.NewIntVarFromDomain(
                cp_model.Domain.FromValues(sorted(eligible)), f"gt_{sec}_{grp}")

        v["teacher_on_day"] = {t: {d: m.NewBoolVar(f"tod_{t}_{d}") for d in DAYS}
                               for t in self.teachers}
        sections = {i.section_id for i in self.instances}
        v["section_on_day"] = {sec: {d: m.NewBoolVar(f"sod_{sec}_{d}") for d in DAYS}
                               for sec in sections}

    def _build_shared_booleans(self):
        m = self.model; v = self._v
        for inst in self.instances:
            i = inst.id
            self._b_assigned[i] = {}
            for t_id in inst.eligible_teachers:
                b = m.NewBoolVar(f"asgn_{i}_{t_id}")
                m.Add(v["teacher"][i] == t_id).OnlyEnforceIf(b)
                m.Add(v["teacher"][i] != t_id).OnlyEnforceIf(b.Not())
                self._b_assigned[i][t_id] = b
            self._b_on_day[i] = {}
            for d in DAYS:
                b = m.NewBoolVar(f"od_{i}_{d}")
                m.Add(v["day"][i] == d).OnlyEnforceIf(b)
                m.Add(v["day"][i] != d).OnlyEnforceIf(b.Not())
                self._b_on_day[i][d] = b

    # ── Hard constraints ──────────────────────────────────────────────────────

    def _add_hard_constraints(self):
        m   = self.model
        v   = self._v
        cfg = self.cfg

        # HC 2.1/2.2
        for (sec, grp), insts in self._groups.items():
            gt = v["group_teacher"][(sec, grp)]
            for inst in insts:
                m.Add(v["teacher"][inst.id] == gt)

        # HC 2.3 — availability (30-min slots)
        for inst in self.instances:
            #if inst.modality == "Asynchronous":
            #    continue
            i         = inst.id
            max_start = cfg.slots_per_day - inst.duration + 1
            allowed   = []
            for t_id in inst.eligible_teachers:
                avail = self.teachers[t_id].available_slots
                for d in DAYS:
                    for s in range(1, max_start + 1):
                        if all((d, s + k) in avail for k in range(inst.duration)):
                            allowed.append((t_id, d, s))
            if not allowed:
                #logger.warning("Instance %d has NO valid slot.", i)
                logger.error("Instance %d: no valid teacher/day/start – model will be INFEASIBLE.", i)
                m.AddAllowedAssignments([v["teacher"][i], v["day"][i], v["start"][i]], [])
            else:
                m.AddAllowedAssignments([v["teacher"][i], v["day"][i], v["start"][i]], allowed)

        # HC 2.4 — workload
        for t_id, teacher in self.teachers.items():
            load = [self._b_assigned[inst.id][t_id] * inst.units_scaled
                    for inst in self.instances
                    if t_id in self._b_assigned.get(inst.id, {})]
            if load:
                m.Add(sum(load) <= teacher.max_units_scaled)

        # HC 2.5 — teacher no double-booking
        for t_id in self.teachers:
            opt_ivs = []
            for inst in self.instances:
                i = inst.id
                if t_id not in self._b_assigned.get(i, {}):
                    continue
                b = self._b_assigned[i][t_id]
                opt_ivs.append(m.NewOptionalIntervalVar(
                    v["abs_start"][i], inst.duration, v["abs_end"][i],
                    b, f"tiv_{i}_{t_id}"))
            if opt_ivs:
                m.AddNoOverlap(opt_ivs)

        # HC 2.6 — max days teacher (commented out, kept for future)
        # for t_id in self.teachers:
        #     m.Add(sum(v["teacher_on_day"][t_id][d] for d in DAYS) <= cfg.max_days_teacher)

        # HC 2.7 — async → virtual room
        for inst in self.instances:
            if inst.modality == "Asynchronous":
                m.Add(v["room"][inst.id] == VIRTUAL_ROOM_ID)

        # HC 2.10 — room no-overlap (within this course)
        for r_id in [r for r in self.rooms if r != VIRTUAL_ROOM_ID]:
            opt_ivs = []
            for inst in self.instances:
                i = inst.id
                if r_id not in inst.suitable_rooms:
                    continue
                b_room = m.NewBoolVar(f"riv_{i}_{r_id}")
                m.Add(v["room"][i] == r_id).OnlyEnforceIf(b_room)
                m.Add(v["room"][i] != r_id).OnlyEnforceIf(b_room.Not())
                opt_ivs.append(m.NewOptionalIntervalVar(
                    v["abs_start"][i], inst.duration, v["abs_end"][i],
                    b_room, f"riv_{i}_{r_id}"))
            if opt_ivs:
                m.AddNoOverlap(opt_ivs)

        # HC 2.10b — block rooms already occupied by OTHER courses
        for inst in self.instances:
            if inst.modality == "Asynchronous":
                continue
            i = inst.id
            for r_id, blocked_periods in self.blocked_room_slots.items():
                if r_id not in inst.suitable_rooms:
                    continue
                # Group blocked periods by day for efficiency
                by_day: dict[int, list[int]] = defaultdict(list)
                for (bd, bp) in blocked_periods:
                    by_day[bd].append(bp)

                for bd, periods in by_day.items():
                    b_room = m.NewBoolVar(f"blkr_{i}_{r_id}_{bd}")
                    b_day  = m.NewBoolVar(f"blkd_{i}_{r_id}_{bd}")
                    m.Add(v["room"][i] == r_id).OnlyEnforceIf(b_room)
                    m.Add(v["room"][i] != r_id).OnlyEnforceIf(b_room.Not())
                    m.Add(v["day"][i] == bd).OnlyEnforceIf(b_day)
                    m.Add(v["day"][i] != bd).OnlyEnforceIf(b_day.Not())

                    b_both = m.NewBoolVar(f"blkboth_{i}_{r_id}_{bd}")
                    m.AddBoolAnd([b_room, b_day]).OnlyEnforceIf(b_both)
                    m.AddBoolOr([b_room.Not(), b_day.Not()]).OnlyEnforceIf(b_both.Not())

                    # Collect all start periods that would cause overlap with any blocked period
                    forbidden_starts: set[int] = set()
                    for bp in periods:
                        lo = max(1, bp - inst.duration + 1)
                        hi = min(self.cfg.slots_per_day - inst.duration + 1, bp)
                        for fs in range(lo, hi + 1):
                            forbidden_starts.add(fs)

                    for fs in forbidden_starts:
                        m.Add(v["start"][i] != fs).OnlyEnforceIf(b_both)

        # HC 2.11 — section no double-booking
        sec_ivs: dict[int, list] = defaultdict(list)
        for inst in self.instances:
            sec_ivs[inst.section_id].append(v["interval"][inst.id])
        for ivs in sec_ivs.values():
            m.AddNoOverlap(ivs)

        # HC 2.12 — max days per section
        sections = {i.section_id for i in self.instances}
        for sec in sections:
            for d in DAYS:
                for inst in [x for x in self.instances if x.section_id == sec]:
                    m.AddImplication(self._b_on_day[inst.id][d], v["section_on_day"][sec][d])
            m.Add(sum(v["section_on_day"][sec][d] for d in DAYS) <= cfg.max_days_section)

    # ── Soft constraints ──────────────────────────────────────────────────────

    def _add_soft_constraints(self):
        m        = self.model
        v        = self._v
        cfg      = self.cfg
        penalties = []

        # SC 3.1 — minimise teacher-days
        penalties.append(cfg.w_teacher_days * sum(
            v["teacher_on_day"][t][d] for t in self.teachers for d in DAYS))

        # SC 3.2 — load balance
        total_units = sum(i.units_scaled for i in self.instances)
        avg_scaled  = total_units // max(len(self.teachers), 1)
        for t_id in self.teachers:
            load_expr = sum(
                self._b_assigned[inst.id][t_id] * inst.units_scaled
                for inst in self.instances
                if t_id in self._b_assigned.get(inst.id, {}))
            over  = m.NewIntVar(0, total_units, f"over_{t_id}")
            under = m.NewIntVar(0, total_units, f"under_{t_id}")
            m.Add(over  >= load_expr - avg_scaled)
            m.Add(under >= avg_scaled - load_expr)
            penalties.append(cfg.w_load_balance * (over + under))

        # SC 3.3 — penalise late slots
        for inst in self.instances:
            late = m.NewIntVar(0, cfg.slots_per_day, f"late_{inst.id}")
            m.Add(late >= v["start"][inst.id] + inst.duration - 1 - (cfg.late_slot_start - 1))
            m.Add(late >= 0)
            penalties.append(cfg.w_late_slots * late)

        # SC 3.4 — room compactness
        for t_id in self.teachers:
            for r_id in [r for r in self.rooms if r != VIRTUAL_ROOM_ID]:
                uses_room  = m.NewBoolVar(f"uses_{t_id}_{r_id}")
                room_bools = []
                for inst in self.instances:
                    i = inst.id
                    if t_id not in self._b_assigned.get(i, {}) or r_id not in inst.suitable_rooms:
                        continue
                    b_room = m.NewBoolVar(f"rc_{i}_{t_id}_{r_id}")
                    b_asgn = self._b_assigned[i][t_id]
                    b_r    = m.NewBoolVar(f"rm_{i}_{r_id}")
                    m.Add(v["room"][i] == r_id).OnlyEnforceIf(b_r)
                    m.Add(v["room"][i] != r_id).OnlyEnforceIf(b_r.Not())
                    m.AddBoolAnd([b_asgn, b_r]).OnlyEnforceIf(b_room)
                    m.AddBoolOr([b_asgn.Not(), b_r.Not()]).OnlyEnforceIf(b_room.Not())
                    room_bools.append(b_room)
                if room_bools:
                    m.AddMaxEquality(uses_room, room_bools)
                    penalties.append(cfg.w_room_compact * uses_room)

        # SC 3.5 — gap minimisation
        for t_id in self.teachers:
            for d in DAYS:
                t_insts = [inst for inst in self.instances
                           if t_id in self._b_assigned.get(inst.id, {})]
                if len(t_insts) < 2:
                    continue
                actives = []
                for k, inst in enumerate(t_insts):
                    act = m.NewBoolVar(f"act_{inst.id}_{t_id}_{d}")
                    m.AddBoolAnd([self._b_assigned[inst.id][t_id], self._b_on_day[inst.id][d]]).OnlyEnforceIf(act)
                    m.AddBoolOr([self._b_assigned[inst.id][t_id].Not(), self._b_on_day[inst.id][d].Not()]).OnlyEnforceIf(act.Not())
                    actives.append(act)
                base  = (d - 1) * cfg.slots_per_day
                min_s = m.NewIntVar(base, base + cfg.slots_per_day, f"mins_{t_id}_{d}")
                max_e = m.NewIntVar(base, base + cfg.slots_per_day, f"maxe_{t_id}_{d}")
                BIG   = 6 * cfg.slots_per_day
                for k, inst in enumerate(t_insts):
                    m.Add(min_s <= v["abs_start"][inst.id] + BIG * (1 - actives[k]))
                    m.Add(max_e >= v["abs_end"][inst.id]   - BIG * (1 - actives[k]))
                gap = m.NewIntVar(0, cfg.slots_per_day, f"gap_{t_id}_{d}")
                m.Add(gap >= max_e - min_s - sum(inst.duration for inst in t_insts))
                m.Add(gap >= 0)
                penalties.append(cfg.w_gaps * gap)

        # ── SC NEW A: Campus grouping ─────────────────────────────────────────
        # Pack F2F/HyperFlex classes into as few days as possible per section.
        # Penalise each on-campus day beyond campus_days_target.
        sections = {i.section_id for i in self.instances}
        for sec in sections:
            oncampus_insts = [i for i in self.instances
                              if i.section_id == sec and i.is_oncampus]
            if not oncampus_insts:
                continue
            campus_day_vars = {d: m.NewBoolVar(f"campus_day_{sec}_{d}") for d in DAYS}
            for d in DAYS:
                for inst in oncampus_insts:
                    # campus_day[d] must be 1 if any on-campus inst is on day d
                    m.AddImplication(self._b_on_day[inst.id][d], campus_day_vars[d])
            total_campus_days = sum(campus_day_vars[d] for d in DAYS)
            # Soft: penalise each day beyond campus_days_target
            excess = m.NewIntVar(0, 6, f"campus_excess_{sec}")
            m.Add(excess >= total_campus_days - cfg.campus_days_target)
            m.Add(excess >= 0)
            penalties.append(cfg.w_campus_grouping * excess)

        # ── SC NEW B: Max classes per day per section (soft) ─────────────────
        # Penalise sections that have more than max_classes_per_day instances
        # on any single day.
        for sec in sections:
            sec_insts = [i for i in self.instances if i.section_id == sec]
            for d in DAYS:
                # Count how many instances are on this day for this section
                # Use sum of b_on_day booleans → penalise if > max_classes_per_day
                count_on_day = sum(self._b_on_day[inst.id][d] for inst in sec_insts)
                over = m.NewIntVar(0, len(sec_insts), f"cls_over_{sec}_{d}")
                m.Add(over >= count_on_day - cfg.max_classes_per_day)
                m.Add(over >= 0)
                penalties.append(cfg.w_campus_grouping * over)

        # SC: Penalise async slots scheduled between on-campus slots on the same day
        for sec in sections:
            async_insts    = [i for i in self.instances if i.section_id == sec and not i.is_oncampus]
            oncampus_insts = [i for i in self.instances if i.section_id == sec and i.is_oncampus]
            if not async_insts or not oncampus_insts:
                continue

            for d in DAYS:
                for async_inst in async_insts:
                    async_on_d = self._b_on_day[async_inst.id][d]

                    for oc_before in oncampus_insts:
                        for oc_after in oncampus_insts:
                            if oc_before.id == oc_after.id:
                                continue

                            oc_before_on_d = self._b_on_day[oc_before.id][d]
                            oc_after_on_d  = self._b_on_day[oc_after.id][d]

                            # async start is after oc_before start AND before oc_after start
                            b_before = m.NewBoolVar(f"intra_before_{async_inst.id}_{oc_before.id}_{d}")
                            b_after  = m.NewBoolVar(f"intra_after_{async_inst.id}_{oc_after.id}_{d}")

                            m.Add(v["start"][async_inst.id] > v["start"][oc_before.id]).OnlyEnforceIf(b_before)
                            m.Add(v["start"][async_inst.id] <= v["start"][oc_before.id]).OnlyEnforceIf(b_before.Not())

                            m.Add(v["start"][async_inst.id] < v["start"][oc_after.id]).OnlyEnforceIf(b_after)
                            m.Add(v["start"][async_inst.id] >= v["start"][oc_after.id]).OnlyEnforceIf(b_after.Not())

                            sandwich = m.NewBoolVar(f"intra_sandwich_{async_inst.id}_{oc_before.id}_{oc_after.id}_{d}")
                            m.AddBoolAnd([async_on_d, oc_before_on_d, oc_after_on_d, b_before, b_after]).OnlyEnforceIf(sandwich)
                            m.AddBoolOr([async_on_d.Not(), oc_before_on_d.Not(), oc_after_on_d.Not(), b_before.Not(), b_after.Not()]).OnlyEnforceIf(sandwich.Not())

                            penalties.append(cfg.w_campus_grouping * sandwich)

        m.Minimize(sum(penalties))

    # ── Extract schedule ──────────────────────────────────────────────────────

    def _extract_schedule(self, solver: cp_model.CpSolver) -> list[ScheduledClass]:
        v = self._v
        return [
            ScheduledClass(
                instance_id  = inst.id,
                subject_id   = inst.subject_id,
                section_id   = inst.section_id,
                teacher_id   = solver.Value(v["teacher"][inst.id]),
                room_id      = solver.Value(v["room"][inst.id]),
                day          = solver.Value(v["day"][inst.id]),
                start_period = solver.Value(v["start"][inst.id]),
                duration     = inst.duration,   # in 30-min slots
            )
            for inst in self.instances
        ]

    # ── Diagnostics (unchanged structure, updated slot references) ────────────

    def _diagnose(self, status_name: str) -> DiagnosticResult:
        violations, suggestions = [], []

        for msg in self._find_availability_gaps():
            violations.append(f"[HC 2.3] {msg}")
        if any("HC 2.3" in v for v in violations):
            suggestions.append("Expand teacher availability windows.")

        for msg in self._find_overloaded_teachers():
            violations.append(f"[HC 2.4] {msg}")
        if any("HC 2.4" in v for v in violations):
            suggestions.append(
                "Go to Teachers → edit the flagged teacher and raise their "
                "max_weekly_units, or assign another teacher as expert for "
                "the listed subjects under Teacher Expertise."
            )

        for msg in self._find_room_shortages():
            violations.append(f"[HC 2.7/2.8] {msg}")
        if any("HC 2.7/2.8" in v for v in violations):
            suggestions.append("Add a suitable room or reduce enrollment.")

        if self._solve_without_max_days():
            violations.append(
                "[HC 2.12] The 4-day section limit is causing infeasibility. "
                "Some sections have too many subjects to fit in 4 days."
            )
            suggestions.append(
                "Raise MAX_DAYS_SECTION in solver settings (Admin → Solver Settings)."
            )

        if self._solve_without_workload():
            violations.append(
                "[HC 2.4] Workload cap is causing infeasibility — "
                "at least one teacher must exceed their unit limit to make the schedule work."
            )
            suggestions.append(
                "Raise max_weekly_units for overloaded teachers or distribute "
                "subjects across more teachers."
            )

        if self._solve_without_room_constraints():
            violations.append(
                "[HC 2.10] Room shortage is causing infeasibility — "
                "not enough rooms of the required type to fit all classes."
            )
            suggestions.append("Add more rooms or change room type assignments.")

        if not violations:
            violations.append(
                f"Schedule is over-constrained (status: {status_name}). "
                f"No single constraint was identified as the sole cause."
            )
            suggestions.append(
                "Try relaxing: section day limits, teacher availability, "
                "or subject grouping rules."
            )

        return DiagnosticResult(
            feasible=False, status=status_name,
            violations=violations, suggestions=suggestions,
        )

    def _find_availability_gaps(self) -> list[str]:
        cfg  = self.cfg
        msgs = []
        for inst in self.instances:
            if inst.modality == "Asynchronous":
                continue
            max_start = cfg.slots_per_day - inst.duration + 1
            has_slot  = False
            for t_id in inst.eligible_teachers:
                avail = self.teachers[t_id].available_slots
                for d in DAYS:
                    for s in range(1, max_start + 1):
                        if all((d, s + k) in avail for k in range(inst.duration)):
                            has_slot = True
                            break
                    if has_slot: break
                if has_slot: break
            if not has_slot:
                msgs.append(
                    f"Subject {inst.subject_id} (section {inst.section_id}, "
                    f"duration={inst.duration} slots) has no valid slot.")
        return msgs

    def _find_overloaded_teachers(self) -> list[str]:
        msgs = []
        for t_id, teacher in self.teachers.items():
            sole_insts = [i for i in self.instances if i.eligible_teachers == [t_id]]
            sole_load  = sum(i.units_scaled for i in sole_insts)

            # Case 1: sole load alone already exceeds cap
            if sole_load > teacher.max_units_scaled:
                msgs.append(
                    f"Teacher {teacher.name} is the sole expert for "
                    f"{sole_load / UNIT_SCALE:.1f} units (subjects: "
                    f"{sorted(set(i.subject_id for i in sole_insts))}), "
                    f"but their cap is {teacher.max_units_scaled / UNIT_SCALE:.1f} units. "
                    f"Raise max_weekly_units or add another teacher with expertise in these subjects."
                )

            # Case 2: sole load leaves no room for required shared subjects
            elif sole_insts:
                remaining_cap = teacher.max_units_scaled - sole_load
                shared_insts  = [i for i in self.instances
                                if t_id in i.eligible_teachers
                                and len(i.eligible_teachers) == 1
                                and i not in sole_insts]
                # Warn if sole load consumes >80% of cap
                pct = sole_load / teacher.max_units_scaled * 100
                if pct > 80:
                    msgs.append(
                        f"Teacher {teacher.name} sole-expert load is "
                        f"{sole_load / UNIT_SCALE:.1f}/{teacher.max_units_scaled / UNIT_SCALE:.1f} units "
                        f"({pct:.0f}% of cap, subjects: "
                        f"{sorted(set(i.subject_id for i in sole_insts))}). "
                        f"Only {remaining_cap / UNIT_SCALE:.1f} units of headroom remain — "
                        f"raise max_weekly_units or share expertise with another teacher."
                    )
        return msgs

    def _find_room_shortages(self) -> list[str]:
        cfg    = self.cfg
        demand: dict[str, int] = defaultdict(int)
        supply: dict[str, int] = defaultdict(int)
        for inst in self.instances:
            if inst.modality != "Asynchronous":
                demand[inst.required_room_type] += inst.duration
        week_slots = len(DAYS) * cfg.slots_per_day
        for room in self.rooms.values():
            if room.id != VIRTUAL_ROOM_ID:
                supply[room.type] += week_slots
        return [
            f"Room '{rtype}': demand={dem} slots, supply={supply.get(rtype,0)} slots."
            for rtype, dem in demand.items()
            if dem > supply.get(rtype, 0)
        ]

    def _solve_without_max_days(self) -> bool:
        return self._relaxed_feasibility(relax_max_days=True)

    def _solve_without_workload(self) -> bool:
        return self._relaxed_feasibility(relax_workload=True)

    def _solve_without_room_constraints(self) -> bool:
        return self._relaxed_feasibility(relax_rooms=True)

    def _relaxed_feasibility(self, relax_max_days=False,
                              relax_workload=False, relax_rooms=False,
                              time_limit=20) -> bool:
        r = RoomSyncSolver(self.instances, self.teachers, self.rooms,
                           SolverConfig(**vars(self.cfg)))
        r.cfg.time_limit_sec = time_limit
        r._groups = self._groups
        r._build_variables()
        r._build_shared_booleans()
        m = r.model; v = r._v
        for (sec, grp), insts in r._groups.items():
            gt = v["group_teacher"][(sec, grp)]
            for inst in insts:
                m.Add(v["teacher"][inst.id] == gt)
        for inst in r.instances:
            if inst.modality == "Asynchronous":
                m.Add(v["room"][inst.id] == VIRTUAL_ROOM_ID)
                continue
            i         = inst.id
            max_start = r.cfg.slots_per_day - inst.duration + 1
            allowed   = []
            for t_id in inst.eligible_teachers:
                avail = r.teachers[t_id].available_slots
                for d in DAYS:
                    for s in range(1, max_start + 1):
                        if all((d, s + k) in avail for k in range(inst.duration)):
                            allowed.append((t_id, d, s))
            if allowed:
                m.AddAllowedAssignments([v["teacher"][i], v["day"][i], v["start"][i]], allowed)
        for t_id in r.teachers:
            opt_ivs = [
                m.NewOptionalIntervalVar(v["abs_start"][inst.id], inst.duration,
                                         v["abs_end"][inst.id],
                                         r._b_assigned[inst.id][t_id], f"rtiv_{inst.id}_{t_id}")
                for inst in r.instances
                if t_id in r._b_assigned.get(inst.id, {})
            ]
            if opt_ivs: m.AddNoOverlap(opt_ivs)
        sec_ivs: dict[int, list] = defaultdict(list)
        for inst in r.instances:
            sec_ivs[inst.section_id].append(v["interval"][inst.id])
        for ivs in sec_ivs.values():
            m.AddNoOverlap(ivs)
        if not relax_workload:
            for t_id, teacher in r.teachers.items():
                load = [r._b_assigned[inst.id][t_id] * inst.units_scaled
                        for inst in r.instances if t_id in r._b_assigned.get(inst.id, {})]
                if load: m.Add(sum(load) <= teacher.max_units_scaled)
        if not relax_max_days:
            sections = {i.section_id for i in r.instances}
            for sec in sections:
                m.Add(sum(v["section_on_day"][sec][d] for d in DAYS) <= r.cfg.max_days_section)
        if not relax_rooms:
            for r_id in [x for x in r.rooms if x != VIRTUAL_ROOM_ID]:
                opt_ivs = []
                for inst in r.instances:
                    if r_id not in inst.suitable_rooms: continue
                    b_r = m.NewBoolVar(f"rr_{inst.id}_{r_id}")
                    m.Add(v["room"][inst.id] == r_id).OnlyEnforceIf(b_r)
                    m.Add(v["room"][inst.id] != r_id).OnlyEnforceIf(b_r.Not())
                    opt_ivs.append(m.NewOptionalIntervalVar(
                        v["abs_start"][inst.id], inst.duration, v["abs_end"][inst.id],
                        b_r, f"rriv_{inst.id}_{r_id}"))
                if opt_ivs: m.AddNoOverlap(opt_ivs)
        s = cp_model.CpSolver()
        s.parameters.max_time_in_seconds = time_limit
        return s.Solve(m) in (cp_model.OPTIMAL, cp_model.FEASIBLE)


# ── Suggest for violations ────────────────────────────────────────────────────

def _suggest_for_violations(violations: list[str]) -> list[str]:
    suggestions = []
    for v in violations:
        if "HC 2.1/2.2" in v:
            suggestions.append("Add teacher_expertise covering all subjects in the group.")
        elif "HC 2.7/2.8" in v:
            suggestions.append("Add a suitable room or reduce enrollment.")
        elif "HC 2.4" in v:
            suggestions.append("Raise max_weekly_units or add teachers.")
        elif "HC 2.2" in v:
            suggestions.append("Add teacher_expertise for the subject.")
        elif "CONFIG" in v:
            suggestions.append("Check SLOTS_PER_DAY in solver settings.")
    return suggestions


# ── DB Loader ─────────────────────────────────────────────────────────────────

def load_solver_config(db) -> SolverConfig:
    """Load solver settings from DB. Returns defaults if not found."""
    from models import SolverSettings
    row = db.query(SolverSettings).filter(SolverSettings.id == 1).first()
    if not row:
        return SolverConfig()
    return SolverConfig(
        slots_per_day       = row.slots_per_day,
        max_days_section    = row.max_days_section,
        max_days_teacher    = row.max_days_teacher,
        late_slot_start     = row.late_slot_start,
        time_limit_sec      = row.time_limit_sec,
        w_teacher_days      = row.w_teacher_days,
        w_load_balance      = row.w_load_balance,
        w_late_slots        = row.w_late_slots,
        w_room_compact      = row.w_room_compact,
        w_gaps              = row.w_gaps,
        w_campus_grouping   = row.w_campus_grouping,
        max_classes_per_day = row.max_classes_per_day,
        campus_days_target  = row.campus_days_target,
    )


def load_from_db(db, semester: str, academic_year: str, exclude_course_id: int = None):
    from sqlalchemy import or_
    from models import (Sections, Subjects, Teachers, TeacherExpertise,
                        TeacherAvailability, Rooms, Timeslots,
                        Schedule as ScheduleModel, ClassInstances,
                        CourseSubject)
    import math

    cfg = load_solver_config(db)

    # ── Timeslots → period map ─────────────────────────────────────────────
    # Sort by day then start_time, assign sequential 1-based periods per day.
    # Derives slots_per_day from actual DB data — no hardcoding needed.
    all_ts = sorted(
        db.query(Timeslots).all(),
        key=lambda x: (
            x.day_of_week,
            x.start_time.seconds if hasattr(x.start_time, 'seconds')
            else int(str(x.start_time).split(':')[0]) * 3600 + int(str(x.start_time).split(':')[1]) * 60
        )
    )

    timeslot_map: dict[int, tuple[int, int]] = {}          # ts_id → (day, period)
    reverse_timeslot_map: dict[tuple[int, int], int] = {}  # (day, period) → ts_id
    day_period_counter: dict[int, int] = {}

    for ts in all_ts:
        day = ts.day_of_week
        st  = ts.start_time
        if hasattr(st, 'seconds'):
            total_min = st.seconds // 60
        else:
            parts = str(st).split(":")
            total_min = int(parts[0]) * 60 + int(parts[1])

        day_period_counter[day] = day_period_counter.get(day, 0) + 1
        period = day_period_counter[day]

        timeslot_map[ts.id] = (day, period)
        reverse_timeslot_map[(day, period)] = ts.id

    # Derive slots_per_day from actual timeslot data — overrides DB setting
    slots_per_day_actual = max(day_period_counter.values()) if day_period_counter else 27
    cfg.slots_per_day = slots_per_day_actual
    logger.info("slots_per_day derived from timeslots table: %d", slots_per_day_actual)

    # ── Rooms ──────────────────────────────────────────────────────────────
    rooms: dict[int, Room] = {}
    for r in db.query(Rooms).all():
        rooms[r.id] = Room(id=r.id, name=r.name, type=r.type, capacity=r.capacity)

    # ── Block slots from OTHER courses already scheduled this semester ─────
    blocked_q = (
        db.query(
            ScheduleModel.teacher_id,
            ScheduleModel.room_id,
            ScheduleModel.timeslot_id,
        )
        .join(ClassInstances, ScheduleModel.class_instance_id == ClassInstances.id)
        .join(Sections, ClassInstances.section_id == Sections.id)
        .filter(
            ScheduleModel.semester      == semester,
            ScheduleModel.academic_year == academic_year,
        )
    )
    if exclude_course_id is not None:
        blocked_q = blocked_q.filter(Sections.course_id != exclude_course_id)

    blocked_teacher: dict[int, set] = defaultdict(set)
    blocked_room:    dict[int, set] = defaultdict(set)

    for row in blocked_q.all():
        if row.timeslot_id not in timeslot_map:
            continue
        d, p = timeslot_map[row.timeslot_id]
        if row.teacher_id:
            blocked_teacher[row.teacher_id].add((d, p))
        if row.room_id:
            blocked_room[row.room_id].add((d, p))

    # ── Availability ───────────────────────────────────────────────────────
    avail_map: dict[int, set] = defaultdict(set)
    for av in db.query(TeacherAvailability).all():
        if av.timeslot_id in timeslot_map:
            avail_map[av.teacher_id].add(timeslot_map[av.timeslot_id])

    # ── Teachers (active only, minus blocked slots) ────────────────────────
    teachers: dict[int, Teacher] = {}
    for t in db.query(Teachers).filter(Teachers.is_active == 1).all():
        available = avail_map[t.id] - blocked_teacher.get(t.id, set())
        teachers[t.id] = Teacher(
            id               = t.id,
            name             = t.name,
            max_units_scaled = round(float(t.max_weekly_units) * UNIT_SCALE),
            available_slots  = available,
        )

    # ── Expertise (active teachers only) ──────────────────────────────────
    active_teacher_ids = set(teachers.keys())
    expertise_map: dict[int, set] = defaultdict(set)
    for exp in db.query(TeacherExpertise).all():
        if exp.teacher_id in active_teacher_ids:
            expertise_map[exp.teacher_id].add(exp.subject_id)

    # ── Subject group helper ───────────────────────────────────────────────
    def _group_code(code: str) -> str:
        c = code.upper()
        if c.endswith("LB"): return c[:-2]
        if c.endswith("L") and len(c) > 1: return c[:-1]
        return c

    # ── Class Instances ────────────────────────────────────────────────────

    instances: list[ClassInstance] = []
    inst_id = 0

    sections = (
        db.query(Sections)
        .filter(Sections.semester == semester, Sections.academic_year == academic_year)
        .all()
    )

    for section in sections:
        # Query subjects via course_subjects junction OR shared (course_id is null)
        course_subject_ids = (
            db.query(CourseSubject.subject_id)
            .filter(CourseSubject.course_id == section.course_id)
            .subquery()
        )
        subjects = (
            db.query(Subjects)
            .filter(
                Subjects.year_level == (section.year_level or 1),
                Subjects.id.in_(course_subject_ids),
            )
            .all()
        )

        for subj in subjects:
            modality       = subj.modality
            room_type      = subj.type
            enrollment     = subj.expected_enrollment
            if not subj.hours:
                raise ValueError(
                    f"Subject {subj.code} (id={subj.id}) has no hours set. "
                    f"Set hours in the subjects table before generating a schedule."
                )
            # we need to support future .5 or 1.5 ot 2.5 hours subject, hence float
            hours          = float(subj.hours)
            duration_slots = round(hours * 2)
            units_scaled   = round(float(subj.units) * UNIT_SCALE)
            # group          = _group_code(subj.code)
            group = subj.subject_group
            is_oncampus    = modality in ("F2F", "HyperFlex")

            suitable_rooms = (
                [VIRTUAL_ROOM_ID] if modality == "Asynchronous" else
                [r.id for r in rooms.values()
                 if r.type == room_type
                 and r.capacity >= enrollment
                 and r.id != VIRTUAL_ROOM_ID]
            )

            eligible_teachers = [
                t_id for t_id, exp_set in expertise_map.items()
                if subj.id in exp_set and t_id in teachers
            ]

            instances.append(ClassInstance(
                id                  = inst_id,
                subject_id          = subj.id,
                section_id          = section.id,
                course_id           = section.course_id,
                subject_group       = group,
                duration            = duration_slots,
                units_scaled        = units_scaled,
                modality            = modality,
                required_room_type  = room_type,
                expected_enrollment = enrollment,
                suitable_rooms      = suitable_rooms,
                eligible_teachers   = eligible_teachers,
                is_oncampus         = is_oncampus,
            ))
            inst_id += 1

    logger.info(
        "Loaded %d instances, %d teachers, %d rooms | slots_per_day=%d",
        len(instances), len(teachers), len(rooms), cfg.slots_per_day
    )
    return instances, teachers, rooms, cfg, reverse_timeslot_map, blocked_room