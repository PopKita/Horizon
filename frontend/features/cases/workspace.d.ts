export interface CatalogProject {
  id: string;
  name: string;
}

export function mountCases(host: HTMLElement, projectSlot: HTMLElement): {
  updateProjects(projects: readonly CatalogProject[]): void;
  dispose(): void;
};
