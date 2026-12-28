// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, test, vi } from "vitest";
import Employees from "./Employees";

vi.mock("../lib/store", () => ({
  useData: () => ({ reloadFromApi: async () => {} }),
}));
vi.mock("../lib/api", () => ({ apiConfigured: true, req: vi.fn() }));
vi.mock("./Performance", () => ({ PerformanceSummary: () => null }));
vi.mock("./Payroll", () => ({ Salary: () => null }));
vi.mock("../features/attendance/FaceEnrollmentPanel", () => ({
  default: () => null,
}));
import { req } from "../lib/api";

test("final review uses saved eligibility, refreshes after task save and survives remount", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  let root = createRoot(host);
  const mount = () =>
    act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/onboarding?id=qa"]}>
          <Employees wizard />
        </MemoryRouter>,
      );
    });
  const button = (text: string) =>
    Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === text,
    )!;
  const submit = () => button("Submit for verification");
  let blocked = true;
  let phase = "in_progress";
  let tasks = [
    {
      id: "orientation",
      label: "Orientation",
      required: true,
      done: true,
      assignee: "hr",
    },
  ];
  vi.mocked(req).mockImplementation(async (path, options) => {
    if (path === "/api/employees")
      return {
        config: { departments: [], types: [], categories: [], locations: [] },
        shifts: [],
        employees: [{ id: "hr", status: "active", name: "HR" }],
        access: ["onboard"],
      };
    if (path.endsWith("/workflow")) {
      const body = JSON.parse(String(options?.body));
      if (body.action === "save") tasks = body.tasks;
      if (body.action === "submit") phase = "pending_verification";
      return { ok: true };
    }
    const pending = blocked
      ? ["Verify Offer letter (uploaded)"]
      : tasks[0].done
        ? []
        : ["Complete task – Orientation"];
    return {
      id: "qa",
      name: "Synthetic",
      status: "onboarding",
      phase,
      workflow: { step: 8, status: phase },
      history: [],
      leave: [],
      owner: "hr",
      tasks,
      pending,
      progress: tasks[0].done ? 100 : 0,
      completion: pending.length ? 94 : 100,
    };
  });
  try {
    await mount();
    expect(host.textContent).toContain("Required tasks · 100%");
    expect(host.textContent).toContain("Verify Offer letter (uploaded)");
    expect(submit().disabled).toBe(true);
    blocked = false;
    const toggle = () =>
      act(async () => {
        host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
      });
    const save = () =>
      act(async () => {
        button("Save tasks").click();
      });
    await toggle();
    await save();
    expect(host.textContent).toContain("Complete task – Orientation");
    await toggle();
    expect(submit().disabled).toBe(true);
    await save();
    expect(submit().disabled).toBe(false);
    await toggle();
    expect(submit().disabled).toBe(true);
    expect(host.textContent).toContain("Save task changes");
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    expect(submit().disabled).toBe(false);
    await act(async () => submit().click());
    expect(req).toHaveBeenCalledWith("/api/employees/qa/workflow", {
      method: "POST",
      body: JSON.stringify({ action: "submit" }),
    });
    expect(host.textContent).toContain("Lifecycle permission is required");
    const calls = vi.mocked(req).mock.calls.length;
    await act(async () => button("Back").click());
    await act(async () => button("Continue").click());
    expect(req).toHaveBeenCalledTimes(calls);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
