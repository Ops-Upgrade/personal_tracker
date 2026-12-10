import { describe, expect, it } from "vitest";
import {
  educationHaystack,
  expenseHaystack,
  medicalRecordHaystack,
  noteHaystack,
  taskHaystack,
} from "@/lib/search/haystacks";
import type { Task, Note } from "@/types/taskmanager";
import type { Expense } from "@/types/expense";
import type { Education } from "@/types/education";
import type { MedicalRecord } from "@/types/medical";

const base = {
  id: "x",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  document_ids: [],
};

describe("search haystack builders", () => {
  it("taskHaystack covers name + description, strips richtext, lowercases", () => {
    const task: Task = {
      ...base,
      name: "Fix Router",
      description: "<p>Replace the <strong>living room</strong> router</p>",
      priority: "high",
      due_date: null,
      mode: "online",
      is_completed: false,
      completed_at: null,
    };
    const haystack = taskHaystack(task);
    expect(haystack).toContain("fix router");
    expect(haystack).toContain("replace the living room router");
    expect(haystack).not.toContain("<p>");
    expect(haystack).toBe(haystack.toLowerCase());
  });

  it("noteHaystack covers name + content", () => {
    const note: Note = {
      ...base,
      name: "Ideas",
      content: "<ul><li>Gardening</li></ul>",
    };
    expect(noteHaystack(note)).toBe("ideas gardening");
  });

  it("expenseHaystack covers item + seller + reason", () => {
    const expense: Expense = {
      ...base,
      item: "Headphones",
      seller: "Amazon",
      cost: 4999,
      date: "2026-01-05",
      reason: "<p>Office <b>use</b></p>",
    };
    const haystack = expenseHaystack(expense);
    expect(haystack).toContain("headphones amazon");
    expect(haystack).toContain("office use");
  });

  it("educationHaystack covers name + provider + description", () => {
    const education: Education = {
      ...base,
      name: "AWS Basics",
      provider: "Udemy",
      priority: "medium",
      description: "Cloud fundamentals",
      is_completed: false,
      completed_at: null,
      due_date: null,
    };
    expect(educationHaystack(education)).toContain("aws basics udemy cloud fundamentals");
  });

  it("medicalRecordHaystack covers name + clinic + diagnosis richtext", () => {
    const record: MedicalRecord = {
      ...base,
      name: "Knee MRI",
      clinic: "City Hospital",
      date: "2026-02-01",
      diagnosis_timeline: "<p>Mild <em>inflammation</em></p>",
    };
    const haystack = medicalRecordHaystack(record);
    expect(haystack).toContain("knee mri city hospital");
    expect(haystack).toContain("mild inflammation");
    expect(haystack).not.toContain("<em>");
  });
});
