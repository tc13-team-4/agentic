from fastapi import FastAPI

from guide import router

app = FastAPI(title="Doxa Hire AI")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(router)
