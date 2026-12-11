import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import apiClient from '../../api/axiosConfig';
import Spinner from '../../components/shared/Spinner';
import Alert from '../../components/shared/Alert';
import Button from '../../components/shared/Button';
import Input from '../../components/shared/Input';
import { Check, Download, AlertCircle, Filter, Eye } from 'lucide-react';
import useSecureDownloader from '../../hooks/useSecureDownloader';
import toast from 'react-hot-toast';
import { getIndicatorMaxScore, isDynamicScoringYear } from '../../utils/scoringRules';

interface Indicator {
    indicatorCode: string;
    title: string;
    fileKey?: string;
    evidenceLinkFileKey?: string;
    evidenceFileKeys?: string[];
    selfAssessedScore?: number;
    selfAssessedScoreGovt?: number;
    selfAssessedScoreNonGovt?: number;
    selfAssessedScoreInstitutional?: number;
    selfAssessedScoreWorkshopTraining?: number;
    selfAssessedScoreConferences?: number;
    selfAssessedScoreSeminar?: number;
    selfAssessedScoreFDP?: number;
    reviewScore?: number;
    reviewRemark?: string;
    finalScore?: number;
    superuserRemark?: string;
}

interface SubCriterion {
    subCriteriaCode: string;
    title: string;
    superuserRemark?: string;
    indicators: Indicator[];
}

interface Criterion {
    criteriaCode: string;
    title: string;
    finalScore?: number;
    subCriteria: SubCriterion[];
}

interface AppealIndicator {
    indicatorCode: string;
    departmentComment: string;
    finalScore?: number;
    superuserDecisionComment?: string;
}

interface Submission {
    _id: string;
    title: string;
    academicYear: string;
    status: 'Pending Final Approval' | 'Appeal Submitted' | 'Completed' | 'Appeal Closed';
    department: { name: string };
    school: { name: string }
    partB: {
        criteria: Criterion[];
    };
    appeal: {
        indicators: AppealIndicator[];
    };
}


// Academic-year-aware indicator max scores are resolved via getIndicatorMaxScore().





