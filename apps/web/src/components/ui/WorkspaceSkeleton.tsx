import { Skeleton } from "./Skeleton";

export function WorkspaceSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-6 px-4 py-8 sm:px-6" aria-busy="true">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
