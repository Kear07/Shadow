"use client";

import { InlineTodoSummary, InlinePlanSummary, hasPlanStep } from "./ToolDetails";
import { AgentsPanel } from "./SubAgentCard";
import { PluginSuggestionCard } from "./PluginSuggestionCard";
import { SkillSuggestionCard } from "./SkillSuggestionCard";
import { QuestionChoice } from "./QuestionChoice";
import { deriveAnsweredQuestions } from "@/lib/question-utils";
import type { ToolStep, ChildSessionInfo } from "@shadow/shared";
import type { PluginSuggestionData, SkillSuggestionData } from "./useSuggestions";

interface PostBubbleWidgetsProps {
  toolSteps?: ToolStep[];
  isLastTodoMessage: boolean;
  hasSubAgents: boolean;
  childSessions?: Record<string, ChildSessionInfo>;
  onNavigateToChild?: (childSessionId: string) => void;
  pluginSuggestions: PluginSuggestionData[];
  skillSuggestions: SkillSuggestionData[];
  answeredQuestions: ReturnType<typeof deriveAnsweredQuestions>;
}

export function PostBubbleWidgets({
  toolSteps,
  isLastTodoMessage,
  hasSubAgents,
  childSessions,
  onNavigateToChild,
  pluginSuggestions,
  skillSuggestions,
  answeredQuestions,
}: Readonly<PostBubbleWidgetsProps>) {
  const hasTools = toolSteps && toolSteps.length > 0;

  return (
    <>
      {/* TodoList summary — só aparece na ÚLTIMA mensagem com todowrite */}
      {hasTools && toolSteps && (
        <InlineTodoSummary toolSteps={toolSteps} isLastTodoMessage={isLastTodoMessage} />
      )}

      {/* Sub-agents — timeline cards OUTSIDE the bubble, like prototype */}
      {hasSubAgents && toolSteps && (
        <AgentsPanel
          toolSteps={toolSteps}
          childSessions={childSessions}
          onNavigateToChild={onNavigateToChild}
        />
      )}

      {/* Plan summary — shows clickable plan chips for any message with plan tool calls */}
      {hasTools && toolSteps && hasPlanStep(toolSteps) && (
        <InlinePlanSummary toolSteps={toolSteps} />
      )}

      {/* Plugin suggestion cards — rendered below the message bubble */}
      {pluginSuggestions.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {pluginSuggestions.map((data) => (
            <PluginSuggestionCard key={data.pluginId} data={data} />
          ))}
        </div>
      )}

      {/* Skill suggestion cards — rendered below the message bubble */}
      {skillSuggestions.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {skillSuggestions.map((data) => (
            <SkillSuggestionCard key={data.skillId} data={data} />
          ))}
        </div>
      )}

      {/* Perguntas respondidas (derivadas dos tool steps persistidos) */}
      {answeredQuestions.length > 0 && (
        <div className="mt-1.5 space-y-1">
          {answeredQuestions.map((aq) => (
            <div key={aq.stepId} className="border border-border/30 rounded-lg overflow-hidden">
              {aq.questionsWithAnswers.map((qa, qi) => (
                <QuestionChoice
                  key={`${aq.stepId}-${qi}`}
                  question={qa.question}
                  options={qa.selectedAnswers.map((a) => ({ label: a, description: "" }))}
                  answered={true}
                  selectedAnswers={qa.selectedAnswers}
                  onSubmit={() => {}}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
