import type { ComponentType } from "react";
import HistoryBlock from "../audit/history-block";
import PlanCard from "../interviews/plan-card";
import ChangeCard from "./change-card";
import FillCard from "./fill-card";
import type { Settled } from "./provider";

export type BlockProps = {
  /** Parse this before use. */
  data: unknown;
  /** Whether this is the newest reply. */
  latest: boolean;
  /** Set once the user has confirmed or dismissed an action card. */
  settled?: Settled;
  settle: (result: Settled) => void;
  /** Sends a choice value, shown to the user as the label. */
  choose: (value: string, label: string) => void;
};

/** One renderer for each block kind that a skill emits. */
export const renderers: Record<string, ComponentType<BlockProps>> = {
  campaign_history: HistoryBlock,
  interview_plan: PlanCard,
  staffing_change: ChangeCard,
  staffing_fill: FillCard,
};
