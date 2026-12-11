
const Submission = require("../models/Submission");
const ResultPublication = require("../models/ResultPublication");
const SchoolResult = require("../models/SchoolResult");
const logger = require("../utils/logger.js");
const {
  attachGradesToSchool,
  aggregateSchoolCriteriaReport,
} = require("../utils/scoringRules");

const LIVE_STATUSES = [
  "Draft",
  "Under Review",
  "Pending Final Approval",
  "Completed",
  "Appeal Submitted",
  "Appeal Closed",
];

exports.getAllSchoolsCriteriaReport = async (req, res) => {
  try {
    const { academicYear } = req.query;

    if (!academicYear) {
      return res.status(400).json({ message: "academicYear is required" });
    }

    // Check Publication Status
    const publishedRecord = await ResultPublication.findOne({ academicYear });

    if (!publishedRecord || !publishedRecord.isPublished) {
      return res.status(403).json({
        message: "Results not published for this academic year",
        isPublished: false
      });
    }

    // Check if stored snapshot exists (preferred source)
    const savedResults = await SchoolResult.find({ academicYear }).lean();

    if (savedResults.length > 0) {
      const enriched = savedResults.map(attachGradesToSchool);
      return res.status(200).json({
        academicYear,
        schools: enriched,
        source: "stored"
      });
    }

    logger.info(`⚠ No stored snapshot found — regenerating from submissions...`, {
      AcademicYear: academicYear || "",
      controller: "reportController/getAllSchoolCriteriaReport"
    });

    const structuredSchools = await aggregateSchoolCriteriaReport({
      academicYear,
      statuses: ["Completed", "Appeal Closed"],
      includeDraftSelfScore: false,
    });

    // Save fresh snapshot for future
    if (structuredSchools.length > 0) {
      await SchoolResult.insertMany(structuredSchools);

      logger.info(`🔥 Fresh SchoolResult snapshot saved  for : ${academicYear || " "}`, {
        AcademicYear: academicYear || "",
        controller: "reportController/getAllSchoolCriteriaReport"
      });
    }

    return res.status(200).json({
      academicYear,
      schools: structuredSchools,
      source: "fresh"
    });

  } catch (error) {
    logger.error(`Report Error `, {
      message: error.message || "",
      stack: error.stack || "",
      controller: "reportController/getAllSchoolCriteriaReport"
    });
    res.status(500).json({ message: "Failed to generate report" });
  }
};


exports.getMySchoolReport = async (req, res) => {
  try {
    const { academicYear } = req.query;
    const schoolId = req.user.school;


    if (!academicYear) {
      return res.status(400).json({ message: "academicYear is required" });
    }
    if (!schoolId) {
      return res.status(403).json({ message: "School not associated with user" });
    }

    const publishedRecord = await ResultPublication.findOne({ academicYear });
    if (!publishedRecord || !publishedRecord.isPublished) {
      return res.status(403).json({
        message: "Results not published for this academic year",
        isPublished: false,
      });
    }

    const result = await SchoolResult.findOne({ academicYear, schoolId }).lean();
    if (!result) {
      return res.status(404).json({
        message: "No result found for your school",
      });
    }




    return res.status(200).json(attachGradesToSchool(result));

  } catch (error) {
    logger.error(`Error fetching (department) my school report`, {
      message: error.message || "",
      stack: error.stack || "",
      controller: "reportController/getMySchoolReport"
    });

    res.status(500).json({ message: "Failed to fetch school report" });
  }
};

/**
 * Dynamic calculation of School Criteria Scorecards for an AY.
 * Returns frozen SchoolResult snapshots when the academic year is published,
 * otherwise aggregates live scores using year-appropriate scoring rules.
 */
async function buildLiveSchoolsReport(academicYear, schoolIdFilter = null) {
  const publishedRecord = await ResultPublication.findOne({ academicYear }).lean();
  if (publishedRecord && publishedRecord.isPublished) {
    const query = { academicYear };
    if (schoolIdFilter) {
      query.schoolId = schoolIdFilter;
    }
    const savedResults = await SchoolResult.find(query).lean();
    if (savedResults.length > 0) {
      return savedResults
        .map(attachGradesToSchool)
        .sort(
          (a, b) =>
            (b.finalScore?.totalWeightedScore ?? 0) -
            (a.finalScore?.totalWeightedScore ?? 0)
        );
    }
  }

  return aggregateSchoolCriteriaReport({
    academicYear,
    statuses: LIVE_STATUSES,
    includeDraftSelfScore: true,
    schoolIdFilter,
  });
}

/**
 * @desc Get live criteria scorecard report for all schools (Admin, Superuser, QAA, Dev)
 * @route GET /api/reports/live-scorecard
 * @access Private (admin, superuser, qaa, developer)
 */
exports.getLiveSchoolCriteriaReport = async (req, res) => {
  try {
    const { academicYear } = req.query;

    if (!academicYear) {
      return res.status(400).json({ message: "academicYear is required" });
    }

    const schools = await buildLiveSchoolsReport(academicYear);

    return res.status(200).json({
      academicYear,
      schools,
      isLive: true,
    });
  } catch (error) {
    logger.error("Live Scorecard Error", {
      message: error.message || "",
      stack: error.stack || "",
      controller: "reportController/getLiveSchoolCriteriaReport",
    });
    res.status(500).json({ message: "Failed to generate live scorecard report" });
  }
};

/**
 * @desc Get live criteria scorecard for department's own school (Department)
 * @route GET /api/reports/my-school-live
 * @access Private (department)
 */
exports.getMySchoolLiveReport = async (req, res) => {
  try {
    const { academicYear } = req.query;
    const schoolId = req.user.school;

    if (!academicYear) {
      return res.status(400).json({ message: "academicYear is required" });
    }
    if (!schoolId) {
      return res.status(403).json({ message: "School not associated with user" });
    }

    const schools = await buildLiveSchoolsReport(academicYear, schoolId);
    const schoolData = schools.length > 0 ? schools[0] : null;

    if (!schoolData) {
      return res.status(404).json({
        message: "No submission data found for your school in this academic year",
      });
    }

    return res.status(200).json(schoolData);
  } catch (error) {
    logger.error("Error fetching my school live report", {
      message: error.message || "",
      stack: error.stack || "",
      controller: "reportController/getMySchoolLiveReport",
    });
    res.status(500).json({ message: "Failed to fetch school live report" });
  }
};