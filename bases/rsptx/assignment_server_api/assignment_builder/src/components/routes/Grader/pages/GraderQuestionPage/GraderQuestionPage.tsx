import { Button, Center, Loader } from "@mantine/core";
import {
  GraderStudentAnswer,
  LateStudent,
  identifyAnonymousGraderAnswers,
  useGetAnonymousGraderAnswersQuery,
  useGetGraderAnswersQuery,
  useGetGraderQuestionsQuery,
  useGetLateStudentsQuery,
  useGetScopedGraderAssignmentsQuery,
  useGetScopedGraderQuestionsQuery,
  useSaveAnonymousGradeMutation,
  useSaveGradeMutation
} from "@store/grader/grader.logic.api";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { Icon } from "@/components/ui/Icon";
import { notify } from "@/components/ui/notify";
import { isNotFoundError } from "@/utils/apiError";

import styles from "../../Grader.module.css";
import { DeadlineExceptionDialog } from "../../components/DeadlineExceptionDialog";
import { GradePanel, GradePanelHandle } from "../../components/GradePanel";
import { RegradeWizard } from "../../components/RegradeWizard";
import { ShortcutsHelpDialog } from "../../components/ShortcutsHelpDialog";
import { StudentListSidebar } from "../../components/StudentListSidebar";
import { SubmissionPane, SubmissionPaneHandle } from "../../components/SubmissionPane";
import { AutoSavedInfo, useAutoSaveGrade } from "../../hooks/useAutoSaveGrade";
import { useGraderHotkeys } from "../../hooks/useGraderHotkeys";
import { useGraderPrefs } from "../../hooks/useGraderPrefs";
import { usePlatform } from "../../hooks/usePlatform";
import { useStudentNavigation } from "../../hooks/useStudentNavigation";
import {
  maskStudentIdentities,
  presentationStudentKey,
  resolvePresentationStudentKey,
  useGraderPrivacy
} from "../../privacy/GraderPrivacyContext";
import { studentDisplayName } from "../../state/graderSelectors";
import { useGraderTourContext } from "../../tour/GraderTourContext";
import { getDemoAnswersFor, getDemoQuestionsFor } from "../../tour/graderDemoData";

