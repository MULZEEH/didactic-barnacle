FROM python:3.12-slim

WORKDIR /app

# glpk solver (required by COBRApy's default CBC/GLPK interface)
RUN apt-get update && apt-get install -y --no-install-recommends \
    glpk-utils libglpk-dev coinor-cbc \
    libexpat1 curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000
CMD ["python", "main.py"]