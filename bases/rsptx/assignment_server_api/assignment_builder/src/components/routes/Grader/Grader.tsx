import { Button, Switch, Tooltip } from "@mantine/core";
import {
  identifyAnonymousGraderAnswers,
  useGetAnonymousGraderAnswersQuery,
  useGetGraderAnswersQuery,
  useGetGraderQuestionsQuery,
  useGetScopedGraderAssignmentsQuery,
  useGetScopedGraderQuestionsQuery
} from "@store/grader/grader.logic.api";
import React, { useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate, useParams } from "react-router-dom";

import { Icon } from "@/components/ui/Icon";

import styles from "./Grader.module.css";
import { DelegatedGradersDialog } from "./components/DelegatedGradersDialog";
import { GraderBreadcrumb } from "./components/GraderBreadcrumb";
import { GraderPageSection } from "./components/GraderPageSection";
import { GraderSectionNav } from "./components/GraderSectionNav";
import { ShortcutsHelpDialog } from "./components/ShortcutsHelpDialog";
import { useEnsureEbookConfigForGrader } from "./hooks/useEnsureEbookConfigForGrader";
import { useGraderPrefs } from "./hooks/useGraderPrefs";
import { useGraderTour } from "./hooks/useGraderTour";
import { usePlatform } from "./hooks/usePlatform";
import { useTourFocusReturn } from "./hooks/useTourFocusReturn";
import { GraderPrivacyProvider, useGraderPrivacy } from "./privacy/GraderPrivacyContext";
import { getQuestionProgress, questionDisplayName } from "./state/graderSelectors";
import { GraderTourProvider, useGraderTourContext } from "./tour/GraderTourContext";
import { DEMO_ASSIGNMENTS, getDemoAnswersFor, getDemoQuestionsFor } from "./tour/graderDemoData";

export const Grader: React.FC = () => {
  return (
    <GraderTourProvider>
      <GraderPrivacyProvider>
        <GraderShell />
      </GraderPrivacyProvider>
    </GraderTourProvider>
  );
};

