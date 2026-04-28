import sys; sys.path.insert(0, ".")
from database import SessionLocal
from solver.claude_solver import load_from_db

db = SessionLocal()
instances, teachers, rooms, cfg = load_from_db(db, "1st", "2024-2025")

print(f"SLOTS_PER_DAY: {cfg.slots_per_day}")
print(f"max_days_section: {cfg.max_days_section}")
print()

for inst in instances:
    t = teachers.get(inst.eligible_teachers[0]) if inst.eligible_teachers else None
    avail_count = len(t.available_slots) if t else 0
    
    # Check if any valid slot exists
    max_start = cfg.slots_per_day - inst.duration + 1
    has_slot = False
    for t_id in inst.eligible_teachers:
        avail = teachers[t_id].available_slots
        for d in range(1, 7):
            for s in range(1, max_start + 1):
                if all((d, s+k) in avail for k in range(inst.duration)):
                    has_slot = True
                    break
            if has_slot: break
        if has_slot: break

    print(
        f"subj={inst.subject_id:3} {inst.modality:12} "
        f"duration={inst.duration} slots | "
        f"rooms={inst.suitable_rooms} | "
        f"teachers={inst.eligible_teachers} | "
        f"teacher_avail_slots={avail_count} | "
        f"has_valid_slot={'YES' if has_slot else 'NO ← PROBLEM'}"
    )

db.close()