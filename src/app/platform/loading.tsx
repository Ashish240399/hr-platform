import { PageSkeleton } from "@/components/shared/page-skeleton";

/** Shown inside the shell while the next page's code loads. */
export default function Loading() {
  return <PageSkeleton variant="table" />;
}
