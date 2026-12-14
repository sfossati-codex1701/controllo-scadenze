FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 APP_MODE=production DATABASE_PATH=/data/scadenze.sqlite3
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && groupadd --system --gid 10001 casadei \
    && useradd --system --uid 10001 --gid casadei casadei \
    && mkdir /data && chown casadei:casadei /data
COPY --chown=10001:10001 app.py .
COPY --chown=10001:10001 static/ static/
USER casadei
EXPOSE 3000
HEALTHCHECK --interval=30s --start-period=15s --start-interval=2s --timeout=4s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3000/health', timeout=3).close()"]
CMD ["gunicorn", "app:create_app()", "--bind", "0.0.0.0:3000", "--workers", "2", "--threads", "4"]
