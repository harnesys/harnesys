import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { Components } from 'react-markdown';
import { useNavigate } from 'react-router';
import { useProjects } from '@/entities/project';
import { getActiveOrgId } from '@/shared/api/active-org';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import { setPendingReveal } from '@/widgets/file-pane/model/definition-reveal';
import { openFile } from './open-ide';

export function useFileLinkComponents(): Components {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const projects = useProjects().data;

  return useMemo<Components>(() => {
    function intercepts(href: string | undefined): boolean {
      return href !== undefined && hostHrefOf(href) !== null;
    }

    async function matchProjectRoot(
      abs: string,
    ): Promise<{ projectId: string; relPath: string } | null> {
      const located = await Promise.allSettled(
        (projects ?? []).map(async (project) => {
          const location = await queryClient.fetchQuery({
            queryKey: sourceLocationQueryKey(project.id),
            queryFn: () => getSourceLocation(project.id),
          });
          if (!location || location.path === null) {
            throw new Error(`Source location unavailable for project ${project.id}`);
          }
          return { projectId: project.id, root: location.path };
        }),
      );
      let best: { projectId: string; root: string } | null = null;
      for (const item of located) {
        if (item.status !== 'fulfilled' || !insideRoot(abs, item.value.root)) {
          continue;
        }
        if (!best || item.value.root.length > best.root.length) {
          best = item.value;
        }
      }
      if (!best) {
        return null;
      }
      const relPath = abs.slice(best.root.length).replace(/^\//, '');
      return { projectId: best.projectId, relPath };
    }

    async function openHostFile(href: string): Promise<void> {
      const target = hostHrefOf(href);
      const orgId = getActiveOrgId();
      if (!target || !orgId) {
        return;
      }
      const match = await matchProjectRoot(target.path);
      if (!match) {
        toast.add({ title: 'File is outside connected sources' });
        return;
      }
      if (target.line !== undefined) {
        setPendingReveal({ path: match.relPath, lineNumber: target.line, column: 1 });
      }
      openFile({ source: 'project', projectId: match.projectId, path: match.relPath });
      void navigate(studioPath.file(orgId, match.projectId, match.relPath));
    }

    return {
      a: ({ node, children, href, ...rest }) => (
        <a
          {...rest}
          href={href}
          onClick={(event) => {
            if (!intercepts(href)) {
              return;
            }
            event.preventDefault();
            void openHostFile(href ?? '');
          }}
        >
          {children}
        </a>
      ),
    };
  }, [navigate, projects, queryClient]);
}

function hostHrefOf(href: string): { path: string; line?: number } | null {
  const lineMatch = /:(\d+)$/.exec(href);
  const raw = lineMatch ? href.slice(0, -lineMatch[0].length) : href;
  const lineNumber = lineMatch ? Number(lineMatch[1]) : undefined;
  const line = lineNumber !== undefined && lineNumber > 0 ? lineNumber : undefined;
  if (raw.startsWith('file://')) {
    try {
      return {
        path: decodeURIComponent(new URL(raw).pathname),
        ...(line === undefined ? {} : { line }),
      };
    } catch {
      return null;
    }
  }
  if (!raw.startsWith('/')) {
    return null;
  }
  return { path: raw, ...(line === undefined ? {} : { line }) };
}

function insideRoot(abs: string, root: string): boolean {
  const normalized = root.endsWith('/') ? root : `${root}/`;
  return abs === root || abs.startsWith(normalized);
}
