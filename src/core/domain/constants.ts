import type { CandidateStage } from "./types";

/** Shared by services and UI; dependency-free so client bundles can import it. */
export const CANDIDATE_STAGES: CandidateStage[] = ["applied", "screening", "interview", "offer", "hired", "rejected"];
