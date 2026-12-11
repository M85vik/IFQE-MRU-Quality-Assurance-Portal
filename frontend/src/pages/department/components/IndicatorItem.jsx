import React, { useState, useCallback, useRef, useEffect } from 'react';
import FileUploader from '../../../components/shared/FileUploader';
import MultiFileUploader from '../../../components/shared/MultiFileUploader';
import { BookOpen, HelpCircle, Download } from 'lucide-react';
import useSubmissionStore from '../../../store/submissionStore';
import useSecureDownloader from '../../../hooks/useSecureDownloader';
import Modal from '../../../components/shared/Modal';
import RubricViewer from './RubricViewer';
import GuidelinesViewer from './GuidelinesViewer';
import Button from '../../../components/shared/Button';
import toast from 'react-hot-toast';
import { isDynamicScoringYear, isNoScoreIndicatorForYear } from '../../../utils/scoringRules';

const IndicatorItem = ({ indicator, criterionCode, subCriteriaCode, isDisabled, onFileRemove }) => {
  const [isRubricModalOpen, setIsRubricModalOpen] = useState(false);
  const [isGuidelinesModalOpen, setIsGuidelinesModalOpen] = useState(false);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const { downloadFile, isDownloading } = useSecureDownloader();
  const autoSaveTimerRef = useRef(null);

  const {
    submission,
    updateIndicatorFileKey,
    updateIndicatorSelfScore,
    addEvidenceFileKey,
    removeEvidenceFileKey,
    saveDraft
  } = useSubmissionStore();

  const submissionIndicator = submission?.partB.criteria
    .find(c => c.criteriaCode === criterionCode)?.subCriteria
    .find(sc => sc.subCriteriaCode === subCriteriaCode)?.indicators
    .find(i => i.indicatorCode === indicator.indicatorCode);

  // Cleanup timer on unmount (must be before any early returns)
  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  // Debounced auto-save after evidence file add/remove to persist to database
  // Uses debouncing to handle multiple simultaneous uploads correctly
  // Must be before any early returns (React hooks rules)
  const autoSave = useCallback(() => {
    // Clear any pending save timer
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    // Set a new timer - waits 500ms after the last file upload completes
    autoSaveTimerRef.current = setTimeout(async () => {
      try {
        console.log('[AutoSave] Saving after debounce...');
        await saveDraft();
        console.log('[AutoSave] Save complete.');
      } catch (err) {
        console.error('Auto-save failed:', err);
        toast.error('Failed to save. Please click Save Draft manually.');
      }
    }, 500);
  }, [saveDraft]);

  if (!submissionIndicator) {
    console.warn(`Could not find submission data for indicator ${indicator.indicatorCode}`);
    return null;
  }

  const handleUploadSuccess = async (fileKey) => {
    updateIndicatorFileKey(criterionCode, subCriteriaCode, indicator.indicatorCode, fileKey);
    try {
      await saveDraft();
    } catch (err) {
      console.error('Auto-save failed after upload:', err);
    }
  };

  const handleRemove = async (fileKey) => {
    if (onFileRemove) {
      const identifier = { criterionCode, subCriteriaCode, indicatorCode: indicator.indicatorCode };
      await onFileRemove(identifier, fileKey);
    }
  };

  const useDynamicRules = isDynamicScoringYear(submission?.academicYear);
  const isCriterion23 = useDynamicRules && (subCriteriaCode === '2.3' || indicator.indicatorCode?.startsWith('2.3.'));
  const isCriterion421 = useDynamicRules && indicator.indicatorCode === '4.2.1';
  const isNoScoreIndicator = isNoScoreIndicatorForYear(indicator.indicatorCode, submission?.academicYear);

  const rubricOptions = [
    { value: 4, label: "4 - Excellent" },
    { value: 3, label: "3 - Very Good" },
    { value: 2, label: "2 - Satisfactory" },
    { value: 1, label: "1 - Needs Improvement" },
    { value: 0, label: "0 - Not Satisfactory" },
  ];

  return (
    <>
      <div className="py-6 px-4 border-b last:border-b-0 bg-white">
        <div className="flex flex-col md:flex-row md:items-start md:space-x-8">
          {/* Left Section */}
          <div className="md:w-1/2 flex-shrink-0 mb-4 md:mb-0">
            <h4 className="font-semibold text-gray-900 text-lg mb-3 leading-tight">
              {indicator.indicatorCode}: {indicator.title}
            </h4>

            <div className="flex flex-wrap gap-2">
              {/* View Rubric Button - Blue */}
              <Button
                onClick={() => setIsRubricModalOpen(true)}
                size="sm"
                variant="default"
                className="bg-blue-600 text-white hover:bg-blue-700"
              >
                <BookOpen size={16} className="mr-2" /> View Rubric
              </Button>

              {/* View Guidelines Button - Purple */}
              <Button
                onClick={() => setIsGuidelinesModalOpen(true)}
                size="sm"
                variant="default"
                className="bg-purple-600 text-white hover:bg-purple-700"
              >
                <HelpCircle size={16} className="mr-2" /> View Guidelines
              </Button>

              {/* Template Button - Green */}
              {indicator.templateFileKey && (
                <Button
                  onClick={() => setIsTemplateModalOpen(true)}
                  size="sm"
                  variant="default"
                  className="bg-green-600 text-white hover:bg-green-700"
                >
                  <Download size={16} className="mr-2" /> View Template
                </Button>
              )}
            </div>
            
            
          </div>

          {/* Right Section */}
          <div className="md:w-1/2 space-y-4">
            {/* Upload Main Document */}
            <div>
              <label className="block text-sm font-semibold text-gray-900 mb-1">
                Upload Data Template
              </label>
              <FileUploader
                submissionId={submission._id}
                identifier={{ criterionCode, subCriteriaCode, indicatorCode: indicator.indicatorCode }}
                onUploadSuccess={handleUploadSuccess}
                onRemove={handleRemove}
                initialFileKey={submissionIndicator.fileKey}
                isDisabled={isDisabled}
              />
            </div>

            {/* Upload Evidence Documents (Multiple) */}
            {(indicator.requiresEvidenceLink || indicator.indicatorCode === '3.5.2') && (
              <div>
                <label className="block text-sm font-semibold text-gray-900 mb-1">
                  Upload Evidence Documents
                </label>
                <MultiFileUploader
                  submissionId={submission._id}
                  identifier={{
                    criterionCode,
                    subCriteriaCode,
                    indicatorCode: indicator.indicatorCode,
                    isEvidenceLink: true
                  }}
                  fileKeys={submissionIndicator.evidenceFileKeys || []}
                  onFileAdded={(fileKey) => {
                    // Update store first
                    addEvidenceFileKey(criterionCode, subCriteriaCode, indicator.indicatorCode, fileKey);
                    // Then trace and save
                    console.log('File added, triggering auto-save for:', fileKey);
                    autoSave();
                  }}
                  onFileRemoved={(fileKey) => {
                    removeEvidenceFileKey(criterionCode, subCriteriaCode, indicator.indicatorCode, fileKey);
                    autoSave();
                  }}
                  isDisabled={isDisabled}
                  maxFiles={10}
                />
              </div>
            )}

            {/* Self Rating */}
            {isNoScoreIndicator ? (
              <div className="bg-gray-50 border border-gray-200 rounded-md p-3 text-sm text-gray-600">
                <span className="font-semibold text-gray-700">Self Assessment:</span> Qualitative Metric (No score required)
              </div>
            ) : isCriterion23 ? (
              <div className="space-y-4">
                {/* 1. Govt Rating */}
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-1">
                    Self Assessment Rating (0-4) - Govt
                  </label>
                  <select
                    className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    value={submissionIndicator.selfAssessedScoreGovt ?? ''}
                    onChange={(e) =>
                      updateIndicatorSelfScore(
                        criterionCode,
                        subCriteriaCode,
                        indicator.indicatorCode,
                        e.target.value,
                        'govt'
                      )
                    }
                    disabled={isDisabled}
                  >
                    <option value="" disabled className="text-gray-500 font-semibold">
                      -- Select a score --
                    </option>
                    {rubricOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {/* 2. Non-Govt / Industry Rating */}
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-1">
                    Self Assessment Rating (0-4) - Non govt/Industry
                  </label>
                  <select
                    className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    value={submissionIndicator.selfAssessedScoreNonGovt ?? ''}
                    onChange={(e) =>
                      updateIndicatorSelfScore(
                        criterionCode,
                        subCriteriaCode,
                        indicator.indicatorCode,
                        e.target.value,
                        'nonGovt'
                      )
                    }
                    disabled={isDisabled}
                  >
                    <option value="" disabled className="text-gray-500 font-semibold">
                      -- Select a score --
                    </option>
                    {rubricOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {/* 3. Institutional Rating */}
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-1">
                    Self Assessment Rating (0-4) - Institutional
                  </label>
                  <select
                    className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    value={submissionIndicator.selfAssessedScoreInstitutional ?? ''}
                    onChange={(e) =>
                      updateIndicatorSelfScore(
                        criterionCode,
                        subCriteriaCode,
                        indicator.indicatorCode,
                        e.target.value,
                        'institutional'
                      )
                    }
                    disabled={isDisabled}
                  >
                    <option value="" disabled className="text-gray-500 font-semibold">
                      -- Select a score --
                    </option>
                    {rubricOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {/* Total indicator score badge */}
                <div className="flex items-center justify-between text-xs font-semibold text-gray-700 bg-blue-50 px-3 py-2 rounded-md border border-blue-200">
                  <span>Total Indicator Score:</span>
                  <span className="text-sm font-bold text-blue-700">
                    {(submissionIndicator.selfAssessedScoreGovt ?? 0) + (submissionIndicator.selfAssessedScoreNonGovt ?? 0) + (submissionIndicator.selfAssessedScoreInstitutional ?? 0)} / 12
                  </span>
                </div>
              </div>
            ) : isCriterion421 ? (
              <div className="space-y-4">
                {/* 1. Workshop / Training Rating */}
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-1">
                    Self Assessment Rating (0-4) - Workshop / Training
                  </label>
                  <select
                    className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    value={submissionIndicator.selfAssessedScoreWorkshopTraining ?? ''}
                    onChange={(e) =>
                      updateIndicatorSelfScore(
                        criterionCode,
                        subCriteriaCode,
                        indicator.indicatorCode,
                        e.target.value,
                        'workshopTraining'
                      )
                    }
                    disabled={isDisabled}
                  >
                    <option value="" disabled className="text-gray-500 font-semibold">
                      -- Select a score --
                    </option>
                    {rubricOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {/* 2. Conferences Rating */}
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-1">
                    Self Assessment Rating (0-4) - Conferences
                  </label>
                  <select
                    className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    value={submissionIndicator.selfAssessedScoreConferences ?? ''}
                    onChange={(e) =>
                      updateIndicatorSelfScore(
                        criterionCode,
                        subCriteriaCode,
                        indicator.indicatorCode,
                        e.target.value,
                        'conferences'
                      )
                    }
                    disabled={isDisabled}
                  >
                    <option value="" disabled className="text-gray-500 font-semibold">
                      -- Select a score --
                    </option>
                    {rubricOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {/* 3. Seminar Rating */}
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-1">
                    Self Assessment Rating (0-4) - Seminar
                  </label>
                  <select
                    className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    value={submissionIndicator.selfAssessedScoreSeminar ?? ''}
                    onChange={(e) =>
                      updateIndicatorSelfScore(
                        criterionCode,
                        subCriteriaCode,
                        indicator.indicatorCode,
                        e.target.value,
                        'seminar'
                      )
                    }
                    disabled={isDisabled}
                  >
                    <option value="" disabled className="text-gray-500 font-semibold">
                      -- Select a score --
                    </option>
                    {rubricOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {/* 4. FDP Organized Rating */}
                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-1">
                    Self Assessment Rating (0-4) - FDP Organized
                  </label>
                  <select
                    className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    value={submissionIndicator.selfAssessedScoreFDP ?? ''}
                    onChange={(e) =>
                      updateIndicatorSelfScore(
                        criterionCode,
                        subCriteriaCode,
                        indicator.indicatorCode,
                        e.target.value,
                        'fdp'
                      )
                    }
                    disabled={isDisabled}
                  >
                    <option value="" disabled className="text-gray-500 font-semibold">
                      -- Select a score --
                    </option>
                    {rubricOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {/* Total indicator score badge */}
                <div className="flex items-center justify-between text-xs font-semibold text-gray-700 bg-blue-50 px-3 py-2 rounded-md border border-blue-200">
                  <span>Total Indicator Score:</span>
                  <span className="text-sm font-bold text-blue-700">
                    {(submissionIndicator.selfAssessedScoreWorkshopTraining ?? 0) + (submissionIndicator.selfAssessedScoreConferences ?? 0) + (submissionIndicator.selfAssessedScoreSeminar ?? 0) + (submissionIndicator.selfAssessedScoreFDP ?? 0)} / 16
                  </span>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-sm font-semibold text-gray-900 mb-1">
                  Self Assessed Rating (0-4)
                </label>
                <select
                  className="w-full p-2 border border-blue-400 rounded-md shadow-sm text-gray-900 bg-gray-50 
                    focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                  value={submissionIndicator.selfAssessedScore ?? ''}
                  onChange={(e) =>
                    updateIndicatorSelfScore(
                      criterionCode,
                      subCriteriaCode,
                      indicator.indicatorCode,
                      e.target.value
                    )
                  }
                  disabled={isDisabled}
                >
                  <option value="" disabled className="text-gray-500 font-semibold">
                    -- Select a score --
                  </option>
                  {rubricOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Rubric Modal */}
      <Modal isOpen={isRubricModalOpen} onClose={() => setIsRubricModalOpen(false)} title={`Rubric for ${indicator.indicatorCode}`}>
        <RubricViewer rubric={indicator.rubric} />
      </Modal>

      {/* Guidelines Modal */}
      <Modal isOpen={isGuidelinesModalOpen} onClose={() => setIsGuidelinesModalOpen(false)} title={`Guidelines for ${indicator.indicatorCode}`}>
        <GuidelinesViewer guidelines={indicator.guidelines} />
      </Modal>

      {/* Template Modal */}
      <Modal isOpen={isTemplateModalOpen} onClose={() => setIsTemplateModalOpen(false)} title={`Template for ${indicator.indicatorCode}`}>
        <div className="space-y-4 text-center">
          <p className="text-white">
            This indicator has a template file to help you format your evidence correctly.
          </p>
          <Button
            onClick={() => downloadFile(indicator.templateFileKey)}
            isLoading={isDownloading}
            variant="default"
            className="mt-4 bg-green-600 text-white hover:bg-green-700"
          >
            <Download size={18} className="mr-2" />
            Download Template File
          </Button>
        </div>
      </Modal>
    </>
  );
};

export default IndicatorItem;