const GraderShell: React.FC = () => {
  useEnsureEbookConfigForGrader();
  const { startTour } = useGraderTour();
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const platform = usePlatform();
  const { prefs } = useGraderPrefs();
  const { isDemo } = useGraderTourContext();
  const { hideStudentIdentities, setHideStudentIdentities } = useGraderPrivacy();
  const { data: scopedAssignments } = useGetScopedGraderAssignmentsQuery(undefined, {
    skip: isDemo
  });
  const anonymous = scopedAssignments?.role === "delegated_grader";
  const identityAllowed =
    isDemo || window.eBookConfig.isInstructor === true || scopedAssignments?.role === "instructor";
  const assignments = isDemo ? DEMO_ASSIGNMENTS : scopedAssignments?.assignments;

  const assignmentId = params.assignmentId ? Number(params.assignmentId) : undefined;
  const assignment = assignments?.find((a) => a.id === assignmentId);
  const questionId = params.questionId ? Number(params.questionId) : undefined;

  const { data: qInstructorData } = useGetGraderQuestionsQuery(assignmentId ?? 0, {
    skip: !assignmentId || isDemo || scopedAssignments?.role !== "instructor"
  });
  const { data: qAnonymousData } = useGetScopedGraderQuestionsQuery(assignmentId ?? 0, {
    skip: !assignmentId || isDemo || !anonymous
  });
  const { data: aInstructorData } = useGetGraderAnswersQuery(
    { assignmentId: assignmentId ?? 0, questionId: questionId ?? 0 },
    {
      skip: !assignmentId || !questionId || isDemo || scopedAssignments?.role !== "instructor"
    }
  );
  const { data: aAnonymousData } = useGetAnonymousGraderAnswersQuery(
    { assignmentId: assignmentId ?? 0, questionId: questionId ?? 0 },
    { skip: !assignmentId || !questionId || isDemo || !anonymous }
  );
  const qRealData = anonymous ? qAnonymousData : qInstructorData;
  const aRealData = anonymous ? identifyAnonymousGraderAnswers(aAnonymousData) : aInstructorData;
  const qData = isDemo && assignmentId ? getDemoQuestionsFor(assignmentId) : qRealData;
  const aData =
    isDemo && assignmentId && questionId ? getDemoAnswersFor(assignmentId, questionId) : aRealData;
  const questionMeta = qData?.questions.find((q) => q.id === questionId);
  const progress = aData ? getQuestionProgress(aData.answers, questionMeta) : null;
  const isGradebook = location.pathname.endsWith("/gradebook");

  useEffect(() => {
    if ((anonymous || hideStudentIdentities) && isGradebook) navigate("/grader", { replace: true });
  }, [anonymous, hideStudentIdentities, isGradebook, navigate]);
  const pageHeading = isGradebook
    ? "Gradebook"
    : questionId
      ? (questionMeta && questionDisplayName(questionMeta)) || `Question #${questionId}`
      : assignment?.name || "Assignments";

  // The server's page title is shared by every screen of this app, so each
  // grader page names itself in the browser tab.
  useEffect(() => {
    const previousTitle = document.title;

    document.title = `${pageHeading} — Assignment grader`;
    return () => {
      document.title = previousTitle;
    };
  }, [pageHeading]);

  const takeTourButtonRef = useRef<HTMLButtonElement>(null);

  useTourFocusReturn(isDemo, location.pathname, takeTourButtonRef);

  const [helpOpen, setHelpOpen] = useState(false);
  const [gradersOpen, setGradersOpen] = useState(false);

  const shellClassName = questionId
    ? `${styles.graderShell} ${styles.graderShellFill}`
    : styles.graderShell;

  return (
    <div className={shellClassName}>
      <header className={styles.header}>
        <h1 className={styles.title} data-tour="grader-title">
          <span className={styles.titleText}>Assignment grader</span>
        </h1>
        <div className={styles.headerActions}>
          {scopedAssignments?.role === "instructor" && (
            <>
              <Switch
                checked={hideStudentIdentities}
                onChange={(event) => setHideStudentIdentities(event.currentTarget.checked)}
                label="Hide student identities"
                size="sm"
              />
              {!hideStudentIdentities && (
                <Button
                  leftSection={<Icon name="users" size={14} />}
                  variant="default"
                  size="xs"
                  onClick={() => setGradersOpen(true)}
                >
                  Manage graders
                </Button>
              )}
            </>
          )}
          {/* "?" does nothing while single-key shortcuts are off. */}
          <Tooltip
            label="Press ? for shortcuts"
            position="bottom"
            disabled={!prefs.singleKeyShortcuts}
          >
            <Button
              data-tour="grader-shortcuts-btn"
              leftSection={<Icon name="bolt" size={14} />}
              variant="default"
              size="xs"
              onClick={() => setHelpOpen(true)}
            >
              Shortcuts
            </Button>
          </Tooltip>
          <Button
            ref={takeTourButtonRef}
            data-tour="grader-take-tour-btn"
            leftSection={<Icon name="question-circle" size={14} />}
            variant="light"
            size="xs"
            onClick={startTour}
          >
            Take tour
          </Button>
        </div>
      </header>

      <GraderSectionNav anonymous={!identityAllowed || hideStudentIdentities} />

      <GraderBreadcrumb
        assignment={assignment}
        isGradebook={isGradebook}
        progress={progress}
        questionId={questionId}
      />

      <GraderPageSection
        heading={pageHeading}
        pathname={location.pathname}
        focusOnRouteChange={!isDemo}
      >
        {(!isGradebook || identityAllowed) && <Outlet />}
      </GraderPageSection>

      <ShortcutsHelpDialog
        visible={helpOpen}
        onHide={() => setHelpOpen(false)}
        platform={platform}
      />
      <DelegatedGradersDialog
        opened={gradersOpen && !hideStudentIdentities}
        onClose={() => setGradersOpen(false)}
      />
    </div>
  );
};

export default Grader;