const FinalReviewPage: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [submission, setSubmission] = useState<Submission | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    // const { downloadFile, isDownloading } = useSecureDownloader();

    const { downloadFile } = useSecureDownloader(); // not using global isDownloading state 

    const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
    const [showAppealedOnly, setShowAppealedOnly] = useState(true);


   const handleDownload = async (key?: string) => {
    if (!key || downloadingKey) return;


    try {
        setDownloadingKey(key);
        await downloadFile(key);
    } finally {
        setDownloadingKey(null);
    }
};


    const fetchSubmission = useCallback(async () => {
        setIsLoading(true);
        try {
            const { data } = await apiClient.get(`/submissions/${id}`);
            setSubmission(data);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setIsLoading(false);
        }
    }, [id]);

    useEffect(() => {
        fetchSubmission();
    }, [fetchSubmission]);

    const handleStateChange = (path: (string | number)[], value: any) => {
        setSubmission(prev => {
            if (!prev) return null;
            const newState = structuredClone(prev);
            let current: any = newState;
            for (let i = 0; i < path.length - 1; i++) {
                current = current[path[i]];
            }
            current[path[path.length - 1]] = value;
            return newState;
        });
    };

    // const handleFinalize = async () => {
    //     if (!submission) return;
    //     setIsSubmitting(true);

    //     const toastId = toast.loading('Finalizing submission... Please wait.',
    //         { icon: '⏳' }
    //     );
    //     try {
    //         let payload: { partB: any; appeal?: any };

    //         // --- FIX START: Construct the correct payload for an appeal review ---
    //         if (submission.status === 'Appeal Submitted') {
    //             const updatedAppealIndicators = submission.appeal.indicators.map(appealedInd => {
    //                 let finalScore;
    //                 // Find the updated score from the partB state
    //                 submission.partB.criteria.forEach(c => {
    //                     c.subCriteria.forEach(sc => {
    //                         const indicator = sc.indicators.find(i => i.indicatorCode === appealedInd.indicatorCode);
    //                         if (indicator) {
    //                             finalScore = indicator.finalScore;
    //                         }
    //                     });
    //                 });
    //                 return { ...appealedInd, finalScore };
    //             });

    //             payload = {
    //                 partB: submission.partB, // Send the full partB for remarks
    //                 appeal: { indicators: updatedAppealIndicators },
    //             };
    //         } else {
    //             // This is for a normal final review
    //             payload = { partB: submission.partB };
    //         }
    //         // --- FIX END ---

    //         await apiClient.put(`/submissions/${id}`, payload);
    //         // alert('Submission has been finalized successfully!');
    //         toast.success('Submission has been finalized successfully!', { id: toastId });
    //         navigate('/app/superuser/dashboard');
    //     } catch (err: any) {
    //         const msg = (err as Error).message || 'Failed to finalize submission.';
    //         setError(msg);
    //         toast.error(msg, { id: toastId });
    //     } finally {
    //         setIsSubmitting(false);
    //     }
    // };

    const handleFinalize = async () => {
        if (!submission) return;
        setIsSubmitting(true);
        const toastId = toast.loading('Finalizing submission... Please wait.');

        try {
            // Always clamp scores before sending
            submission.partB.criteria.forEach(c =>
                c.subCriteria.forEach(sc =>
                    sc.indicators.forEach(ind => {
                        const maxScore = getIndicatorMaxScore(ind.indicatorCode, submission.academicYear);
                        if (ind.finalScore != null) {
                            ind.finalScore = Math.min(ind.finalScore, maxScore);
                        }
                    })
                )
            );

            let payload: { partB: any; appeal?: any };

            if (submission.status === 'Appeal Submitted') {
                const updatedAppealIndicators = (submission.appeal?.indicators || []).map(appealedInd => {
                    let finalScore: number | undefined;
                    let superuserDecisionComment: string | undefined;

                    submission.partB?.criteria?.forEach(c =>
                        c.subCriteria?.forEach(sc => {
                            const ind = sc.indicators?.find(i => i.indicatorCode === appealedInd.indicatorCode);
                            if (ind) {
                                finalScore = ind.finalScore;
                                superuserDecisionComment = ind.superuserRemark || appealedInd.superuserDecisionComment;
                            }
                        })
                    );

                    return { ...appealedInd, finalScore, superuserDecisionComment };
                });

                payload = {
                    partB: submission.partB,
                    appeal: { indicators: updatedAppealIndicators }
                };
            } else {
                payload = { partB: submission.partB };
            }

            await apiClient.put(`/submissions/${id}`, payload);
            toast.success('Submission finalized successfully!', { id: toastId });
            navigate('/app/superuser/dashboard');

        } catch (err: any) {
            const msg = err.message || 'Failed to finalize submission.';
            setError(msg);
            toast.error(msg, { id: toastId });
        } finally {
            setIsSubmitting(false);
        }
    };


    if (isLoading) return <Spinner size="lg" />;
    if (error) return <Alert message={error} type="error" />;
    if (!submission) return null;

    const isCompleted = ['Completed', 'Appeal Closed'].includes(submission.status);
    const isAppealReview = submission.status === 'Appeal Submitted';
    const isAppealedSubmission = ['Appeal Submitted', 'Appeal Closed'].includes(submission.status) && (submission.appeal?.indicators?.length ?? 0) > 0;
    const appealedIndicatorCodes = isAppealedSubmission ? (submission.appeal?.indicators || []).map(i => i.indicatorCode) : [];

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card p-4 rounded-lg border border-border sticky top-0 z-10 shadow-sm">
                <div>
                    <h1 className="text-2xl font-bold text-foreground">
                        {isCompleted 
                            ? 'View Submission:' 
                            : isAppealReview 
                                ? 'Reviewing Appeal:' 
                                : 'Finalizing Submission:'
                        } {submission.title}
                    </h1>
                    <p className="text-muted-foreground">{submission.school?.name} - {submission.academicYear}</p>
                </div>
                {isCompleted ? (
                    <div className="flex items-center gap-3">
                        <span className="px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800 border border-green-300">
                            Status: {submission.status} (View Only)
                        </span>
                        <Button onClick={() => navigate(-1)} variant="secondary" size="sm" className="border border-input">
                            Back
                        </Button>
                    </div>
                ) : (
                    <Button onClick={handleFinalize} isLoading={isSubmitting} className='border border-white'>
                        <Check className="mr-2" size={18} />
                        Finalize Score
                    </Button>
                )}
            </div>

            {/* Appeal Overview & Filter Banner */}
            {isAppealedSubmission && appealedIndicatorCodes.length > 0 && (
                <div className="bg-orange-50 border-2 border-orange-300 rounded-lg p-5 space-y-3 shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <AlertCircle className="text-orange-600 flex-shrink-0" size={24} />
                            <div>
                                <h2 className="text-lg font-bold text-orange-950">
                                    Appealed Indicators ({appealedIndicatorCodes.length} item{appealedIndicatorCodes.length > 1 ? 's' : ''})
                                </h2>
                                <p className="text-xs text-orange-800">
                                    {isCompleted 
                                        ? 'Viewing submitted appeal remarks and decisions.' 
                                        : 'Review department comments below, update final scores & remarks, then finalize.'}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setShowAppealedOnly(true)}
                                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition border flex items-center gap-1.5 ${
                                    showAppealedOnly 
                                        ? 'bg-orange-600 text-white border-orange-600 shadow-sm' 
                                        : 'bg-white text-orange-900 border-orange-300 hover:bg-orange-100'
                                }`}
                            >
                                <Filter size={14} />
                                Appealed Only ({appealedIndicatorCodes.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowAppealedOnly(false)}
                                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition border flex items-center gap-1.5 ${
                                    !showAppealedOnly 
                                        ? 'bg-orange-600 text-white border-orange-600 shadow-sm' 
                                        : 'bg-white text-orange-900 border-orange-300 hover:bg-orange-100'
                                }`}
                            >
                                <Eye size={14} />
                                All 117 Indicators
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {submission.partB?.criteria?.map((criterion) => {
                const originalCritIndex = submission.partB.criteria.findIndex(c => c.criteriaCode === criterion.criteriaCode);
                const countAppealedInCrit = criterion.subCriteria.reduce((acc, sc) => 
                    acc + sc.indicators.filter(i => appealedIndicatorCodes.includes(i.indicatorCode)).length, 0
                );

                const visibleSubCriteria = criterion.subCriteria.filter(sc => {
                    if (!showAppealedOnly || appealedIndicatorCodes.length === 0) return true;
                    return sc.indicators.some(ind => appealedIndicatorCodes.includes(ind.indicatorCode));
                });

                if (showAppealedOnly && appealedIndicatorCodes.length > 0 && visibleSubCriteria.length === 0) {
                    return null;
                }

                return (
                    <div key={criterion.criteriaCode} className="bg-card rounded-lg border border-border overflow-hidden">
                        <h2 className="text-xl font-bold p-4 bg-secondary text-secondary-foreground flex items-center justify-between">
                            <span>Criterion {criterion.criteriaCode}: {criterion.title}</span>
                            {countAppealedInCrit > 0 && (
                                <span className="text-xs px-2.5 py-1 rounded-full bg-orange-200 text-orange-900 font-semibold">
                                    {countAppealedInCrit} appealed
                                </span>
                            )}
                        </h2>
                        {visibleSubCriteria.map((sc) => {
                            const originalScIndex = criterion.subCriteria.findIndex(s => s.subCriteriaCode === sc.subCriteriaCode);
                            const visibleIndicators = sc.indicators.filter(ind => {
                                if (!showAppealedOnly || appealedIndicatorCodes.length === 0) return true;
                                return appealedIndicatorCodes.includes(ind.indicatorCode);
                            });

                            if (visibleIndicators.length === 0) return null;
                            const isScEditable = !isCompleted && (!isAppealReview || sc.indicators.some(i => appealedIndicatorCodes.includes(i.indicatorCode)));

                            return (
                                <div key={sc.subCriteriaCode} className="border-t border-border">
                                    <h3 className="text-lg font-semibold p-3 bg-secondary/50">{sc.subCriteriaCode}: {sc.title}</h3>
                                    <div className="p-4 space-y-4">
                                        {visibleIndicators.map((ind) => {
                                            const originalIndIndex = sc.indicators.findIndex(i => i.indicatorCode === ind.indicatorCode);
                                            const isAppealed = appealedIndicatorCodes.includes(ind.indicatorCode);
                                            const appealInfo = isAppealed ? submission.appeal?.indicators?.find(i => i.indicatorCode === ind.indicatorCode) : null;
                                            const isEditable = !isCompleted && (!isAppealReview || isAppealed);

                                    return (
                                        <div key={ind.indicatorCode} className={`p-4 rounded-lg ${isAppealed ? 'border-2 border-orange-400 bg-orange-50' : 'border border-border'}`}>
                                            {isAppealed && appealInfo && (
                                                <div className="mb-3 p-2 bg-orange-100 rounded">
                                                    <p className="font-bold text-orange-800">Department's Appeal Comment:</p>
                                                    <p className="text-sm text-orange-700 italic">"{appealInfo.departmentComment}"</p>
                                                </div>
                                            )}
                                            <div className="flex justify-between items-start mb-4">
                                                <p className="font-semibold text-foreground flex-1 pr-4">{ind.indicatorCode}: {ind.title}</p>
                                                <div className="flex-shrink-0 flex flex-wrap items-center gap-2">
                                                    {ind.fileKey && <Button
                                                        onClick={() => handleDownload(ind.fileKey)}
                                                        isLoading={downloadingKey === ind.fileKey}

                                                        size="sm" variant="outline"


                                                    >View Main Doc</Button>}


                                                    {ind.evidenceLinkFileKey && <Button 
                                                    
                                                    onClick={() => handleDownload(ind.evidenceLinkFileKey)}
                                                    isLoading={downloadingKey === ind.evidenceLinkFileKey}
                                                    
                                                    size="sm" variant="outline">
                                                        View Evidence Doc</Button>}


                                                    {ind.evidenceFileKeys && ind.evidenceFileKeys.length > 0 && ind.evidenceFileKeys.map((key, idx) => (
                                                        <Button key={key} 
                                                        
                                                        onClick={() => handleDownload(key)} size="sm" variant="outline" isLoading={downloadingKey===key}>Evidence {idx + 1}</Button>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                                <div className="space-y-3">
                                                    <p className="text-sm">Self-Assessed: <span className="font-bold">{ind.selfAssessedScore ?? 'N/A'}</span></p>
                                                    {isDynamicScoringYear(submission.academicYear) && ind.indicatorCode?.startsWith('2.3.') && (ind.selfAssessedScoreGovt != null || ind.selfAssessedScoreNonGovt != null || ind.selfAssessedScoreInstitutional != null) && (
                                                        <p className="text-xs text-muted-foreground">
                                                            (Govt: {ind.selfAssessedScoreGovt ?? '-'}, Non-Govt: {ind.selfAssessedScoreNonGovt ?? '-'}, Inst: {ind.selfAssessedScoreInstitutional ?? '-'})
                                                        </p>
                                                    )}
                                                    {isDynamicScoringYear(submission.academicYear) && ind.indicatorCode === '4.2.1' && (ind.selfAssessedScoreWorkshopTraining != null || ind.selfAssessedScoreConferences != null || ind.selfAssessedScoreSeminar != null || ind.selfAssessedScoreFDP != null) && (
                                                        <p className="text-xs text-muted-foreground">
                                                            (Workshop/Training: {ind.selfAssessedScoreWorkshopTraining ?? '-'}, Conf: {ind.selfAssessedScoreConferences ?? '-'}, Sem: {ind.selfAssessedScoreSeminar ?? '-'}, FDP: {ind.selfAssessedScoreFDP ?? '-'})
                                                        </p>
                                                    )}
                                                    <p className="text-sm">Reviewer 1 Score: <span className="font-bold">{ind.reviewScore ?? 'N/A'}</span></p>

                                                    <div>
                                                        <label
                                                            htmlFor={`finalScore-${ind.indicatorCode}`}
                                                            className="block text-sm font-medium text-foreground mb-1"
                                                        >
                                                            Final Score (Max: {getIndicatorMaxScore(ind.indicatorCode, submission.academicYear)})
                                                        </label>

                                                        {(() => {
                                                            const maxScore = getIndicatorMaxScore(ind.indicatorCode, submission.academicYear);

                                                            return (
                                                                <select
                                                                    id={`finalScore-${ind.indicatorCode}`}
                                                                    value={ind.finalScore ?? ''}
                                                                    onChange={(e) =>
                                                                        handleStateChange(
                                                                            ['partB', 'criteria', originalCritIndex, 'subCriteria', originalScIndex, 'indicators', originalIndIndex, 'finalScore'],
                                                                            e.target.value === '' ? null : Number(e.target.value)
                                                                        )
                                                                    }
                                                                    disabled={!isEditable || isSubmitting}
                                                                    className={`w-full p-2 border border-input rounded-md bg-card focus:ring-ring ${!isEditable ? 'bg-muted' : ''}`}
                                                                >
                                                                    <option value="">Select score</option>
                                                                    {Array.from({ length: maxScore + 1 }, (_, n) => maxScore - n).map(v => (
                                                                        <option key={v} value={v}>{v}</option>
                                                                    ))}
                                                                </select>
                                                            );
                                                        })()}



                                                    </div>

                                                </div>
                                                <div>
                                                    <label className="block text-sm font-medium text-foreground mb-1">Reviewer 1 Remark</label>
                                                    <textarea
                                                        readOnly
                                                        rows={4}
                                                        className="w-full p-2 border border-input rounded-md bg-muted cursor-not-allowed text-muted-foreground"
                                                        value={ind.reviewRemark || 'No specific remark provided.'}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-sm font-medium text-foreground mb-1">Superuser Remark</label>
                                                    <textarea
                                                        rows={4}
                                                        placeholder="Add superuser remark..."
                                                        className="w-full p-2 border border-input rounded-md bg-card focus:ring-ring"
                                                        value={ind.superuserRemark || ''}
                                                        onChange={(e) => handleStateChange(['partB', 'criteria', originalCritIndex, 'subCriteria', originalScIndex, 'indicators', originalIndIndex, 'superuserRemark'], e.target.value)}
                                                        disabled={!isEditable || isSubmitting}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                                <div className="pt-4 mt-4 border-t border-border">
                                    <label className="block text-sm font-medium text-foreground mb-1">Overall Superuser Remarks for this Sub-Criterion</label>
                                    <textarea
                                        value={sc.superuserRemark || ''}
                                        onChange={(e) => handleStateChange(['partB', 'criteria', originalCritIndex, 'subCriteria', originalScIndex, 'superuserRemark'], e.target.value)}
                                        rows={2}
                                        className={`w-full p-2 border border-input rounded-md bg-card focus:ring-ring ${!isScEditable ? 'bg-muted cursor-not-allowed' : ''}`}
                                        placeholder="Add final summary comments for this section..."
                                        disabled={!isScEditable || isSubmitting}
                                    />
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    })}
        </div>
    );
};

export default FinalReviewPage;