from fastapi import FastAPI

from assistant.route import router as assistant_router
from evidence.filters import router as filters_router
from evidence.route import router as evidence_router
from guide import router

app = FastAPI(title="Doxa Hire AI")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(router)
app.include_router(assistant_router)
app.include_router(evidence_router)
app.include_router(filters_router)
