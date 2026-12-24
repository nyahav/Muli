# Downloads price files once and exits. Build from the repo root: docker build -f services/prices/Dockerfile .
FROM ghcr.io/astral-sh/uv:0.13.12 AS uv
FROM python:3.12-slim
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never PYTHONUNBUFFERED=1
COPY services/prices/pyproject.toml services/prices/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project --no-cache
COPY services/prices/src src
RUN uv sync --frozen --no-dev --no-editable --no-cache
USER nobody
CMD [".venv/bin/python", "-m", "muli_prices"]
