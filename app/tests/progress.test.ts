import { describe, expect, it } from "vitest";
import { projectProgress, taskProgress } from "@/_lib/progress";

const task = (projectId: string, status: "To Do" | "In Progress" | "Completed", progress: number) => ({ projectId, status, progress });

describe("projectProgress", () => {
  it("follows the stage when there are no tasks", () => {
    expect(projectProgress({ id: "p", stage: "Backlog" }, [])).toBe(0);
    expect(projectProgress({ id: "p", stage: "To Do" }, [])).toBe(10);
    expect(projectProgress({ id: "p", stage: "In Progress" }, [])).toBe(50);
    expect(projectProgress({ id: "p", stage: "In Review" }, [])).toBe(85);
    expect(projectProgress({ id: "p", stage: "Completed" }, [])).toBe(100);
  });
  it("is 100 once Completed, even with open tasks", () => {
    expect(projectProgress({ id: "p", stage: "Completed" }, [task("p", "To Do", 0)])).toBe(100);
  });
  it("averages the project's own tasks only", () => {
    const tasks = [task("p", "Completed", 40), task("p", "In Progress", 50), task("other", "Completed", 100)];
    expect(projectProgress({ id: "p", stage: "In Progress" }, tasks)).toBe(75);
  });
  it("never shows a started project as 0%, but a Backlog project can be", () => {
    expect(projectProgress({ id: "p", stage: "In Progress" }, [task("p", "To Do", 0)])).toBe(10);
    expect(projectProgress({ id: "p", stage: "To Do" }, [task("p", "To Do", 0)])).toBe(10);
    expect(projectProgress({ id: "p", stage: "Backlog" }, [task("p", "To Do", 0)])).toBe(0);
  });
  it("keeps the real average once it is above the floor", () => {
    expect(projectProgress({ id: "p", stage: "In Progress" }, [task("p", "In Progress", 0), task("p", "To Do", 0)])).toBe(25);
  });
  it("moves as tasks move", () => {
    const stage = { id: "p", stage: "In Progress" as const };
    expect(projectProgress(stage, [task("p", "To Do", 0), task("p", "To Do", 0)])).toBe(10);
    expect(projectProgress(stage, [task("p", "Completed", 0), task("p", "To Do", 0)])).toBe(50);
    expect(projectProgress(stage, [task("p", "Completed", 0), task("p", "Completed", 0)])).toBe(100);
  });
});

describe("taskProgress", () => {
  it("follows the status", () => {
    expect(taskProgress("To Do")).toBe(0);
    expect(taskProgress("In Progress")).toBe(50);
    expect(taskProgress("In Review")).toBe(85);
    expect(taskProgress("Completed")).toBe(100);
  });
  it("drives a project's progress from its tasks' statuses", () => {
    const stage = { id: "p", stage: "In Progress" as const };
    expect(projectProgress(stage, [task("p", "In Progress", 0), task("p", "To Do", 99)])).toBe(25);
  });
});
