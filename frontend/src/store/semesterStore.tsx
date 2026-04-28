// src/store/semesterStore.ts
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface Semester {
  semester: string;      // "1" or "2"
  academic_year: string; // e.g., "2024-2025"
}

export interface SemesterSettings {
  yearsPast: number;
  yearsFuture: number;
}

interface SemesterState {
  current: Semester | null;
  available: Semester[];
  settings: SemesterSettings;
  setCurrent: (semester: Semester) => void;
  updateSettings: (newSettings: SemesterSettings) => void;
  generateSemesters: () => void;
  loadSettings: () => void;
}

const DEFAULT_SETTINGS: SemesterSettings = { yearsPast: 1, yearsFuture: 1 };

// Helper: generate academic years based on current calendar year and range
function generateAcademicYears(past: number, future: number): string[] {
  const currentEndYear = new Date().getFullYear(); // e.g., 2026
  const years: string[] = [];
  for (let i = -past; i <= future; i++) {
    const end = currentEndYear + i;
    const start = end - 1;
    years.push(`${start}-${end}`);
  }
  return years;
}

export function getSemesterDisplay(semester: Semester): string {
  const semText = semester.semester === "1" ? "1st Sem" : "2nd Sem";
  return `${semText} · ${semester.academic_year}`;
}

export const useSemesterStore = create<SemesterState>()(
  persist(
    (set, get) => ({
      current: null,
      available: [],
      settings: DEFAULT_SETTINGS,
      setCurrent: (semester) => set({ current: semester }),
      updateSettings: (newSettings) => {
        set({ settings: newSettings });
        get().generateSemesters();
      },
      generateSemesters: () => {
        const { yearsPast, yearsFuture } = get().settings;
        const academicYears = generateAcademicYears(yearsPast, yearsFuture);
        const semesters: Semester[] = [];
        for (const year of academicYears) {
          semesters.push({ semester: "1", academic_year: year });
          semesters.push({ semester: "2", academic_year: year });
        }
        set({ available: semesters });
        if (!get().current && semesters.length > 0) {
          set({ current: semesters[0] });
        }
      },
      loadSettings: () => {
        get().generateSemesters();
      },
    }),
    {
      name: "semester-storage",
      partialize: (state) => ({ current: state.current, settings: state.settings }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.generateSemesters();
        }
      },
    }
  )
);