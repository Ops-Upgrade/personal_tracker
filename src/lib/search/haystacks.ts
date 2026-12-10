/**
 * Per-domain haystack builders for the local search index (D2-3).
 *
 * Each builder concatenates the row's searchable plaintext fields into one
 * lowercased string (richtext is stripped to text — the same rule table
 * cells use). Callers pass these to refreshSearchIndex / useIndexedSearch.
 */

import { stripHtml } from "@/lib/viewHelpers";
import type { Task, Note } from "@/types/taskmanager";
import type { Expense } from "@/types/expense";
import type { Education } from "@/types/education";
import type { MedicalRecord } from "@/types/medical";

function normalize(...parts: Array<string | null | undefined>): string {
  return parts
    .map((part) => stripHtml(part ?? ""))
    .join(" ")
    .toLowerCase();
}

export const taskHaystack = (task: Task): string =>
  normalize(task.name, task.description);

export const noteHaystack = (note: Note): string =>
  normalize(note.name, note.content);

export const expenseHaystack = (expense: Expense): string =>
  normalize(expense.item, expense.seller, expense.reason);

export const educationHaystack = (education: Education): string =>
  normalize(education.name, education.provider, education.description);

export const medicalRecordHaystack = (record: MedicalRecord): string =>
  normalize(record.name, record.clinic, record.diagnosis_timeline);
