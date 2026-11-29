"use client";

import { useState } from "react";
import { useSoulStore } from "@/store/soulStore";
import { cn } from "@/lib/utils";
import {
  Badge,
  Button,
  IconButton,
  Input,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  SettingsPageLayout,
  SettingsRow,
  Textarea,
} from "@/design-system";
import type { PersonalityTrait } from "@shadow/shared";
import {
  User,
  Sparkles,
  MessageSquare,
  Shield,
  Lightbulb,
  Plus,
  Trash2,
  RotateCcw,
  Pencil,
  Check,
  X,
  Eye,
  EyeOff,
} from "lucide-react";

const CATEGORY_CONFIG: Record<
  PersonalityTrait["category"],
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  personality: { label: "Personalidade", icon: User, color: "text-primary" },
  preferences: { label: "Preferências", icon: Sparkles, color: "text-warning" },
  style: { label: "Estilo", icon: MessageSquare, color: "text-success" },
  principles: { label: "Princípios", icon: Shield, color: "text-destructive" },
  context: { label: "Contexto", icon: Lightbulb, color: "text-info" },
};

const SOURCE_LABELS: Record<string, string> = {
  user: "Manual",
  auto: "Auto",
  inferred: "Inferido",
};

const CATEGORY_OPTIONS = (Object.keys(CATEGORY_CONFIG) as PersonalityTrait["category"][]).map(
  (cat) => ({
    value: cat,
    label: CATEGORY_CONFIG[cat].label.slice(0, 5),
  }),
);

/**
 * Tab Soul/Personalidade — Traços, preferências, estilo.
 */
