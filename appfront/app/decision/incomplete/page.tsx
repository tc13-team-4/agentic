import { redirect } from "next/navigation";

export default function DecisionIncompleteRedirect() {
  redirect("/decision/compare");
}
