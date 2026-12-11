const ResultPublication = require("../models/ResultPublication");
const Submission = require("../models/Submission");
const SchoolResult = require('../models/SchoolResult');
const logger = require("../utils/logger.js");
const { aggregateSchoolCriteriaReport } = require("../utils/scoringRules");

exports.getPublicationStatus = async (req, res) => {
  try {
    const { academicYear } = req.query;

    const count = await Submission.countDocuments({
      academicYear,
      status: { $in: ["Completed", "Appeal Closed"] }
    });

    if (count === 0) {
      return res.status(200).json({
        academicYear,
        hasData: false,
        isPublished: false,
        publishedAt: null,
        message: "No submission found for this academic year"
      });
    }

    const record = await ResultPublication.findOne({ academicYear });

    res.status(200).json({
      academicYear,
      hasData: true,
      isPublished: record ? record.isPublished : false,
      publishedAt: record ? record.publishedAt : null
    });
  } catch (error) {
    logger.error(`Error Fetching Result Publication Status`, {
      message: error.message || "",
      stack: error.stack || "",
      controller: "resultPublicationController/getPublicationStatus"
    });
    res.status(400).json({ message: 'Error Fetching Result Publication Status', error: error.message });
  }
};

async function buildSchoolsReportForYear(academicYear) {
  return aggregateSchoolCriteriaReport({
    academicYear,
    statuses: ["Completed", "Appeal Closed"],
    includeDraftSelfScore: false,
  });
}

exports.updatePublicationStatus = async (req, res) => {
  try {
    const { academicYear, isPublished } = req.body;
    const adminId = req.user?.id;

    const count = await Submission.countDocuments({
      academicYear,
      status: { $in: ["Completed", "Appeal Closed"] },
    });

    if (count === 0) {
      return res.status(400).json({
        message:
          "Cannot publish — No completed submissions for this academic year",
      });
    }

    // 🔹 When publishing → build snapshot + store in SchoolResult
    if (isPublished) {
      const schools = await buildSchoolsReportForYear(academicYear);

      // clear existing snapshot for that year (if any)
      await SchoolResult.deleteMany({ academicYear });

      // insert new snapshot
      if (schools.length > 0) {
        await SchoolResult.insertMany(schools);
      }
    }

    const record = await ResultPublication.findOneAndUpdate(
      { academicYear },
      {
        isPublished,
        publishedAt: isPublished ? new Date() : null,
        updatedBy: adminId,
      },
      { upsert: true, new: true }
    );

    return res.status(200).json({
      message: isPublished
        ? "Results published & snapshot stored successfully!"
        : "Result Unpublished successfully!",
      record,
    });
  } catch (error) {
    logger.error(`Error Updating Publication Status `, {
      message: error.message || "",
      stack: error.stack || "",
      controller: "resultPublicationController/updatePublicationStatus"
    });

    return res
      .status(500)
      .json({ message: "Failed to update publication status" });
  }
};