export function SoulTab() {
  const {
    traits,
    preferences,
    agentName,
    customPrompt,
    autoEvolve,
    addTrait,
    removeTrait,
    addPreference,
    removePreference,
    setAgentName,
    setCustomPrompt,
    setAutoEvolve,
    resetToDefaults,
  } = useSoulStore();

  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(agentName);
  const [showAddTrait, setShowAddTrait] = useState(false);
  const [newTrait, setNewTrait] = useState({
    category: "personality" as PersonalityTrait["category"],
    label: "",
    value: "",
  });
  const [showAddPref, setShowAddPref] = useState(false);
  const [newPref, setNewPref] = useState({ key: "", value: "", category: "behavior" as const });
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const toggleExpanded = (id: string) => setExpandedId((prev) => (prev === id ? null : id));

  // Agrupar traços por categoria
  const grouped = traits.reduce(
    (acc, trait) => {
      if (!acc[trait.category]) acc[trait.category] = [];
      acc[trait.category].push(trait);
      return acc;
    },
    {} as Record<string, PersonalityTrait[]>,
  );

  return (
    <SettingsPageLayout title="Personalidade" subtitle="Traços, preferências e estilo do agente.">
      {/* Nome e configuração geral */}
      <div className="px-3 space-y-3">
        {/* Nome do agente */}
        <div>
          <SectionHeader size="md" className="mb-1.5">
            Identidade
          </SectionHeader>
          <div className="flex items-center gap-2">
            {editingName ? (
              <>
                <Input
                  value={tempName}
                  onChange={(e) => setTempName(e.target.value)}
                  className="flex-1"
                  ref={(el) => { if (el) el.focus(); }}
                />
                <IconButton
                  size="xs"
                  variant="ghost"
                  onClick={() => { setAgentName(tempName); setEditingName(false); }}
                  className="text-success hover:bg-success/10"
                  aria-label="Confirmar nome"
                >
                  <Check className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton
                  size="xs"
                  variant="destructive"
                  onClick={() => { setTempName(agentName); setEditingName(false); }}
                  aria-label="Cancelar edição"
                >
                  <X className="h-3.5 w-3.5" />
                </IconButton>
              </>
            ) : (
              <>
                <span className="text-xs text-foreground font-medium">{agentName}</span>
                <IconButton
                  size="xs"
                  variant="muted"
                  onClick={() => { setTempName(agentName); setEditingName(true); }}
                  aria-label="Editar nome"
                >
                  <Pencil className="h-3 w-3" />
                </IconButton>
              </>
            )}
          </div>
        </div>

        {/* Auto-evolução */}
        <SettingsRow
          icon={Sparkles}
          label="Auto-evolução"
          description="Permitir que o Shadow evolua traços automaticamente"
          checked={autoEvolve}
          onChange={setAutoEvolve}
          className="-mx-3"
        />
      </div>

      {/* Traços por categoria */}
      {Object.entries(CATEGORY_CONFIG).map(([cat, cfg]) => {
        const catTraits = grouped[cat] || [];
        const Icon = cfg.icon;

        return (
          <div key={cat}>
            <div className="flex items-center justify-between px-3 mb-1.5">
              <div className="flex items-center gap-1.5">
                <Icon className={cn("h-3.5 w-3.5", cfg.color)} />
                <SectionHeader size="sm">
                  {cfg.label}
                </SectionHeader>
                <span className="text-xs text-muted-foreground">({catTraits.length})</span>
              </div>
            </div>

            <div className="space-y-1 px-1">
              {catTraits.map((trait) => {
                const isOpen = expandedId === trait.id;
                return (
                  <div
                    key={trait.id}
                    className="rounded-lg bg-card/30 border border-border/50 group overflow-hidden"
                  >
                    <div className="flex items-start gap-2 px-3 py-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-foreground font-medium">{trait.label}</span>
                          <Badge variant="outline" className="text-xs px-1 py-0">
                            {SOURCE_LABELS[trait.source]}
                          </Badge>
                        </div>
                        <span className="text-xs text-muted-foreground mt-0.5 block">{trait.value}</span>
                        {/* Barra de confiança */}
                        <div className="flex items-center gap-2 mt-1.5">
                          <ProgressBar progress={trait.confidence} className="flex-1" />
                          <span className="text-xs text-muted-foreground w-6 text-right">
                            {trait.confidence}%
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <IconButton
                          size="xs"
                          variant="ghost"
                          onClick={() => toggleExpanded(trait.id)}
                          className={isOpen ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground"}
                          aria-label="Ver dados armazenados"
                        >
                          {isOpen ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </IconButton>
                        <IconButton
                          size="xs"
                          variant="destructive"
                          onClick={() => removeTrait(trait.id)}
                          aria-label="Remover traço"
                        >
                          <Trash2 className="h-3 w-3" />
                        </IconButton>
                      </div>
                    </div>
                    {/* Painel de dados armazenados */}
                    {isOpen && (
                      <div className="px-3 pb-2.5 border-t border-border/40">
                        <SectionHeader size="sm" className="mt-2 mb-1">
                          Dados no localStorage
                        </SectionHeader>
                        <pre className="text-xs text-foreground/80 font-mono bg-code-block rounded-md px-2.5 py-2 overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">
                          {JSON.stringify(trait, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Adicionar traço */}
      <div className="px-3">
        {showAddTrait ? (
          <div className="p-3 rounded-lg bg-muted/20 border border-border space-y-2">
            <SegmentedControl
              value={newTrait.category}
              onChange={(val) => setNewTrait((s) => ({ ...s, category: val as PersonalityTrait["category"] }))}
              options={CATEGORY_OPTIONS}
              size="sm"
              fullWidth
            />
            <Input
              placeholder="Nome do traço"
              value={newTrait.label}
              onChange={(e) => setNewTrait((s) => ({ ...s, label: e.target.value }))}
            />
            <Textarea
              placeholder="Descrição do traço"
              value={newTrait.value}
              onChange={(e) => setNewTrait((s) => ({ ...s, value: e.target.value }))}
              rows={2}
              className="resize-none"
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setShowAddTrait(false)}>Cancelar</Button>
              <Button
                size="sm"
                onClick={() => {
                  if (newTrait.label && newTrait.value) {
                    addTrait({ category: newTrait.category, label: newTrait.label, value: newTrait.value, confidence: 70, source: "user" });
                    setNewTrait({ category: "personality", label: "", value: "" });
                    setShowAddTrait(false);
                  }
                }}
                disabled={!newTrait.label || !newTrait.value}
              >
                Adicionar
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowAddTrait(true)}
          >
            <Plus className="h-3 w-3" />
            Adicionar traço
          </Button>
        )}
      </div>

      {/* Preferências */}
      <div>
        <div className="flex items-center justify-between px-3 mb-1.5">
          <SectionHeader size="sm">
            Preferências do Usuário
          </SectionHeader>
        </div>
        <div className="space-y-1 px-1">
          {preferences.map((pref) => {
            const isOpen = expandedId === pref.id;
            return (
              <div key={pref.id} className="rounded-lg bg-card/30 border border-border/50 group overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-1.5">
                  <div className="flex-1 min-w-0">
                    <span className="text-xs text-muted-foreground">{pref.key}: </span>
                    <span className="text-xs text-foreground">{pref.value}</span>
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <IconButton
                      size="xs"
                      variant="ghost"
                      onClick={() => toggleExpanded(pref.id)}
                      className={isOpen ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground"}
                      aria-label="Ver dados armazenados"
                    >
                      {isOpen ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    </IconButton>
                    <IconButton
                      size="xs"
                      variant="destructive"
                      onClick={() => removePreference(pref.id)}
                      aria-label="Remover preferência"
                    >
                      <Trash2 className="h-3 w-3" />
                    </IconButton>
                  </div>
                </div>
                {isOpen && (
                  <div className="px-3 pb-2.5 border-t border-border/40">
                    <SectionHeader size="sm" className="mt-2 mb-1">
                      Dados no localStorage
                    </SectionHeader>
                    <pre className="text-xs text-foreground/80 font-mono bg-code-block rounded-md px-2.5 py-2 overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">
                      {JSON.stringify(pref, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="px-3 mt-2">
          {showAddPref ? (
            <div className="p-2 rounded-lg bg-muted/20 border border-border space-y-2">
              <Input
                placeholder="Chave (ex: linguagem)"
                value={newPref.key}
                onChange={(e) => setNewPref((s) => ({ ...s, key: e.target.value }))}
              />
              <Input
                placeholder="Valor (ex: TypeScript)"
                value={newPref.value}
                onChange={(e) => setNewPref((s) => ({ ...s, value: e.target.value }))}
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setShowAddPref(false)}>Cancelar</Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (newPref.key && newPref.value) {
                      addPreference({ key: newPref.key, value: newPref.value, category: newPref.category });
                      setNewPref({ key: "", value: "", category: "behavior" });
                      setShowAddPref(false);
                    }
                  }}
                  disabled={!newPref.key || !newPref.value}
                >
                  Adicionar
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowAddPref(true)}
            >
              <Plus className="h-3 w-3" />
              Adicionar preferência
            </Button>
          )}
        </div>
      </div>

      {/* Prompt customizado */}
      <div className="px-3">
        <SectionHeader size="sm" className="mb-1.5">
          Instruções Extras
        </SectionHeader>
        <Textarea
          placeholder="Instruções adicionais para o system prompt (opcional)"
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          rows={3}
          className="resize-none"
        />
      </div>

      {/* Reset */}
      <div className="px-3 pt-2 border-t border-border/50">
        <Button
          variant="ghost"
          size="sm"
          onClick={resetToDefaults}
          className="text-destructive hover:bg-destructive/10"
        >
          <RotateCcw className="h-3 w-3" />
          Resetar personalidade
        </Button>
      </div>
    </SettingsPageLayout>
  );
}
