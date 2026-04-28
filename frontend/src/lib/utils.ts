import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// 30-minute intervals from 07:30 to 21:00 (inclusive)
export const halfHours = Array.from({ length: 28 }, (_, i) => 7.5 + i * 0.5);

export function fmtHour(h: number) {
  const hh = Math.floor(h);
  const mm = (h - hh) === 0.5 ? "30" : "00";
  const period = hh >= 12 ? "PM" : "AM";
  const display = ((hh + 11) % 12) + 1;
  return `${display}:${mm} ${period}`;
}