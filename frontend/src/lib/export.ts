import { api } from "@/lib/api";

export interface ExportOptions {
  format:        "csv" | "pdf";
  semester?:     string;
  academic_year?: string;
  courseId?:     number;
}

export function exportSchedule({ format, semester, academic_year, courseId }: ExportOptions) {
  const params = new URLSearchParams();
  if (semester)      params.set("semester",      semester);
  if (academic_year) params.set("academic_year", academic_year);
  if (courseId)      params.set("courseId",      String(courseId));

  window.open(`${api.baseUrl}/schedule/export.${format}?${params}`, "_blank");
}

export function exportReports(options: { format: "csv" | "pdf"; semester: string; academic_year: string }) {
  const params = new URLSearchParams();
  params.set("semester", options.semester);
  params.set("academic_year", options.academic_year);
  
  window.open(`${api.baseUrl}/reports/export.${options.format}?${params}`, "_blank");
}