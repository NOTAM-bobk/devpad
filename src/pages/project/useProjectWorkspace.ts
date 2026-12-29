import { useOutletContext } from "react-router-dom";
import type { Workspace } from "../../../shared/types";

/** The project workspace passed down from ProjectPage to each tab. */
export function useProjectWorkspace(): Workspace {
  return useOutletContext<Workspace>();
}
