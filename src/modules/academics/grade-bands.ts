export interface GradeBand {
  label: string;
  minPercent: number;
  remark: string;
  isFail: boolean;
}

/** Common Pakistani school scale, used until a school saves its own. */
export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { label: "A+", minPercent: 90, remark: "Outstanding", isFail: false },
  { label: "A", minPercent: 80, remark: "Excellent", isFail: false },
  { label: "B", minPercent: 70, remark: "Very Good", isFail: false },
  { label: "C", minPercent: 60, remark: "Good", isFail: false },
  { label: "D", minPercent: 50, remark: "Fair", isFail: false },
  { label: "E", minPercent: 33, remark: "Needs Improvement", isFail: false },
  { label: "F", minPercent: 0, remark: "Fail", isFail: true },
];
