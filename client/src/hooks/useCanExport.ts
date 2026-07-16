import { useAuth } from "@/_core/hooks/useAuth";

/**
 * Returns true if the current user can export/copy data.
 * Viewers are restricted from exporting.
 */
export function useCanExport(): boolean {
  const { user } = useAuth();
  return user?.role !== "viewer";
}
