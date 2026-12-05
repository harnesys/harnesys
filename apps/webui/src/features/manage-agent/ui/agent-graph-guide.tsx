import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import type { ExprSuggestion } from '../model/agent-graph-help';
import {
  EXPR_ROOTS,
  EXPR_SYNTAX,
  GUIDE_SECTIONS,
  type GuideSection,
  guideNodeSections,
} from '../model/agent-graph-help';

export function AgentGraphGuide() {
  return (
    <div className="flex min-h-0 flex-col gap-3" data-testid="graph-guide">
      <Tabs defaultValue="basics" className="gap-2">
        <TabsList variant="line" className="w-full">
          <TabsTrigger value="basics" className="text-[11px]">
            Basics
          </TabsTrigger>
          <TabsTrigger value="expressions" className="text-[11px]">
            Expressions
          </TabsTrigger>
          <TabsTrigger value="nodes" className="text-[11px]">
            Nodes
          </TabsTrigger>
        </TabsList>
        <TabsContent value="basics">
          <Sections sections={GUIDE_SECTIONS} />
        </TabsContent>
        <TabsContent value="expressions">
          <Reference title="Variables" rows={EXPR_ROOTS} />
          <Reference title="Syntax" rows={EXPR_SYNTAX} />
        </TabsContent>
        <TabsContent value="nodes">
          <Sections sections={guideNodeSections()} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
function Sections({ sections }: { sections: GuideSection[] }) {
  return (
    <div className="flex flex-col gap-3">
      {sections.map((section) => (
        <section key={section.id}>
          <h3 className="mb-1 font-medium text-[12px]">{section.title}</h3>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="mb-1 text-[11px] text-muted-foreground leading-snug">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}
function Reference({ title, rows }: { title: string; rows: ExprSuggestion[] }) {
  return (
    <section className="mb-3">
      <h3 className="mb-1 font-medium text-[12px]">{title}</h3>
      <dl className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <div key={row.expr}>
            <dt className="font-mono text-[11px]">{row.expr}</dt>
            <dd className="text-[11px] text-muted-foreground leading-snug">{row.description}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
