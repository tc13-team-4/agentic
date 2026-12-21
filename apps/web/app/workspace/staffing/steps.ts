import {
  BriefcaseBusiness,
  MapPin,
  ListChecks,
  type LucideIcon,
} from "lucide-react";
import type { StaffingRequest } from "./schema";
import { HiringNeed, Requirements } from "./details";
import { Vacancies } from "./vacancies";

export const steps = [
  {
    id: "need",
    Icon: BriefcaseBusiness,
    title: "Hiring need",
    description:
      "Describe the role, why it’s needed and when you want to fill it.",
    fields: ["jobTitle", "department", "justification", "targetDate"],
    Content: HiringNeed,
  },
  {
    id: "vacancies",
    Icon: MapPin,
    title: "Vacancies",
    description:
      "Add one row per location. All locations share the same target date and requirements.",
    fields: ["vacancies"],
    Content: Vacancies,
  },
  {
    id: "requirements",
    Icon: ListChecks,
    title: "Requirements",
    description: "These responsibilities and skills apply to every location.",
    fields: ["responsibilities", "essential", "preferred", "trainable"],
    Content: Requirements,
  },
] satisfies {
  id: "need" | "vacancies" | "requirements";
  Icon: LucideIcon;
  title: string;
  description: string;
  fields: (keyof StaffingRequest)[];
  Content: React.ComponentType;
}[];
