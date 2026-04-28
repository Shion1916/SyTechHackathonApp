// src/types.ts

export type Modality = "F2F" | "HyperFlex" | "Asynchronous";
export type SubjectType = "lecture" | "lab";

export interface Course {
  id: number;
  code: string;
  name: string;
  yearLevel: 1 | 2 | 3 | 4;
  sections: number;
}

export interface Subject {
  id:                 number;
  code:               string;
  name:               string;
  units:              number;
  hours:              number;       // ← new
  yearLevel:          number;       // ← new
  type:               SubjectType;
  modality:           Modality;
  courseId:           number | null; // ← nullable
  courseIds?:         number[];
  enrollment:         number;
  subjectGroup?: string | null;
  requiredEquipment:  number[];
}

export interface Teacher {
  id:            number;
  name:          string;
  maxUnits:      number;
  assignedUnits: number;
  expertise:     string[];
  expertiseIds:  number[];
  isActive:      boolean;   // ← new
}

export interface Room {
  id:           number;
  name:         string;
  capacity:     number;
  type:         SubjectType;
  building:     string;
  floor:        number;
  equipment:    string[];
  equipmentIds: number[];   // ← add
}

export interface ScheduledClass {
  id: number;
  subjectCode: string;
  subjectName: string;
  sectionLabel: string;
  teacher: string;
  room: string;
  day: number; // 1=Mon..6=Sat
  startHour: number; // 7..21
  startMinute: number;   // 0 or 30
  duration: number; // hours
  colorIndex: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  type: SubjectType;
  conflicts?: boolean; // optional for conflict highlighting
}

export interface AvailabilitySlot {
  timeslot_id: number;
  day:         number;   // 1=Mon … 6=Sat
  period:      number;   // 1–12
  start_time:  string;   // "07:30"
  end_time:    string;   // "08:30"
}