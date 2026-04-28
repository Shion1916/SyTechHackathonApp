// roomsync API client — typed wrapper around the Python/FastAPI backend.
// All endpoints return JSON shaped to match src/data/mock.ts types.

import type {
  Course,
  Room,
  ScheduledClass,
  Subject,
  Teacher,
  AvailabilitySlot
} from "@/types";

// ─── Configuration ───────────────────────────────────────────────────────────
// Reads VITE_API_URL from the environment (.env / .env.local).
// Falls back to the LAN address so the app still works if .env is missing.
const BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ??
  "http://127.0.0.1:11037";

// ─── Low-level request helper ────────────────────────────────────────────────
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, signal } = opts;

  const url = new URL(`${BASE_URL}${path}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url.toString(), {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });

  const text = await res.text();
  const data = text ? safeJson(text) : null;

  if (!res.ok) {
    throw new ApiError(
      `[${res.status}] ${method} ${path} failed`,
      res.status,
      data,
    );
  }

  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ─── Resource shapes used in mutations ───────────────────────────────────────
export type CourseInput = Omit<Course, "id">;
export type SubjectInput = Omit<Subject, "id" | "courseId" | "courseIds"> & {
  courseId?:     number | null;
  subjectGroup?: string | null;  // ← optional, not omitted
};
export type TeacherInput = Omit<Teacher, "id" | "assignedUnits" | "expertise">;
// now includes: name, maxUnits, expertiseIds, isActive
export type RoomInput = Omit<Room, "id">;

export interface GenerateScheduleInput {
  courseId: number;
  semester?: string;
  academic_year?: string;   // add this
}

export interface GenerateScheduleResult {
  status: "ok" | "infeasible" | "partial";
  conflicts: number;
  classes: ScheduledClass[];
  violations?: string[];
  suggestions?: string[];
  runtime_seconds?: number;   // ← add
  solver_log?:      string;
}

export interface SectionRow {
  id:            number;
  courseId:      number;
  sectionNumber: string;
  sectionIndex:  number;
  yearLevel:     number;
  semester:      string;
  academicYear:  string;
}

// ─── Public API surface ──────────────────────────────────────────────────────
export const api = {
  baseUrl: BASE_URL,

  courses: {
    list: (
      params?: { courseId?: number; semester?: string; academic_year?: string },
      signal?: AbortSignal) =>
      request<Course[]>("/courses", { query: params, signal }),

    get: (id: number, signal?: AbortSignal) =>
      request<Course>(`/courses/${id}`, { signal }),

    create: (payload: CourseInput) =>
      request<Course>("/courses", {
        method: "POST",
        body: {
          code:       (payload as any).code,
          name:       (payload as any).name,
          year_level: (payload as any).yearLevel,
        },
      }),

    update: (id: number, payload: Partial<CourseInput>) => {
      const body: any = {};
      if ((payload as any).code      !== undefined) body.code       = (payload as any).code;
      if ((payload as any).name      !== undefined) body.name       = (payload as any).name;
      if ((payload as any).yearLevel !== undefined) body.year_level = (payload as any).yearLevel;
      return request<Course>(`/courses/${id}`, { method: "PUT", body });
    },

    remove: (id: number) =>
      request<void>(`/courses/${id}`, { method: "DELETE" }),
  },

  subjects: {
    list: (
      params?: {
        courseId?:     number;
        year_level?:   number;       // ← new
        semester?:     string;
        academic_year?: string;
      },
      signal?: AbortSignal
    ): Promise<Subject[]> =>
      request<any[]>("/subjects", { query: params, signal }).then(data =>
        data.map(s => ({
          id:                s.id,
          code:              s.code,
          name:              s.name,
          units:             s.units,
          hours:             s.hours ?? 1,           // ← new
          yearLevel:         s.year_level ?? 1,      // ← new
          type:              s.type,
          modality:          s.modality,
          courseId:          s.course_id ?? null,    // ← nullable
          enrollment:        s.expected_enrollment,
          subjectGroup:      s.subject_group ?? null,
          requiredEquipment: s.required_equipment ?? [],
        }))
      ),

    get: (id: number, signal?: AbortSignal): Promise<Subject> =>
      request<any>(`/subjects/${id}`, { signal }).then(s => ({
        id:                s.id,
        code:              s.code,
        name:              s.name,
        units:             s.units,
        hours:             s.hours ?? 1,           // ← new
        yearLevel:         s.year_level ?? 1,      // ← new
        type:              s.type,
        modality:          s.modality,
        courseId:          s.course_id ?? null,    // ← nullable
        enrollment:        s.expected_enrollment,
        subjectGroup:      s.subject_group ?? null,
        requiredEquipment: s.required_equipment ?? [],
      })),

    create: (payload: SubjectInput): Promise<Subject> => {
      const backendPayload = {
        code:                payload.code,
        name:                payload.name,
        units:               payload.units,
        hours:               payload.hours ?? 1,           // ← new
        year_level:          payload.yearLevel ?? 1,       // ← new
        type:                payload.type,
        modality:            payload.modality,
        expected_enrollment: payload.enrollment,
        course_id:           payload.courseId ?? null,     // ← nullable
        required_equipment:  payload.requiredEquipment ?? [],
        subject_group:       payload.subjectGroup ?? null,
      };
      return request<any>("/subjects", { method: "POST", body: backendPayload }).then(s => ({
        id:                s.id,
        code:              s.code,
        name:              s.name,
        units:             s.units,
        hours:             s.hours ?? 1,
        yearLevel:         s.year_level ?? 1,
        type:              s.type,
        modality:          s.modality,
        courseId:          s.course_id ?? null,
        enrollment:        s.expected_enrollment,
        group:             s.group,
        requiredEquipment: s.required_equipment ?? [],
      }));
    },

    update: (id: number, payload: Partial<SubjectInput>): Promise<Subject> => {
      const backendPayload: any = {};
      if (payload.code        !== undefined) backendPayload.code                = payload.code;
      if (payload.name        !== undefined) backendPayload.name                = payload.name;
      if (payload.units       !== undefined) backendPayload.units               = payload.units;
      if (payload.hours       !== undefined) backendPayload.hours               = payload.hours;       // ← new
      if (payload.yearLevel   !== undefined) backendPayload.year_level          = payload.yearLevel;   // ← new
      if (payload.type        !== undefined) backendPayload.type                = payload.type;
      if (payload.modality    !== undefined) backendPayload.modality            = payload.modality;
      if (payload.enrollment  !== undefined) backendPayload.expected_enrollment = payload.enrollment;
      if (payload.subjectGroup !== undefined) backendPayload.subject_group = payload.subjectGroup ?? null;
      if ("courseId" in payload)             backendPayload.course_id           = payload.courseId ?? null;  // ← allow explicit null
      if (payload.requiredEquipment !== undefined) backendPayload.required_equipment = payload.requiredEquipment;

      return request<any>(`/subjects/${id}`, { method: "PUT", body: backendPayload }).then(s => ({
        id:                s.id,
        code:              s.code,
        name:              s.name,
        units:             s.units,
        hours:             s.hours ?? 1,
        yearLevel:         s.year_level ?? 1,
        type:              s.type,
        modality:          s.modality,
        courseId:          s.course_id ?? null,
        enrollment:        s.expected_enrollment,
        group:             s.group,
        requiredEquipment: s.required_equipment ?? [],
      }));
    },

    remove: (id: number) =>
      request<void>(`/subjects/${id}`, { method: "DELETE" }),
  },

  teachers: {
    list: (
      params?: { semester?: string; academic_year?: string; is_active?: boolean },
      signal?: AbortSignal
    ) =>
      request<any[]>("/teachers", { query: params, signal }).then(data =>
        data.map(t => ({
          id:            t.id,
          name:          t.name,
          maxUnits:      t.maxUnits,
          assignedUnits: t.assignedUnits,
          expertise:     t.expertise,
          expertiseIds:  t.expertiseIds ?? [],
          isActive:      t.isActive ?? true,   // ← new
        }))
      ),

    get: (id: number, signal?: AbortSignal) =>
      request<any>(`/teachers/${id}`, { signal }).then(t => ({
        id:            t.id,
        name:          t.name,
        maxUnits:      t.maxUnits,
        assignedUnits: t.assignedUnits,
        expertise:     t.expertise,
        expertiseIds:  t.expertiseIds ?? [],
        isActive:      t.isActive ?? true,   // ← new
      })),

    create: (payload: TeacherInput) =>
      request<Teacher>("/teachers", {
        method: "POST",
        body: {
          name:             payload.name,
          max_weekly_units: payload.maxUnits,
          expertise_ids:    payload.expertiseIds ?? [],
          is_active:        payload.isActive ?? true,   // ← new
        },
      }),

    update: (id: number, payload: Partial<TeacherInput>) => {
      const body: any = {};
      if (payload.name        !== undefined) body.name             = payload.name;
      if (payload.maxUnits    !== undefined) body.max_weekly_units = payload.maxUnits;
      if (payload.expertiseIds !== undefined) body.expertise_ids   = payload.expertiseIds;
      if (payload.isActive    !== undefined) body.is_active        = payload.isActive;   // ← new
      return request<Teacher>(`/teachers/${id}`, { method: "PUT", body });
    },

    remove: (id: number) =>
      request<void>(`/teachers/${id}`, { method: "DELETE" }),

    // ── Availability ───────────────────────────────────────────────────────────
    getAvailability: (teacherId: number, signal?: AbortSignal) =>
      request<AvailabilitySlot[]>(`/teachers/${teacherId}/availability`, { signal }),

    setAvailability: (teacherId: number, timeslotIds: number[]) =>
      request<{ updated: number }>(`/teachers/${teacherId}/availability`, {
        method: "PUT",
        body:   timeslotIds,
      }),
  },

  rooms: {
    list: (params?: { type?: "lab" | "lecture" }, signal?: AbortSignal) =>
      request<any[]>("/rooms", { query: params, signal }).then(data =>
        data.map(r => ({
          id:           r.id,
          name:         r.name,
          capacity:     r.capacity,
          type:         r.type,
          building:     r.building ?? "",
          floor:        r.floor ?? 0,
          equipment:    r.equipment ?? [],
          equipmentIds: r.equipmentIds ?? [],   // ← new
        }))
      ),
    get: (id: number, signal?: AbortSignal) =>
      request<any>(`/rooms/${id}`, { signal }).then(r => ({
        id:           r.id,
        name:         r.name,
        capacity:     r.capacity,
        type:         r.type,
        building:     r.building ?? "",
        floor:        r.floor ?? 0,
        equipment:    r.equipment ?? [],
        equipmentIds: r.equipmentIds ?? [],   // ← new
      })),
    create: (payload: RoomInput) =>
      request<Room>("/rooms", {
        method: "POST",
        body: {
          name:          payload.name,
          capacity:      payload.capacity,
          type:          payload.type,
          building:      payload.building,
          floor:         payload.floor,
          equipment_ids: (payload as any).equipmentIds ?? [],   // ← new
        },
      }),
    update: (id: number, payload: Partial<RoomInput>) => {
      const body: any = {};
      if (payload.name     !== undefined) body.name          = payload.name;
      if (payload.capacity !== undefined) body.capacity      = payload.capacity;
      if (payload.type     !== undefined) body.type          = payload.type;
      if (payload.building !== undefined) body.building      = payload.building;
      if (payload.floor    !== undefined) body.floor         = payload.floor;
      if ((payload as any).equipmentIds !== undefined)
        body.equipment_ids = (payload as any).equipmentIds;   // ← new
      return request<Room>(`/rooms/${id}`, { method: "PUT", body });
    },
    remove: (id: number) =>
      request<void>(`/rooms/${id}`, { method: "DELETE" }),
  },

  equipment: {
    list: (signal?: AbortSignal) =>
      request<{ id: number; name: string }[]>("/equipment", { signal }),

    create: (payload: { name: string }) =>
      request<{ id: number; name: string }>("/equipment", {
        method: "POST",
        body: payload,
      }),

    update: (id: number, payload: { name: string }) =>
      request<{ id: number; name: string }>(`/equipment/${id}`, {
        method: "PUT",
        body: payload,
      }),

    delete: (id: number) =>
      request<void>(`/equipment/${id}`, { method: "DELETE" }),
  },

  schedule: {
    /** Get the recurring weekly master schedule, optionally filtered. */
    list: (
      params?: { 
        courseId?: number; 
        sectionLabel?: string; 
        teacherId?: number; 
        roomId?: number;
        semester?: string;       // ← add
        academic_year?: string;  // ← add
      },
      signal?: AbortSignal,
    ) => request<ScheduledClass[]>("/schedule", { query: params, signal }),

    /** Run the OR-Tools CP-SAT solver and persist the new weekly schedule. */
    generate: (payload: GenerateScheduleInput) =>
      request<GenerateScheduleResult>("/schedule/generate", {
        method: "POST",
        body: payload,
      }),

    /** Publish the weekly schedule (locks edits / notifies stakeholders). */
    publish: (payload: { courseId: number; semester: string; academic_year: string }) =>
      request<{ status: "published"; locked: number }>(`/schedule/publish`, {
        method: "POST",
        body: payload,
      }),

    unpublish: (payload: { courseId: number; semester: string; academic_year: string }) =>
      request<{ status: "unpublished"; unlocked: number }>("/schedule/unpublish", {
        method: "POST",
        body: payload,
      }),

    /** Server-rendered exports. */
    exportCsv: (courseId: number) =>
      `${BASE_URL}/schedule/export.csv?courseId=${courseId}`,
    exportPdf: (courseId: number) =>
      `${BASE_URL}/schedule/export.pdf?courseId=${courseId}`,

    summary: (
      courseId: number, 
      semester?: string,       // ← add
      academic_year?: string,  // ← add
      signal?: AbortSignal
    ) =>
      request<{
        sections:    { scheduled: number; planned: number };
        conflicts:   { count: number; status: string };
        utilization: { pct: number };
        published:   { count: number; is_published: boolean };
        last_run:    { runtime_seconds: number | null; generated_at: string | null };
      }>("/schedule/summary", { query: { courseId, semester, academic_year }, signal }),

    saveRun: (payload: {
      course_id: number;
      semester: string;
      academic_year: string;
      runtime_seconds: number;
      status: string;
      conflicts: number;
      log?:            string;
    }) =>
      request<{ id: number; generated_at: string }>("/schedule/runs", {
        method: "POST",
        body: payload,
      }),

    getRuns: (semester?: string, academic_year?: string, signal?: AbortSignal) =>
      request<{
        id: number;
        course_id: number;
        semester: string;
        academic_year: string;
        runtime_seconds: number;
        status: string;
        conflicts: number;
        generated_at: string;
        log: string | null;
      }[]>("/schedule/runs", { query: { semester, academic_year }, signal }),
  },

  semesters: {
    list: (signal?: AbortSignal) =>
      request<{ semester: string; academic_year: string }[]>("/semesters", { signal }),
    },

  settings: {
    getSolver: (signal?: AbortSignal) =>
      request<{
        slots_per_day:       number;
        max_days_section:    number;
        max_days_teacher:    number;
        late_slot_start:     number;
        time_limit_sec:      number;
        w_teacher_days:      number;
        w_load_balance:      number;
        w_late_slots:        number;
        w_room_compact:      number;
        w_gaps:              number;
        w_campus_grouping:   number;
        max_classes_per_day: number;
        campus_days_target:  number;
      }>("/settings/solver", { signal }),

    updateSolver: (payload: Partial<Record<string, number>>) =>
      request<{ status: string }>("/settings/solver", { method: "PUT", body: payload }),
  },

  sections: {
    list: (
      params: { course_id: number; semester?: string; academic_year?: string },
      signal?: AbortSignal,
    ) =>
      request<SectionRow[]>("/sections", { query: params, signal }),
 
    get: (id: number, signal?: AbortSignal) =>
      request<SectionRow>(`/sections/${id}`, { signal }),
 
    create: (payload: {
      course_id:      number;
      section_number: string;
      section_index:  number;
      year_level:     number;
      semester?:      string;
      academic_year?: string;
    }) =>
      request<SectionRow>("/sections", { method: "POST", body: payload }),
 
    bulk: (payload: {
      course_id:     number;
      count:         number;
      year_level:    number;
      semester?:     string;
      academic_year?: string;
    }) =>
      request<{ created: number; sections: SectionRow[] }>("/sections/bulk", {
        method: "POST",
        body: payload,
      }),
 
    update: (id: number, payload: {
      section_number?: string;
      section_index?:  number;
      year_level?:     number;
      semester?:       string;
      academic_year?:  string;
    }) =>
      request<SectionRow>(`/sections/${id}`, { method: "PUT", body: payload }),
 
    remove: (id: number) =>
      request<{ message: string }>(`/sections/${id}`, { method: "DELETE" }),
  },

  reports: {
    exportCsv: (semester: string, academic_year: string) =>
      `${BASE_URL}/reports/export.csv?semester=${semester}&academic_year=${academic_year}`,
    exportPdf: (semester: string, academic_year: string) =>
      `${BASE_URL}/reports/export.pdf?semester=${semester}&academic_year=${academic_year}`,
    roomUtilization: (semester: string, academic_year: string, signal?: AbortSignal) =>
      request<{
        name:     string;
        type:     string;
        capacity: number;
        used:     number;
        pct:      number;
      }[]>("/reports/room-utilization", {
        query: { semester, academic_year },
        signal,
      }),
  },

  courseSubjects: {
    listByCourse: (courseId: number) =>
      request<Subject[]>(`/course-subjects/${courseId}/subjects`),
    link: (courseId: number, subjectId: number) =>
      request<void>(`/course-subjects`, { 
        method: "POST", 
        body: { course_id: courseId, subject_id: subjectId },  // ← no JSON.stringify
      }),
    unlink: (courseId: number, subjectId: number) =>
      request<void>(`/course-subjects/${courseId}/${subjectId}`, { method: "DELETE" }),
  },
  
};


export type Api = typeof api;
export type { Course, Subject, Teacher, Room, ScheduledClass, Modality, SubjectType } from "@/types";
