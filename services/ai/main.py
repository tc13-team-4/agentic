from fastapi import FastAPI

app = FastAPI(title="Doxa Hire AI")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
