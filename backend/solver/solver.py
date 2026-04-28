#!/usr/bin/env python3
"""
roomsync - OR-Tools CP-SAT Scheduler (Optimized Version)

Uses 3 IntVars per instance instead of 4D tensor to avoid variable explosion.

Constraints enforced (hard):
1. Teacher expertise - teacher must be in teacher_expertise for the subject
2. Teacher availability - (teacher, timeslot) must exist in teacher_availability
3. Teacher max weekly units - sum of subject units per teacher <= max_units
4. Room capacity - room capacity >= subject's capacity_needed
5. Room type - room type (lecture/lab) matches subject type
6. Room equipment - room equipment superset of subject's required equipment
7. No double-booking - each (room, timeslot) and each (teacher, timeslot) used at most once
8. Same teacher for LEC+LAB - all instances of same subject_group and section have identical teacher
9. <=4 distinct weekdays per section - each section's assigned timeslots span at most 4 different days

Objective: Minimise total wasted room capacity = sum(room.capacity - subject.capacity_needed)
"""

import argparse
import json
import sys
from typing import Any

try:
    from ortools.sat.python import cp_model
except ImportError:
    print(json.dumps({"status": "INFEASIBLE", "error": "ortools not installed"}))
    sys.exit(1)


class SchedulerSolver:
    """CP-SAT solver for room scheduling - optimized with 3 IntVars per instance."""

    def __init__(self, data: dict[str, Any]):
        self.data = data
        self.model = cp_model.CpModel()

        # 3 IntVars per instance (instead of 4D tensor)
        self.teacher_var = {}  # instance_id -> IntVar
        self.room_var = {}     # instance_id -> IntVar
        self.slot_var = {}     # instance_id -> IntVar

        # Lookup caches
        self._subject_units_cache = {}
        self._timeslot_day_cache = {}

    def solve(self) -> dict[str, Any]:
        """Solve the scheduling problem."""
        self._create_variables()
        self._add_constraints()
        self._set_objective()

        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = 300  # 5 minutes
        solver.parameters.num_workers = 4

        status = solver.solve(self.model)
        
        print(f'Solver status: {status}')
        
        if status == cp_model.OPTIMAL or status == cp_model.FEASIBLE:
            return self._extract_solution(solver)
        else:
            return {"status": "INFEASIBLE"}

    def _create_variables(self):
        """Create 3 IntVars per instance."""
        instances = self.data['class_instances']
        teachers = self.data['teachers']
        rooms = self.data['rooms']
        timeslots = self.data['timeslots']

        for inst in instances:
            iid = inst['id']

            # Domain: compatible teachers (expertise-based)
            teacher_ids = [
                t['id'] for t in teachers
                if inst['subject_id'] in t.get('expertise', [])
            ]
            if not teacher_ids:
                raise ValueError(f"No compatible teacher for instance {iid}")
            print(f'Instance {iid}: {len(teacher_ids)} compatible teachers')


            self.teacher_var[iid] = self.model.NewIntVarFromDomain(
                cp_model.Domain.FromValues(teacher_ids),
                f'teacher_{iid}'
            )

            # Domain: compatible rooms (capacity, type, equipment)
            room_ids = [r['id'] for r in rooms if self._room_compatible(inst, r)]
            if not room_ids:
                print(inst)
                raise ValueError(f"No compatible room for instance {iid}")
            print(f'Instance {iid}: {len(room_ids)} compatible rooms')

            self.room_var[iid] = self.model.NewIntVarFromDomain(
                cp_model.Domain.FromValues(room_ids),
                f'room_{iid}'
            )

            # Domain: all timeslots (availability enforced via constraint)
            slot_ids = [s['id'] for s in timeslots]
            self.slot_var[iid] = self.model.NewIntVarFromDomain(
                cp_model.Domain.FromValues(slot_ids),
                f'slot_{iid}'
            )

    def _add_constraints(self):
        """Add all hard constraints."""
        self._add_teacher_availability()
        self._add_room_double_booking()
        self._add_teacher_double_booking()
        self._add_teacher_load()
        self._add_same_teacher_group()
        self._add_max_days_per_section()

    def _add_teacher_availability(self):
        """Constraint 2: Teacher must be available for chosen timeslot."""
        teachers = self.data['teachers']
        timeslots = self.data['timeslots']

        # Build allowed (teacher_id, slot_id) pairs
        allowed_pairs = []
        for t in teachers:
            tid = t['id']
            available = set(t.get('available_slots', []))
            for s in timeslots:
                if s['id'] in available:
                    allowed_pairs.append((tid, s['id']))

        for iid in self.teacher_var:
            self.model.AddAllowedAssignments(
                [self.teacher_var[iid], self.slot_var[iid]],
                allowed_pairs
            )

    def _add_room_double_booking(self):
        """Constraint 7a: Each (room, timeslot) used at most once."""
        rooms_list = self.data['rooms']
        timeslots_list = self.data['timeslots']

        # For each room-slot pair, at most one instance can use it
        for room in rooms_list:
            for slot in timeslots_list:
                rid = room['id']
                sid = slot['id']
                
                # Create indicator variables for each instance
                indicators = []
                for iid in self.room_var:
                    # indicator = 1 if this instance uses (rid, sid)
                    ind = self.model.NewBoolVar(f'room_use_{rid}_{sid}_{iid}')
                    
                    # If room_var == rid AND slot_var == sid, then ind must be 1
                    self.model.Add(self.room_var[iid] == rid).OnlyEnforceIf(ind)
                    self.model.Add(self.slot_var[iid] == sid).OnlyEnforceIf(ind)
                    
                    indicators.append(ind)
                
                if indicators:
                    self.model.Add(sum(indicators) <= 1)

    def _add_teacher_double_booking(self):
        """Constraint 7b: Each (teacher, timeslot) used at most once."""
        teachers_list = self.data['teachers']
        timeslots_list = self.data['timeslots']

        # For each teacher-slot pair, at most one instance can use it
        for teacher in teachers_list:
            for slot in timeslots_list:
                tid = teacher['id']
                sid = slot['id']
                
                # Create indicator variables for each instance
                indicators = []
                for iid in self.teacher_var:
                    # indicator = 1 if this instance uses (tid, sid)
                    ind = self.model.NewBoolVar(f'teacher_use_{tid}_{sid}_{iid}')
                    
                    # If teacher_var == tid AND slot_var == sid, then ind must be 1
                    self.model.Add(self.teacher_var[iid] == tid).OnlyEnforceIf(ind)
                    self.model.Add(self.slot_var[iid] == sid).OnlyEnforceIf(ind)
                    
                    indicators.append(ind)
                
                if indicators:
                    self.model.Add(sum(indicators) <= 1)

    def _add_teacher_load(self):
        """Constraint 3: Teacher max weekly units."""
        teachers = self.data['teachers']
        instances = self.data['class_instances']

        for teacher in teachers:
            tid = teacher['id']
            max_units = teacher['max_units']
            total_units = []

            for inst in instances:
                iid = inst['id']
                units = self._get_subject_units(inst['subject_id'])

                # Indicator: 1 if this instance uses this teacher
                indicator = self.model.NewBoolVar(f'load_{tid}_inst_{iid}')
                self.model.Add(self.teacher_var[iid] == tid).OnlyEnforceIf(indicator)
                self.model.Add(self.teacher_var[iid] != tid).OnlyEnforceIf(indicator.Not())

                total_units.append(units * indicator)

            if total_units:
                self.model.Add(sum(total_units) <= max_units)

    def _add_same_teacher_group(self):
        """Constraint 8: Same teacher for LEC+LAB (same subject_group and section)."""
        instances = self.data['class_instances']

        # Group by (section_id, subject_group)
        groups = {}
        for inst in instances:
            section_id = inst.get('section_id')
            subject_group = inst.get('subject_group')
            if section_id and subject_group:
                key = (section_id, subject_group)
                groups.setdefault(key, []).append(inst['id'])

        # For each group, enforce equality
        for inst_ids in groups.values():
            if len(inst_ids) > 1:
                first = inst_ids[0]
                for other in inst_ids[1:]:
                    self.model.Add(self.teacher_var[other] == self.teacher_var[first])

    def _add_max_days_per_section(self):
        """Constraint 9: Max 4 distinct weekdays per section."""
        instances = self.data['class_instances']
        timeslots = self.data['timeslots']

        # Build timeslot -> day cache
        for s in timeslots:
            self._timeslot_day_cache[s['id']] = s['day']

        # Group by section_id
        sections = {}
        for inst in instances:
            section_id = inst.get('section_id')
            if section_id:
                sections.setdefault(section_id, []).append(inst['id'])

        for sec_id, inst_ids in sections.items():
            # 6 day variables (Mon=1...Sat=6)
            day_used = [
                self.model.NewBoolVar(f'sec_{sec_id}_day_{d}')
                for d in range(1, 7)
            ]

            for iid in inst_ids:
                for sid, day in self._timeslot_day_cache.items():
                    # Create BoolVar: is this instance using a slot on this day?
                    uses_day = self.model.NewBoolVar(f'sec_{sec_id}_inst_{iid}_day_{day}')
                    
                    # uses_day == 1 iff slot_var == sid
                    self.model.Add(self.slot_var[iid] == sid).OnlyEnforceIf(uses_day)
                    self.model.Add(self.slot_var[iid] != sid).OnlyEnforceIf(uses_day.Not())
                    
                    # Then day_used[day-1] == 1
                    self.model.Add(day_used[day - 1] == 1).OnlyEnforceIf(uses_day)

            # At most 4 days used
            self.model.Add(sum(day_used) <= 4)

    def _set_objective(self):
        """Minimize total wasted room capacity: sum(room.capacity - subject.capacity_needed)."""
        rooms = self.data['rooms']
        instances = self.data['class_instances']
        room_capacity = {r['id']: r['capacity'] for r in rooms}

        total_waste = []
        for inst in instances:
            iid = inst['id']
            needed = inst['capacity_needed']
            for rid, cap in room_capacity.items():
                indicator = self.model.NewBoolVar(f'waste_{iid}_{rid}')
                self.model.Add(self.room_var[iid] == rid).OnlyEnforceIf(indicator)
                self.model.Add(self.room_var[iid] != rid).OnlyEnforceIf(indicator.Not())
                waste = cap - needed
                total_waste.append(waste * indicator)

        if total_waste:
            self.model.Minimize(sum(total_waste))

    def _extract_solution(self, solver) -> dict[str, Any]:
        assignments = []
        
        for iid in self.teacher_var:
            assignments.append({
                'class_instance_id': int(iid),
                'teacher_id': int(solver.Value(self.teacher_var[iid])),
                'room_id': int(solver.Value(self.room_var[iid])),
                'timeslot_id': int(solver.Value(self.slot_var[iid])),
            })
        
        objective = solver.ObjectiveValue()
        return {
            'status': 'SUCCESS',
            'assignments': assignments,
            'objective': objective,
        }

    def _room_compatible(self, inst: dict, room: dict) -> bool:
        """Check if a room is compatible with an instance."""
        if room['type'] != inst['type']:
            return False
        if room['capacity'] < inst['capacity_needed']:
            return False

        req_equip = set(inst.get('required_equipment', []))
        if req_equip:
            room_equip = set(room.get('equipment', []))
            if not req_equip.issubset(room_equip):
                return False

        return True

    def _get_subject_units(self, subject_id: int) -> float:
        """Get units for a subject."""
        if subject_id not in self._subject_units_cache:
            for subj in self.data.get('subjects', []):
                if subj['id'] == subject_id:
                    self._subject_units_cache[subject_id] = subj['units']
                    break
            else:
                self._subject_units_cache[subject_id] = 1.0

        return self._subject_units_cache[subject_id]


def main():
    parser = argparse.ArgumentParser(description='roomsync Scheduler')
    parser.add_argument('input_file', help='Input JSON file')
    parser.add_argument('output_file', help='Output JSON file')
    args = parser.parse_args()

    try:
        with open(args.input_file, 'r') as f:
            data = json.load(f)
        
        # Debug: print input statistics
        print(f'Instances: {len(data["class_instances"])}')
        print(f'Teachers: {len(data["teachers"])}')
        print(f'Rooms: {len(data["rooms"])}')
        print(f'Timeslots: {len(data["timeslots"])}')
        
        solver = SchedulerSolver(data)
        result = solver.solve()

        with open(args.output_file, 'w') as f:
            json.dump(result, f, indent=2)
            
        print(f'Result: {result["status"]}')
        if result['status'] == 'SUCCESS':
            print(f'Assignments: {len(result["assignments"])}')

    except Exception as e:
        error_result = {'status': 'INFEASIBLE', 'error': str(e)}
        with open(args.output_file, 'w') as f:
            json.dump(error_result, f)
        import traceback
        traceback.print_exc()
        sys.exit(1)


if __name__ == '__main__':
    main()