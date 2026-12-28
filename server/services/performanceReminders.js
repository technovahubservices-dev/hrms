import { models as m } from "../db.js";
import { indiaDate } from "./overtime.js";
export async function message(session, employeeId, key, title, detail) {
  if (!employeeId) return;
  const id = ["perf", key, title, employeeId].join("-");
  await m.notifications.updateOne(
    { id },
    {
      $setOnInsert: {
        id,
        employee_id: employeeId,
        type: "performance",
        title,
        message: detail,
        link: "/performance",
        read: false,
        email_sent: false,
        created_at: new Date(),
      },
    },
    { session, upsert: true },
  );
}
export async function remind() {
  const today = indiaDate(),
    interval =
      (await m.performance_settings.findOne({ id: "policy" }).lean())
        ?.reminderDays || 3;
  const window = Math.floor(Date.parse(today) / 86400000 / interval);
  const days = (d) => (Date.parse(d) - Date.parse(today)) / 86400000;
  const goals = await m.goals
    .find({ status: { $nin: ["completed", "draft", "cancelled", "on_hold"] } })
    .lean();
  for (const g of goals) {
    const key = g.id + "-" + window;
    if (g.status === "assigned")
      await message(
        null,
        g.employeeId,
        key,
        "Goal acknowledgment pending",
        g.name,
      );
    if (days(g.due) <= interval)
      await message(
        null,
        g.employeeId,
        key,
        days(g.due) < 0 ? "Overdue goal" : "Upcoming goal deadline",
        g.name,
      );
    if (
      g.status === "in_progress" &&
      Date.now() - new Date(g.updates?.at(-1)?.at || g.createdAt).getTime() >=
        interval * 86400000
    )
      await message(
        null,
        g.employeeId,
        key,
        "Progress update requested",
        g.name,
      );
  }
  const cycles = await m.performance_cycles
    .find({ status: { $in: ["active", "under_review"] } })
    .lean();
  for (const cycle of cycles) {
    const reviews = await m.performance_reviews
      .find({ cycleId: cycle.id })
      .lean();
    const staff = await m.employees
      .find(
        {
          id: { $in: cycle.eligible },
          status: { $in: ["active", "onboarding", "on_leave"] },
        },
        { id: 1, manager_id: 1 },
      )
      .lean();
    for (const e of staff) {
      const r = reviews.find((r) => r.employeeId === e.id),
        key = cycle.id + "-" + e.id + "-" + window;
      if (
        (!r || r.status === "reopened") &&
        days(cycle.selfDeadline) <= interval
      )
        await message(null, e.id, key, "Self-assessment pending", cycle.name);
      if (r?.status === "self" && days(cycle.managerDeadline) <= interval)
        await message(
          null,
          e.manager_id || cycle.createdBy,
          key,
          "Manager review pending",
          cycle.name,
        );
    }
  }
}
