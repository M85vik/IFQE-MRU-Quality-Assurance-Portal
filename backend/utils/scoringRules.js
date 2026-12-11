const mongoose = require("mongoose");
const Submission = require("../models/Submission");
const CRITERIA_CONFIG = require("../config/criteriaConfig");
const { calculateGrade } = require("./gradeHelper");

// Legacy (pre-2025-2026) criteria max marks used before 2.3.x / 4.2.1 breakdowns and 3.1.x qualitative rules
const LEGACY_CRITERIA_CONFIG = {
  C1: {
    code: "C1",
    name: "Criteria 1: Academic Excellence & Pedagogy",
    weightage: 25,
    maxMarks: 84,
  },
  C2: {
    code: "C2",
    name: "Criteria 2: Research, Innovation & Impact",
    weightage: 25,
    maxMarks: 128,
  },
  C3: {
    code: "C3",
    name: "Criteria 3: Student Lifecycle & Engagement",
    weightage: 20,
    maxMarks: 124,
  },
  C4: {
    code: "C4",
    name: "Criteria 4: Faculty Development & Diversity",
    weightage: 10,
    maxMarks: 64,
  },
  C5: {
    code: "C5",
    name: "Criteria 5: Institutional Governance & Strategic Vision",
    weightage: 5,
    maxMarks: 40,
  },
  C6: {
    code: "C6",
    name: "Criteria 6: Global Engagement & Collaborations",
    weightage: 5,
    maxMarks: 48,
  },
  C7: {
    code: "C7",
    name: "Criteria 7: Stakeholder Insights & Continuous Improvement",
    weightage: 10,
    maxMarks: 12,
  },
};

const DYNAMIC_SCORING_START_YEAR = 2025;

/**
 * Extracts the starting 4-digit year from an academicYear string (e.g. "2024-2025" or "2024-25" -> 2024).
 * @param {string} academicYear
 * @returns {number | null}
 */
function parseAcademicYearStart(academicYear) {
  if (typeof academicYear !== "string") return null;
  const match = academicYear.trim().match(/^(\d{4})-/);
  return match ? Number(match[1]) : null;
}

/**
 * Returns true for academic years >= 2025-2026 where dynamic indicator max marks
 * (2.3.x = 12, 4.2.1 = 16, 3.1.2/3.1.3/3.1.5 = 0) apply.
 * Legacy years (< 2025-2026) use fixed criteria max marks and 4-point indicator scoring.
 * @param {string} academicYear
 * @returns {boolean}
 */
function isDynamicScoringYear(academicYear) {
  const startYear = parseAcademicYearStart(academicYear);
  return startYear === null || startYear >= DYNAMIC_SCORING_START_YEAR;
}

/**
 * Returns the criteria configuration matching the academic year's scoring scheme.
 * @param {string} academicYear
 */
function getCriteriaConfigForYear(academicYear) {
  return isDynamicScoringYear(academicYear) ? CRITERIA_CONFIG : LEGACY_CRITERIA_CONFIG;
}

/**
 * Attaches criterion and overall grades to a school scorecard object (used for stored SchoolResult docs).
 * @param {object} school
 */
function attachGradesToSchool(school) {
  if (!school) return school;
  if (Array.isArray(school.criteria)) {
    school.criteria = school.criteria.map((c) => ({
      ...c,
      grade: c.grade || calculateGrade(c.percentage),
    }));
  }
  if (school.finalScore) {
    const totalWeighted = school.finalScore.totalWeightedScore ?? 0;
    school.finalScore = {
      ...school.finalScore,
      grade: school.finalScore.grade || calculateGrade(totalWeighted),
    };
  }
  return school;
}

function buildMaxPossibleScoreExpr(useDynamic) {
  if (!useDynamic) {
    return { $sum: 4 };
  }
  return {
    $sum: {
      $switch: {
        branches: [
          {
            case: {
              $in: [
                "$partB.criteria.subCriteria.indicators.indicatorCode",
                ["3.1.2", "3.1.3", "3.1.5"],
              ],
            },
            then: 0,
          },
          {
            case: {
              $regexMatch: {
                input: "$partB.criteria.subCriteria.indicators.indicatorCode",
                regex: "^2\\.3\\.\\d+$",
              },
            },
            then: 12,
          },
          {
            case: {
              $eq: [
                "$partB.criteria.subCriteria.indicators.indicatorCode",
                "4.2.1",
              ],
            },
            then: 16,
          },
        ],
        default: 4,
      },
    },
  };
}

