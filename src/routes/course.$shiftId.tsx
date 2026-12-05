import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType } from "react";
import { shiftById, shiftLabel } from "@/content/week";
import { AccessGate } from "@/site/AccessGate";
import type { Course } from "@/game/course/steps";

// The click-through course: every shift without the 3D walk. Counts the same as the game, and either one can hand
// over to the other mid-shift at the same decision.
export const Route = createFileRoute("/course/$shiftId")({
  loader: ({ params }) => {
    if (params.shiftId === "sunday") throw notFound();
    if (params.shiftId !== "monday" && params.shiftId !== "monday-express" && !shiftById(params.shiftId)) throw notFound();
    return { id: params.shiftId };
  },
  head: ({ params }) => ({ meta: [{ title: `${shiftLabel(params.shiftId)} (click-through) · Dry Run Cyber` }] }),
  component: CoursePage,
  notFoundComponent: () => (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[#07090e] text-[#f4f0e6]">
      <p>No click-through for that shift.</p>
      <Link to="/week" className="mt-4 underline">
        Back to the week
      </Link>
    </div>
  ),
});

type Runner = ComponentType<{ course: Course; onExit: () => void; onGame: () => void }>;
type Monday = ComponentType<{ onExit: () => void; onGame: () => void; cut?: "full" | "express" }>;

function CoursePage() {
  const { id } = Route.useLoaderData();
  const navigate = useNavigate();
  const [Run, setRun] = useState<{ C: Runner; course: Course } | null>(null);
  const [Mon, setMon] = useState<{ C: Monday } | null>(null);
  useEffect(() => {
    let live = true;
    try {
      window.localStorage.setItem("drc-mode", "course");
    } catch {
      /* the preference is a convenience */
    }
    if (id === "monday" || id === "monday-express") void import("@/game/course/MondayCourse").then((m) => live && setMon({ C: m.MondayCourse }));
    else
      void Promise.all([import("@/game/course/CourseRunner"), import("@/game/course/steps")]).then(([r, s]) => {
        const course = s.courseFor(id);
        if (live && course) setRun({ C: r.CourseRunner, course });
      });
    return () => {
      live = false;
    };
  }, [id]);
  const exit = () => void navigate({ to: "/week" });
  const toGame = () => {
    try {
      window.localStorage.setItem("drc-mode", "game");
    } catch {
      /* fine */
    }
    window.location.assign(id === "monday" ? "/play" : id === "monday-express" ? "/play?cut=express" : `/week/${id}`);
  };
  return (
    <AccessGate shift={id}>
      {Mon ? <Mon.C onExit={exit} onGame={toGame} cut={id === "monday-express" ? "express" : "full"} /> : Run ? <Run.C course={Run.course} onExit={exit} onGame={toGame} /> : <div className="min-h-dvh bg-[#0b0e14]" aria-busy="true" />}
    </AccessGate>
  );
}
