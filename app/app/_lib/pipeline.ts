import { usePersisted } from "./settings-store";
import type { Opportunity } from "@/_types";

/** The pipeline's stages, as set in Settings → Pipeline & Stages. Everything that shows or groups deals reads them from here. */
export type Stage = { id: string; name: string; probability: number; color: string; /** "won" closes a deal as a win. Set in the database; the Settings screen cannot change it. */ kind?: "open" | "won" | "lost" };

export const COLOURS: Record<string, string> = { Green: "#08bf68", Teal: "#14b8a6", Blue: "#3b8fdc", Amber: "#e0a02a", Orange: "#f97316", Red: "#d9534f", Purple: "#8b5cf6", Grey: "#8e9a9c" };

export const DEFAULT_STAGES: Stage[] = [
  { id: "g1", name: "Lead", probability: 10, color: COLOURS.Grey },
  { id: "g2", name: "Qualified", probability: 30, color: COLOURS.Blue },
  { id: "g3", name: "Proposal", probability: 50, color: COLOURS.Amber },
  { id: "g4", name: "Negotiation", probability: 75, color: COLOURS.Orange },
  { id: "g5", name: "Won", probability: 100, color: COLOURS.Green, kind: "won" },
];

export const usePipelineStages = (): Stage[] => {
  const [stages] = usePersisted<Stage[]>("stages", DEFAULT_STAGES);
  return stages.length ? stages : DEFAULT_STAGES;
};

/** A stage is a win when the database says so; browser-stored stages from before that existed fall back on the name. */
export const isWon = (stage: Stage | undefined) => Boolean(stage && (stage.kind ? stage.kind === "won" : stage.name === "Won"));

/** The column a deal belongs in. A deal whose stage is not in the list (a moment after a rename) shows in the first column. */
export const columnOf = (stages: Stage[], deal: Pick<Opportunity, "stage">) => (stages.some(s => s.name === deal.stage) ? deal.stage : stages[0]?.name ?? deal.stage);

export const stageNamed = (stages: Stage[], name: string) => stages.find(s => s.name === name);
export const isOpen = (stages: Stage[], deal: Pick<Opportunity, "stage">) => !isWon(stageNamed(stages, deal.stage));

/** Total value of deals still in play. */
export const openValue = (stages: Stage[], deals: Opportunity[]) => deals.filter(d => isOpen(stages, d)).reduce((sum, d) => sum + d.value, 0);
/** Value of each deal times its stage's chance to close. */
export const weightedValue = (stages: Stage[], deals: Opportunity[]) => deals.reduce((sum, d) => sum + d.value * ((stageNamed(stages, d.stage)?.probability ?? 0) / 100), 0);
