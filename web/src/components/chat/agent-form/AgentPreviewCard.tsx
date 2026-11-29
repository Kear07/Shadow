"use client";

import { memo, useState } from "react";
import { Card, CardBody, Input, Textarea, FormField, StepIndicator } from "@/design-system";
import { Camera } from "lucide-react";
import { AgentAvatarPicker } from "./AgentAvatarPicker";

const MAX_NAME_LENGTH = 30;

interface AgentPreviewCardProps {
  name: string;
  onNameChange: (name: string) => void;
  role: string;
  onRoleChange: (role: string) => void;
  avatar: string;
  onAvatarChange: (avatar: string) => void;
  summary: string;
  onSummaryChange: (summary: string) => void;
  showValidation?: boolean;
}

export const AgentPreviewCard = memo(function AgentPreviewCard({
  name,
  onNameChange,
  role,
  onRoleChange,
  avatar,
  onAvatarChange,
  summary,
  onSummaryChange,
  showValidation,
}: AgentPreviewCardProps) {
  const [nameFocused, setNameFocused] = useState(false);

  const nameError =
    showValidation && !name.trim() ? "Nome é obrigatório" : undefined;
  const roleError =
    showValidation && !role.trim() ? "Especialidade é obrigatória" : undefined;

  return (
    <Card variant="glass">
      <CardBody className="p-4">
        <StepIndicator step={1} label="Identidade" subtitle="— como ele se apresenta" className="mb-3" />

        <div className="space-y-3">
          {/* ── Avatar + Name/Role row ── */}
          <div className="flex items-start gap-3">
            <div className="relative group" data-tour="avatar">
              <AgentAvatarPicker
                value={avatar}
                onChange={onAvatarChange}
                name={name}
              />
              <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-background border border-border flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none">
                <Camera className="w-2.5 h-2.5 text-muted-foreground" />
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-2" data-tour="name-role">
              <FormField label="Nome" required error={nameError}>
                <div className="relative">
                  <Input
                    data-testid="agent-name-input"
                    type="text"
                    value={name}
                    onChange={(e) =>
                      onNameChange(e.target.value.slice(0, MAX_NAME_LENGTH))
                    }
                    onFocus={() => setNameFocused(true)}
                    onBlur={() => setNameFocused(false)}
                    placeholder="Ex: Oráculo dos Sistemas"
                    className="font-semibold"
                  />
                  {nameFocused && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground/40 tabular-nums">
                      {name.length}/{MAX_NAME_LENGTH}
                    </span>
                  )}
                </div>
              </FormField>

              <FormField
                label="Especialidade"
                required
                error={roleError}
                description={
                  roleError ? undefined : "Área de atuação principal"
                }
              >
                <Input
                  data-testid="agent-role-input"
                  type="text"
                  value={role}
                  onChange={(e) => onRoleChange(e.target.value)}
                  placeholder="Ex: Arquiteto de Software"
                />
              </FormField>
            </div>
          </div>

          {/* ── Summary ── */}
          <div data-tour="summary">
            <FormField
              label="Resumo"
              description="Aparece no card da sidebar e no contexto do agente."
            >
              <Textarea
                autoResize
                value={summary}
                onChange={(e) => onSummaryChange(e.target.value)}
                placeholder="Ex: Especialista em arquitetura distribuída, trade-offs e design patterns..."
                rows={2}
                className="leading-relaxed"
              />
            </FormField>
          </div>
        </div>
      </CardBody>
    </Card>
  );
});
