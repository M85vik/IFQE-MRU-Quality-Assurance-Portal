export const NO_SCORE_INDICATORS = ['3.1.2', '3.1.3', '3.1.5'];

export const DYNAMIC_INDICATOR_MAX_SCORES: Record<string, number> = {
  '2.3.1': 12,
  '2.3.2': 12,
  '2.3.3': 12,
  '2.3.4': 12,
  '4.2.1': 16,
};

const DYNAMIC_SCORING_START_YEAR = 2025;

/**
 * Extracts the starting 4-digit year from an academicYear string (e.g. "2024-2025" or "2024-25" -> 2024).
 */
export function parseAcademicYearStart(academicYear?: string | null): number | null {
  if (typeof academicYear !== 'string') return null;
  const match = academicYear.trim().match(/^(\d{4})-/);
  return match ? Number(match[1]) : null;
}

/**
 * Returns true for academic years >= 2025-2026 where dynamic indicator max marks
 * (2.3.x = 12, 4.2.1 = 16, 3.1.2/3.1.3/3.1.5 = 0) apply.
 */
export function isDynamicScoringYear(academicYear?: string | null): boolean {
  const startYear = parseAcademicYearStart(academicYear);
  return startYear === null || startYear >= DYNAMIC_SCORING_START_YEAR;
}

/**
 * Returns the maximum allowed score for an indicator in the given academic year.
 */
export function getIndicatorMaxScore(indicatorCode: string, academicYear?: string | null): number {
  if (!isDynamicScoringYear(academicYear)) {
    return 4;
  }
  return DYNAMIC_INDICATOR_MAX_SCORES[indicatorCode] ?? 4;
}

/**
 * Returns true if the indicator is a non-scored qualitative metric in the given academic year.
 */
export function isNoScoreIndicatorForYear(indicatorCode: string, academicYear?: string | null): boolean {
  return isDynamicScoringYear(academicYear) && NO_SCORE_INDICATORS.includes(indicatorCode);
}
