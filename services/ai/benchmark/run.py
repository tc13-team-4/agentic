"""Ask every labeled question through the real service and report the results.

Started by the `retrieval_benchmark` test of services/api, which imports and
indexes the CVs and serves the API. Exits with 1 when a result is
worse than the levels below.
"""

import argparse
import os
import statistics
import time
from pathlib import Path
from typing import Any

import httpx
from fastapi.testclient import TestClient

from benchmark.corpus import cases, cvs, pdf
from benchmark.score import Score, score
from evidence import route
from main import app

REPEATS = 3
# A worse result fails CI, which runs without BGE-M3. Tighten these when the
# search improves.
LEAST_PRECISION = 0.95
LEAST_RECALL = 0.92
MOST_UNSUPPORTED = 0
MOST_MISSED = 6


class Service:
    """The AI service in this process, in front of the running API."""

    def __init__(self, api: str, campaign: str) -> None:
        route.api_client = lambda authorization: httpx.AsyncClient(
            base_url=api, headers={"Authorization": authorization}, timeout=15
        )
        self.campaign = campaign
        self.client = TestClient(app)

    def post(self, path: str, user: str, body: dict[str, Any]) -> tuple[int, Any]:
        response = self.client.post(
            "/evidence/" + path,
            headers={
                "X-Doxa-Service": os.environ["DOXA_ASSISTANT_TOKEN"],
                "Authorization": f"Bearer {user}",
            },
            json={"campaign": self.campaign, **body},
        )
        return response.status_code, response.json()

    def ask(self, user: str, question: str) -> dict[str, Any]:
        """As the campaign page does: read the filters, then search with them."""
        asked = {"question": question}
        status, filters = self.post("filters", user, asked)
        assert status == 200, status
        status, reply = self.post("search", user, asked | filters)
        assert status == 200, status
        results: dict[str, Any] = reply["results"]
        return results


def measure(
    service: Service, user: str, embedder: str
) -> tuple[list[Score], list[float]]:
    os.environ["DOXA_EMBEDDER"] = embedder
    route.embedder.cache_clear()
    corpus = cvs()
    files = {name: pdf(lines) for name, lines in corpus.items()}
    service.ask(user, "warm up")
    scores, seconds = [], []
    for case in cases():
        for _ in range(REPEATS):
            start = time.perf_counter()
            results = service.ask(user, case.question)
            seconds.append(time.perf_counter() - start)
        scores.append(score(case, results, corpus, files))
    return scores, seconds


def ratio(part: int, whole: int) -> float:
    return part / whole if whole else 1.0


def precision(scores: list[Score]) -> float:
    return ratio(sum(s.relevant_cited for s in scores), sum(s.cited for s in scores))


def recall(scores: list[Score]) -> float:
    return ratio(
        sum(s.labeled_found for s in scores), sum(len(s.case.relevant) for s in scores)
    )


def unsupported(scores: list[Score]) -> int:
    return sum(len(s.unsupported) for s in scores)


def missed(scores: list[Score]) -> int:
    return sum(len(s.missed) for s in scores)


def worse(name: str, scores: list[Score]) -> bool:
    if any(s.citation_errors for s in scores) or unsupported(scores) > MOST_UNSUPPORTED:
        return True
    return name != "bge-m3" and (
        precision(scores) < LEAST_PRECISION
        or recall(scores) < LEAST_RECALL
        or missed(scores) > MOST_MISSED
    )


def share(value: float) -> str:
    return f"{value:.0%}"


def table(head: list[str], rows: list[list[str]]) -> str:
    lines = [head, ["---"] * len(head), *rows]
    return "\n".join("| " + " | ".join(line) + " |" for line in lines)


def summary(runs: dict[str, tuple[list[Score], list[float]]]) -> str:
    rows = []
    for name, (scores, seconds) in runs.items():
        claims = sum(len(s.claimed) for s in scores)
        cited = sum(s.cited for s in scores)
        rows.append(
            [
                name,
                share(precision(scores)),
                share(recall(scores)),
                f"{sum(s.citation_errors for s in scores)} of {cited}",
                f"{unsupported(scores)} of {claims}",
                str(missed(scores)),
                f"{statistics.median(seconds) * 1000:.0f} ms",
                f"{statistics.quantiles(seconds, n=20)[-1] * 1000:.0f} ms",
            ]
        )
    head = ["Search", "Precision", "Recall", "Citation errors"]
    head += ["Unsupported claims", "Missed CVs", "Median", "95th percentile"]
    return table(head, rows)


