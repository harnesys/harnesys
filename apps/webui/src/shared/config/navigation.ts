import { useNavigate } from 'react-router';
import { useOrgId } from './location';
import { studioPath, type WindowSettingsCategory } from './routes';
export function useStudioNavigation() {
  const navigate = useNavigate();
  const orgId = useOrgId() ?? '';
  return {
    openDesk() {
      void navigate(studioPath.desk(orgId));
    },
    openOrg() {
      void navigate(studioPath.org(orgId));
    },
    openHosts() {
      void navigate(studioPath.hosts(orgId));
    },
    openUsage() {
      void navigate(studioPath.usage(orgId));
    },
    openThread(projectId: string, threadId: string) {
      void navigate(studioPath.thread(orgId, projectId, threadId));
    },
    openDiff(projectId: string, path: string) {
      void navigate(studioPath.diff(orgId, projectId, path));
    },
    openGitHistory(projectId: string) {
      void navigate(studioPath.gitHistory(orgId, projectId));
    },
    openBoard(boardId: string) {
      void navigate(studioPath.board(orgId, boardId));
    },
    openFeed(feedId: string) {
      void navigate(studioPath.feed(orgId, feedId));
    },
    openAutomation(automationId: string) {
      void navigate(studioPath.automation(orgId, automationId));
    },
    openEval(benchId: string) {
      void navigate(studioPath.eval(orgId, benchId));
    },
    openWorkflows() {
      void navigate(studioPath.workflows(orgId));
    },
    openWorkflow(workflowId: string) {
      void navigate(studioPath.workflow(orgId, workflowId));
    },
    openWorkflowRun(workflowId: string, runId: string) {
      void navigate(studioPath.workflowRun(orgId, workflowId, runId));
    },
    openSpawn(projectId: string, threadId: string, spawnId: string) {
      void navigate(studioPath.spawn(orgId, projectId, threadId, spawnId));
    },
    openTerminal(projectId: string, sessionId: string) {
      void navigate(studioPath.terminal(orgId, projectId, sessionId));
    },
    openSettings(category?: WindowSettingsCategory, replace = false) {
      void navigate(studioPath.settings(orgId, category), { replace });
    },
  };
}
