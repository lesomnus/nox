import type { ReactNode } from "react";

/** What a hook that reads data returns, such as `useQuery`. Other properties of it are ignored. */
export type QueryState = {
  /** Undefined until the first answer. */
  data?: unknown;
  /** Why it failed. An `Error` is shown with its message. Null and undefined are no error. */
  error?: unknown;
  /** Reads again, for "Retry". */
  refetch?: () => unknown;
};

/** The properties of a list that a query stands for. One that is given by itself wins. */
export function readQuery<
  P extends { pending?: boolean; error?: ReactNode; onRetry?: () => void },
>(query: QueryState | undefined, { pending, error, onRetry }: P) {
  if (!query) return { pending, error, onRetry };
  const failed = query.error != null;
  return {
    pending: pending ?? (query.data === undefined && !failed),
    error:
      error ??
      (query.error instanceof Error
        ? query.error.message
        : (query.error as ReactNode)),
    onRetry:
      onRetry ?? (query.refetch ? () => void query.refetch!() : undefined),
  };
}
