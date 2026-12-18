"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { EMPTY_REVIEW, parseReviewState, type ReviewState } from "@/lib/review";

const KEY = "nw-ops-review-v1";

interface Ctx {
  state: ReviewState;
  loaded: boolean;
  update: (fn: (s: ReviewState) => ReviewState) => void;
  reset: () => void;
}

const ReviewCtx = createContext<Ctx | null>(null);

/** Reviewer decisions + audit log, kept in this browser only (localStorage). */
export function ReviewProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ReviewState>(EMPTY_REVIEW);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setState(parseReviewState(localStorage.getItem(KEY)));
    setLoaded(true);
  }, []);

  const update = useCallback((fn: (s: ReviewState) => ReviewState) => {
    setState((prev) => {
      const next = fn(prev);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* storage full or blocked: keep working in memory for this tab */
      }
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    localStorage.removeItem(KEY);
    setState(EMPTY_REVIEW);
  }, []);

  return <ReviewCtx.Provider value={{ state, loaded, update, reset }}>{children}</ReviewCtx.Provider>;
}

export function useReview(): Ctx {
  const c = useContext(ReviewCtx);
  if (!c) throw new Error("useReview outside ReviewProvider");
  return c;
}
