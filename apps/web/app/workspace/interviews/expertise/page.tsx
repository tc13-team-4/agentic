import "../interviews.css";
import { EmptyState } from "@doxa/ui";
import { Frame } from "../../audit/frame";
import { myExpertise } from "../load";
import ExpertiseForm from "./form";

export default async function ExpertisePage() {
  const result = await myExpertise();
  return (
    <Frame>
      <h1>Expertise and availability</h1>
      {"data" in result ? (
        <ExpertiseForm initial={result.data} />
      ) : (
        <div role="status">
          {result.status === 403 ? (
            <EmptyState title="Not available to your account">
              Only assessors keep expertise and availability.
            </EmptyState>
          ) : (
            <EmptyState title="Expertise unavailable">
              Refresh to try again shortly.
            </EmptyState>
          )}
        </div>
      )}
    </Frame>
  );
}
