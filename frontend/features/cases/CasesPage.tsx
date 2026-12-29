import { useEffect, useRef, type RefObject } from "react";
import { mountCases, type CatalogProject } from "./workspace.js";

export default function CasesPage({ projects, projectSlot }: { projectSlot: RefObject<HTMLDivElement | null>; projects: readonly CatalogProject[] }) {
  const host = useRef<HTMLDivElement>(null);
  const workspace = useRef<ReturnType<typeof mountCases> | null>(null);
  useEffect(() => {
    if (!host.current || !projectSlot.current) return;
    const instance = mountCases(host.current, projectSlot.current);
    workspace.current = instance;
    return () => {
      workspace.current = null;
      instance.dispose();
    };
  }, [projectSlot]);
  useEffect(() => {
    workspace.current?.updateProjects(projects);
  }, [projects, projectSlot]);
  return <div ref={host} aria-label="测试管理" />;
}
