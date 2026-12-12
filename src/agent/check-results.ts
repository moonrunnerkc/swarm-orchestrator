/** What the harness measured for one requirement on the tree as it stands. */
export interface RequirementCheck {
  readonly requirement: string;
  /** passing: every independent check of it holds. none: it has no independent check here. */
  readonly status: "passing" | "failing" | "none";
  /** What failed, bounded, or what passed. */
  readonly detail: string;
  readonly evidence: string | null;
}

export interface RegressionCheck {
  /** The whole declared suite, or the tests the change reaches through their imports. */
  readonly scope: "suite" | "affected";
  /** Tests (or checks, where no report was read) that held at the base and do not now. */
  readonly newFailures: readonly string[];
  readonly detail: string;
  readonly evidence: string | null;
}