function buildTotalScoreExpr(includeDraftSelfScore) {
  const reviewedScoreExpr = {
    $ifNull: [
      "$partB.criteria.subCriteria.indicators.finalScore",
      {
        $ifNull: ["$partB.criteria.subCriteria.indicators.reviewScore", 0],
      },
    ],
  };

  if (!includeDraftSelfScore) {
    return { $sum: reviewedScoreExpr };
  }

  return {
    $sum: {
      $cond: {
        if: { $eq: ["$status", "Draft"] },
        then: {
          $ifNull: [
            "$partB.criteria.subCriteria.indicators.selfAssessedScore",
            0,
          ],
        },
        else: reviewedScoreExpr,
      },
    },
  };
}

/**
 * Aggregates submission scores into school-wise criteria scorecards using year-appropriate scoring rules.
 * @param {object} options
 * @param {string} options.academicYear
 * @param {string[]} options.statuses
 * @param {boolean} [options.includeDraftSelfScore=false]
 * @param {string | mongoose.Types.ObjectId | null} [options.schoolIdFilter=null]
 */
async function aggregateSchoolCriteriaReport({
  academicYear,
  statuses,
  includeDraftSelfScore = false,
  schoolIdFilter = null,
}) {
  const useDynamic = isDynamicScoringYear(academicYear);
  const criteriaConfig = getCriteriaConfigForYear(academicYear);

  const matchFilter = {
    academicYear,
    status: { $in: statuses },
  };
  if (schoolIdFilter) {
    matchFilter.school = new mongoose.Types.ObjectId(schoolIdFilter);
  }

  const results = await Submission.aggregate([
    { $match: matchFilter },
    { $unwind: "$partB.criteria" },
    { $unwind: "$partB.criteria.subCriteria" },
    { $unwind: "$partB.criteria.subCriteria.indicators" },
    {
      $group: {
        _id: {
          school: "$school",
          criteriaCode: "$partB.criteria.criteriaCode",
        },
        totalScore: buildTotalScoreExpr(includeDraftSelfScore),
        maxPossibleScore: buildMaxPossibleScoreExpr(useDynamic),
      },
    },
    {
      $lookup: {
        from: "schools",
        localField: "_id.school",
        foreignField: "_id",
        as: "schoolInfo",
      },
    },
    { $unwind: "$schoolInfo" },
    { $sort: { "_id.criteriaCode": 1 } },
    {
      $project: {
        _id: 0,
        schoolId: "$_id.school",
        schoolName: "$schoolInfo.name",
        criteriaCode: "$_id.criteriaCode",
        totalScore: 1,
        maxPossibleScore: 1,
      },
    },
  ]);

  const schoolsMap = {};
  for (const row of results) {
    const { schoolId, schoolName, criteriaCode, totalScore, maxPossibleScore } = row;
    const sId = schoolId.toString();

    if (!schoolsMap[sId]) {
      schoolsMap[sId] = {
        academicYear,
        schoolId,
        schoolName,
        criteria: [],
        finalScore: 0,
      };
    }

    const configKey = `C${criteriaCode}`;
    const config = criteriaConfig[configKey];
    if (!config) continue;

    // Dynamic calculation applies to 2025-2026+; legacy years use fixed historical criteriaConfig maxMarks.
    const effectiveMaxMarks =
      useDynamic && maxPossibleScore > 0 ? maxPossibleScore : config.maxMarks;

    const percentage = effectiveMaxMarks ? (totalScore / effectiveMaxMarks) * 100 : 0;
    const weightedScore = (percentage * config.weightage) / 100;
    const grade = calculateGrade(percentage);

    schoolsMap[sId].criteria.push({
      code: criteriaCode,
      name: config.name,
      weightage: config.weightage,
      maxMarks: effectiveMaxMarks,
      marksAwarded: Number(totalScore.toFixed(2)),
      percentage: Number(percentage.toFixed(2)),
      weightedScore: Number(weightedScore.toFixed(2)),
      grade,
    });

    schoolsMap[sId].finalScore += weightedScore;
  }

  const structuredSchools = Object.values(schoolsMap).map((school) => {
    school.criteria.sort((a, b) => a.code.localeCompare(b.code));
    school.criteria.forEach((item, i) => {
      item.sNo = i + 1;
    });
    const totalWeighted = Number(school.finalScore.toFixed(2));
    school.finalScore = {
      totalWeightedScore: totalWeighted,
      outOf: 100,
      grade: calculateGrade(totalWeighted),
    };
    return school;
  });

  structuredSchools.sort(
    (a, b) => b.finalScore.totalWeightedScore - a.finalScore.totalWeightedScore
  );

  return structuredSchools;
}

module.exports = {
  LEGACY_CRITERIA_CONFIG,
  parseAcademicYearStart,
  isDynamicScoringYear,
  getCriteriaConfigForYear,
  attachGradesToSchool,
  aggregateSchoolCriteriaReport,
};