def by_type(scores: list[Score]) -> str:
    rows = []
    for kind in dict.fromkeys(s.case.type for s in scores):
        group = [s for s in scores if s.case.type == kind]
        labeled = sum(len(s.case.relevant) for s in group)
        rows.append(
            [
                kind,
                str(len(group)),
                share(precision(group))
                if sum(s.cited for s in group)
                else "none cited",
                share(recall(group)) if labeled else "none labeled",
                str(unsupported(group)),
                str(missed(group)),
            ]
        )
    head = ["Type", "Cases", "Precision", "Recall", "Unsupported claims", "Missed CVs"]
    return table(head, rows)


def by_case(scores: list[Score]) -> str:
    rows = [
        [
            s.case.id,
            s.case.question,
            f"{s.relevant_cited}/{s.cited}",
            f"{s.labeled_found}/{len(s.case.relevant)}",
            ", ".join(s.unsupported) or "none",
            ", ".join(s.missed) or "none",
        ]
        for s in scores
    ]
    head = ["Case", "Question", "Relevant citations", "Labels found"]
    return table([*head, "Unsupported claims", "Missed CVs"], rows)


def report(
    runs: dict[str, tuple[list[Score], list[float]]], embedder: str, denied: list[str]
) -> str:
    scores = runs[embedder][0]
    languages = [s.case.language for s in scores]
    meaning = (
        "BGE-M3 ran locally, so these numbers include search by meaning."
        if embedder == "bge-m3"
        else "**Search by meaning was not measured.** `hash-1` is a stand-in that "
        "matches shared words only. Run the benchmark with BGE-M3 to measure it."
    )
    return f"""# Retrieval benchmark

Generated by the command in the README. Every number comes from that run. Do not
edit by hand.

{len(scores)} questions ({languages.count("en")} English, {languages.count("fr")} \
French) over {len(cvs())} synthetic CVs. Each run goes through PDF extraction, the
index, the filters read from the question and the search.

{summary(runs)}

“Keywords only” is the search without an embedder.

- Precision: cited passages that contain a labeled line.
- Recall: labeled lines that a citation contains.
- Citation error: the page, section, quote or highlight differs from the PDF.
- Unsupported claim: a CV shown as matching that no single job, course or project
  supports.
- Missed CV: a CV that supports the question but is not shown as matching.
- Latency: question to cited results, {REPEATS} runs per question, one user, on the
  machine that ran the benchmark.

## Access

{chr(10).join("- " + line for line in denied)}

## By type of question, {embedder}

{by_type(scores)}

## By question, {embedder}

{by_case(scores)}

## Limits

- {meaning}
- The CVs are short, clean and written for this test. Scans, columns and tables are
  not covered. Results on real CVs can be lower.
- One person's reading set the labels, in `services/ai/benchmark/cases.toml`.
- The rules that read a question and the BGE-M3 similarity floor were set with
  these questions, so other questions can do worse.
- A search shows at most 12 passages and 3 per CV, which caps recall on broad
  questions.
- Summaries written by Qwen were not measured.
- Relevance is not a hiring judgment: nothing here rates a candidate.
"""


def refusals(service: Service, outsiders: dict[str, str]) -> list[str]:
    """Callers without access get a refusal and no evidence."""
    lines = []
    for name, user in outsiders.items():
        for path in ("filters", "search"):
            status, body = service.post(path, user, {"question": "Power BI"})
            assert status in (403, 404), f"{name} got {status} from {path}"
            assert set(body) == {"detail"}, f"{name} received content"
        lines.append(f"{name}: refused with {status}, nothing returned.")
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", required=True)
    parser.add_argument("--campaign", required=True)
    parser.add_argument("--reader", required=True)
    parser.add_argument("--other-recruiter", required=True)
    parser.add_argument("--manager", required=True)
    parser.add_argument("--embedder", choices=["hash-1", "bge-m3"], default="hash-1")
    parser.add_argument("--report", type=Path)
    options = parser.parse_args()
    os.environ["DOXA_ASSISTANT_TOKEN"] = "benchmark"
    os.environ["DOXA_EVIDENCE_SUMMARY"] = "off"
    service = Service(options.api, options.campaign)
    denied = refusals(
        service,
        {
            "Another campaign's recruiter": options.other_recruiter,
            "A department manager": options.manager,
        },
    )
    runs = {
        name: measure(service, options.reader, embedder)
        for name, embedder in [
            ("keywords only", "off"),
            (options.embedder, options.embedder),
        ]
    }
    text = report(runs, options.embedder, denied)
    if options.report:
        options.report.write_text(text, "utf-8")
    print(text)
    failed = [name for name, (scores, _) in runs.items() if worse(name, scores)]
    if failed:
        print("Below the accepted level: " + ", ".join(failed))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