export const GraderQuestionPage: React.FC = () => {
  const { assignmentId, questionId, sid } = useParams();
  const aid = Number(assignmentId);
  const qid = Number(questionId);
  const navigate = useNavigate();
  const location = useLocation();
  const platform = usePlatform();

  const { isDemo, demoSelected } = useGraderTourContext();
  const { hideStudentIdentities } = useGraderPrivacy();
  const { data: scopedAssignments, isLoading: isRoleLoading } = useGetScopedGraderAssignmentsQuery(
    undefined,
    {
      skip: isDemo
    }
  );
  const anonymous = scopedAssignments?.role === "delegated_grader";

  const { data: qInstructorData, error: instructorQuestionsError } = useGetGraderQuestionsQuery(
    aid,
    {
      skip: !aid || isDemo || scopedAssignments?.role !== "instructor"
    }
  );
  const { data: qAnonymousData, error: anonymousQuestionsError } = useGetScopedGraderQuestionsQuery(
    aid,
    {
      skip: !aid || isDemo || !anonymous
    }
  );
  const {
    data: instructorAnswersData,
    error: instructorAnswersError,
    isLoading: isInstructorLoading
  } = useGetGraderAnswersQuery(
    { assignmentId: aid, questionId: qid },
    {
      skip: !aid || !qid || isDemo || scopedAssignments?.role !== "instructor"
    }
  );
  const {
    data: anonymousAnswersData,
    error: anonymousAnswersError,
    isLoading: isAnonymousLoading
  } = useGetAnonymousGraderAnswersQuery(
    { assignmentId: aid, questionId: qid },
    { skip: !aid || !qid || isDemo || !anonymous }
  );
  const qRealData = anonymous ? qAnonymousData : qInstructorData;
  const questionsError = anonymous ? anonymousQuestionsError : instructorQuestionsError;
  const realData = anonymous
    ? identifyAnonymousGraderAnswers(anonymousAnswersData)
    : instructorAnswersData;
  const answersError = anonymous ? anonymousAnswersError : instructorAnswersError;
  const isLoading =
    (!isDemo && isRoleLoading) || (anonymous ? isAnonymousLoading : isInstructorLoading);
  const { data: lateStudentsData } = useGetLateStudentsQuery(aid, {
    skip: !aid || isDemo || scopedAssignments?.role !== "instructor"
  });
  const data = isDemo ? (getDemoAnswersFor(aid, qid) ?? undefined) : realData;
  const qData = isDemo ? (getDemoQuestionsFor(aid) ?? undefined) : qRealData;
  const questionMeta = qData?.questions.find((q) => q.id === qid);
  const courseTimezone =
    lateStudentsData?.course_timezone ?? window.eBookConfig?.courseTimezone ?? "UTC";

  useEffect(() => {
    if (isNotFoundError(questionsError) || isNotFoundError(answersError)) {
      navigate("/grader", { replace: true });
    }
  }, [answersError, navigate, questionsError]);
  const lateStudentsBySid = useMemo(
    () =>
      new Map<string, LateStudent>(
        lateStudentsData?.students.map((lateStudent) => [lateStudent.username, lateStudent]) ?? []
      ),
    [lateStudentsData?.students]
  );

  // TODO(eslint): Stabilize the fallback collection without changing loading behavior.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rawAnswers: ReadonlyArray<GraderStudentAnswer> = data?.answers ?? [];
  const presentationMode = hideStudentIdentities && scopedAssignments?.role === "instructor";
  const answers = useMemo(
    () => (presentationMode ? maskStudentIdentities(rawAnswers) : rawAnswers),
    [presentationMode, rawAnswers]
  );
  const activeSid = isDemo
    ? demoSelected?.sid
    : presentationMode || (sid != null && !rawAnswers.some((answer) => answer.sid === sid))
      ? resolvePresentationStudentKey(rawAnswers, sid)
      : sid;
  const routeSid = useCallback(
    (studentSid: string) =>
      presentationMode ? presentationStudentKey(rawAnswers, studentSid) : studentSid,
    [presentationMode, rawAnswers]
  );

  const [dirtySids, setDirtySids] = useState<Set<string>>(new Set());

  const nav = useStudentNavigation({
    answers,
    question: questionMeta,
    dirtySids,
    questions: qData?.questions,
    activeSid,
    routeSid
  });

  useEffect(() => {
    if (isDemo || !sid || !activeSid) return;
    const expectedRouteSid = routeSid(activeSid);

    if (expectedRouteSid !== sid) {
      navigate(`/grader/${aid}/questions/${qid}/students/${encodeURIComponent(expectedRouteSid)}`, {
        replace: true
      });
    }
  }, [activeSid, aid, isDemo, navigate, qid, routeSid, sid]);

  useEffect(() => {
    if (isDemo) return;
    if (sid || !data) return;
    const selectLast = (location.state as { selectLast?: boolean } | null)?.selectLast === true;
    let targetSid: string | undefined;

    if (selectLast && answers.length) {
      targetSid = answers[answers.length - 1].sid;
    } else if (nav.firstUngraded) {
      targetSid = nav.firstUngraded;
    } else if (answers.length) {
      // The roster includes students who never submitted; land on someone with
      // work to look at when there is nothing left to grade.
      targetSid = (answers.find((a) => a.attempts > 0) ?? answers[0]).sid;
    }
    if (targetSid) {
      navigate(
        `/grader/${aid}/questions/${qid}/students/${encodeURIComponent(routeSid(targetSid))}`,

        { replace: true, state: null }
      );
    }
  }, [isDemo, sid, data, nav.firstUngraded, answers, aid, qid, navigate, location.state, routeSid]);

  const student = nav.current;

  const { prefs, updatePrefs } = useGraderPrefs();
  const notifIdRef = useRef<string | null>(null);
  const gradePanelRef = useRef<GradePanelHandle>(null);
  // The latest save. The grade panel offers to undo it while its student is
  // on screen, beside the fields, where a keyboard user already is; the
  // toast offers it until the next save.
  const [undoableSave, setUndoableSave] = useState<AutoSavedInfo | null>(null);
  const [revertGrade] = useSaveGradeMutation();
  const [revertAnonymousGrade] = useSaveAnonymousGradeMutation();

  const advanceTimerRef = useRef<number | null>(null);
  const cancelPendingAdvance = useCallback(() => {
    if (advanceTimerRef.current != null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  const answersRef = useRef(answers);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  const navRef = useRef(nav);

  useEffect(() => {
    navRef.current = nav;
  }, [nav]);
  const prefsRef = useRef(prefs);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);
  const questionNameRef = useRef<string>(data?.question.name ?? "");

  useEffect(() => {
    questionNameRef.current = data?.question.name ?? "";
  }, [data?.question.name]);

  const autoSaveRef = useRef<ReturnType<typeof useAutoSaveGrade> | null>(null);

  const undoSave = useCallback(
    async (info: AutoSavedInfo) => {
      cancelPendingAdvance();
      setUndoableSave(null);
      if (notifIdRef.current) {
        notify.hide(notifIdRef.current);
        notifIdRef.current = null;
      }
      try {
        if (!isDemo) {
          if (anonymous) {
            await revertAnonymousGrade({
              studentToken: info.sid,
              score: info.previous.score,
              comment: info.previous.comment,
              questionId: info.questionId,
              assignmentId: aid
            }).unwrap();
          } else {
            await revertGrade({
              sid: info.sid,
              div_id: info.questionName,
              score: info.previous.score,
              comment: info.previous.comment,
              questionId: info.questionId,
              assignmentId: aid
            }).unwrap();
          }
        }
      } catch {}

      navRef.current.goTo(info.sid);

      autoSaveRef.current?.revertTo(info.previous);
      // The Undo just pressed is gone. The points field, now showing the
      // restored score, takes focus rather than the top of the page.
      gradePanelRef.current?.focusGrade();
    },
    [anonymous, cancelPendingAdvance, isDemo, revertAnonymousGrade, revertGrade, aid]
  );

  const handleSaved = useCallback(
    (info: AutoSavedInfo) => {
      const row = answersRef.current.find((a) => a.sid === info.sid);
      const displayName = row ? studentDisplayName(row) : anonymous ? "Student" : info.sid;

      setUndoableSave(info);
      if (notifIdRef.current) {
        notify.hide(notifIdRef.current);
      }
      notifIdRef.current = notify.success({
        icon: <Icon name="check-circle" className={styles.toastIcon} />,
        // Stays until the next save replaces it or the grader closes it. An
        // Undo that vanished after a few seconds was out of reach of anyone
        // who couldn't get to it in time (WCAG 2.2.1).
        autoClose: false,
        onClose: () => {
          notifIdRef.current = null;
        },
        message: (
          <div className={styles.toastBody}>
            <div className={styles.toastText}>
              <div className={styles.toastTitle}>Saved {displayName}</div>
              <div className={styles.toastSub}>
                {info.next.score} pt{info.next.score === 1 ? "" : "s"}
                {info.next.comment ? " · with comment" : ""}
              </div>
            </div>
            <Button
              leftSection={<Icon name="undo" size={14} />}
              variant="subtle"
              size="xs"
              onClick={() => undoSave(info)}
            >
              Undo
            </Button>
          </div>
        )
      });

      if (prefsRef.current.autoAdvance && navRef.current.hasNext) {
        cancelPendingAdvance();
        advanceTimerRef.current = window.setTimeout(() => {
          advanceTimerRef.current = null;

          navRef.current.goNextUngraded();
        }, 650);
      }
    },
    [anonymous, cancelPendingAdvance, undoSave]
  );

  useEffect(() => () => cancelPendingAdvance(), [cancelPendingAdvance, qid]);

  // The panel's Undo belongs to the student whose grade it saved.
  useEffect(() => {
    setUndoableSave(null);
  }, [activeSid, qid]);

  // The toast's Undo restores a grade on this question, so it goes when the
  // grader leaves the question.
  useEffect(
    () => () => {
      if (notifIdRef.current) {
        notify.hide(notifIdRef.current);
        notifIdRef.current = null;
      }
    },
    [qid]
  );

  const autoSave = useAutoSaveGrade({
    sid: student?.sid,
    anonymous,
    assignmentId: aid,
    questionId: qid,
    questionName: data?.question.name ?? "",
    maxPoints: data?.question.max_points ?? 0,
    initialScore: student?.score ?? 0,
    initialComment: student?.comment ?? "",
    onSaved: handleSaved
  });

  useEffect(() => {
    autoSaveRef.current = autoSave;
  }, [autoSave]);

  useEffect(() => {
    if (!student?.sid) return;
    const id = student.sid;

    if (autoSave.status === "dirty" || autoSave.status === "saving") {
      cancelPendingAdvance();
      setDirtySids((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);

        next.add(id);
        return next;
      });
    } else {
      setDirtySids((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);

        next.delete(id);
        return next;
      });
    }
    // TODO(eslint): Audit the complete dependency list without changing auto-advance cancellation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave.status, student?.sid]);

  const [help, setHelp] = useState(false);
  const [hideFullCredit, setHideFullCredit] = useState(false);
  const [hideUnanswered, setHideUnanswered] = useState(false);
  const [showRegrade, setShowRegrade] = useState(false);
  const [showExtraTime, setShowExtraTime] = useState(false);
  const submissionRef = useRef<SubmissionPaneHandle>(null);

  useGraderHotkeys(
    {
      next: async () => {
        cancelPendingAdvance();
        await autoSave.flush();
        nav.next();
      },
      prev: async () => {
        cancelPendingAdvance();
        await autoSave.flush();
        nav.prev();
      },
      nextAttempt: () => submissionRef.current?.nextAttempt(),
      prevAttempt: () => submissionRef.current?.prevAttempt(),
      focusGrade: () => gradePanelRef.current?.focusGrade(),
      focusComment: () => gradePanelRef.current?.focusComment(),
      toggleHideFullCredit: () => setHideFullCredit((v) => !v),
      openHelp: () => setHelp(true)
    },
    { singleKeyShortcuts: prefs.singleKeyShortcuts }
  );

  const selectSid = async (nextSid: string) => {
    if (nextSid === activeSid) return;
    cancelPendingAdvance();

    await autoSave.flush();
    nav.goTo(nextSid);
  };

  const positionLabel = useMemo(() => {
    if (nav.currentIndex < 0) return undefined;
    return `${nav.currentIndex + 1} / ${nav.total}`;
  }, [nav.currentIndex, nav.total]);

  if (!data && isLoading) {
    return (
      <Center
        className={styles.loadingWrap}
        role="status"
        aria-live="polite"
        aria-label="Loading student answers"
      >
        <Loader />
      </Center>
    );
  }
  if (!data) {
    return (
      <div className={styles.emptyState} role="alert">
        Couldn't load student answers. Refresh the page.
      </div>
    );
  }

  return (
    <>
      {!isDemo && !anonymous && !presentationMode && (
        <div className={styles.splitActions}>
          <Button
            leftSection={<Icon name="refresh" size={14} />}
            variant="default"
            size="xs"
            onClick={() => setShowRegrade(true)}
          >
            Regrade this question…
          </Button>
          <Button
            leftSection={<Icon name="clock" size={14} />}
            variant="default"
            size="xs"
            onClick={() => setShowExtraTime(true)}
          >
            Deadline accommodations…
          </Button>
        </div>
      )}
      {!anonymous && !presentationMode && qData?.questions && (
        <RegradeWizard
          visible={showRegrade}
          onHide={() => setShowRegrade(false)}
          assignmentId={aid}
          questions={qData.questions}
          selectedQuestionIds={[qid]}
        />
      )}
      {!anonymous && !presentationMode && (
        <DeadlineExceptionDialog
          visible={showExtraTime}
          onHide={() => setShowExtraTime(false)}
          assignmentId={aid}
          presetSids={activeSid ? [activeSid] : []}
        />
      )}
      <div className={styles.splitPane} data-tour="grader-split-pane">
        <StudentListSidebar
          answers={answers}
          question={questionMeta}
          activeSid={activeSid}
          dirtySids={dirtySids}
          lateStudentsBySid={lateStudentsBySid}
          assignmentDueDate={lateStudentsData?.due_date ?? qData?.assignment.duedate}
          courseTimezone={courseTimezone}
          deadlineEnforced={lateStudentsData?.enforce_due}
          onSelect={selectSid}
          hideFullCredit={hideFullCredit}
          onToggleHideFullCredit={setHideFullCredit}
          hideUnanswered={hideUnanswered}
          onToggleHideUnanswered={setHideUnanswered}
        />

        <div className={styles.splitMain}>
          {!student ? (
            <div className={styles.splitGrid}>
              <div className={`${styles.emptyState} ${styles.emptyStateFill}`}>
                {answers.length === 0 ? (
                  <h3>No student answers yet</h3>
                ) : (
                  <h3>Select a student from the list to start grading</h3>
                )}
              </div>
              <GradePanel
                ref={gradePanelRef}
                student={null}
                maxPoints={data.question.max_points}
                score={0}
                comment=""
                status="idle"
                disabled
                hasPrev={nav.hasPrev}
                hasNext={nav.hasNext}
                positionLabel={positionLabel}
                singleKeyShortcuts={prefs.singleKeyShortcuts}
                onScoreChange={() => {}}
                onCommentChange={() => {}}
                onScoreBlur={() => {}}
                onCommentBlur={() => {}}
                onPrev={() => nav.prev()}
                onNext={() => nav.next()}
                onRetry={() => {}}
              />
            </div>
          ) : (
            <div className={styles.splitGrid}>
              {/* A student who never submitted is still on the list so a score
                  can be recorded; there is simply no work to show them. */}
              {student.attempts === 0 ? (
                <div className={`${styles.emptyState} ${styles.emptyStateFill}`}>
                  <Icon name="minus-circle" size={30} className={styles.emptyStateIcon} />
                  <h3>No submission</h3>
                  <p>
                    {studentDisplayName(student)} has not submitted anything for this question. You
                    can still record a score.
                  </p>
                </div>
              ) : (
                <SubmissionPane
                  ref={submissionRef}
                  assignmentId={aid}
                  questionId={qid}
                  /* A selectquestion is a wrapper: this student's work belongs
                     to whichever question they were served, so preview that
                     one. The grade still goes to the wrapper. */
                  questionName={student.selected_div_id || data.question.name}
                  questionType={student.selected_question_type || data.question.question_type}
                  courseTimezone={courseTimezone}
                  htmlsrc={
                    student.selected_htmlsrc || data.question.htmlsrc || questionMeta?.htmlsrc
                  }
                  student={student}
                  anonymous={anonymous}
                />
              )}
              <GradePanel
                ref={gradePanelRef}
                student={student}
                maxPoints={data.question.max_points}
                score={autoSave.score}
                comment={autoSave.comment}
                status={autoSave.status}
                errorMessage={autoSave.errorMessage}
                hasPrev={nav.hasPrev}
                hasNext={nav.hasNext}
                positionLabel={positionLabel}
                singleKeyShortcuts={prefs.singleKeyShortcuts}
                onUndo={
                  // Not while an edit is pending: undoing the save before it
                  // would discard that edit.
                  undoableSave?.sid === student.sid && !autoSave.isDirty
                    ? () => undoSave(undoableSave)
                    : undefined
                }
                onScoreChange={autoSave.setScore}
                onCommentChange={autoSave.setComment}
                onScoreBlur={autoSave.flush}
                onCommentBlur={autoSave.flush}
                onPrev={async () => {
                  cancelPendingAdvance();
                  await autoSave.flush();
                  nav.prev();
                }}
                onNext={async () => {
                  cancelPendingAdvance();
                  await autoSave.flush();
                  nav.next();
                }}
                onRetry={autoSave.saveNow}
                autoAdvance={prefs.autoAdvance}
                onAutoAdvanceChange={(v) => updatePrefs({ autoAdvance: v })}
              />
            </div>
          )}
        </div>
      </div>

      <ShortcutsHelpDialog visible={help} onHide={() => setHelp(false)} platform={platform} />
    </>
  );
};

export default GraderQuestionPage;
