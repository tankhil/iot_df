FROM python:3.12.16-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONPATH=/workspace/backend:/workspace:/app

# Temporary: apply Debian security fixes not yet in the pinned base image.
# Remove once a Dependabot base-image bump already contains these versions.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends --only-upgrade \
        libpam0g libpam-modules libpam-modules-bin libpam-runtime libzstd1 zlib1g; \
    rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
ARG APP_UID=1000
ARG APP_GID=1000
RUN set -eux; \
    test "${APP_UID}" != "0"; \
    test "${APP_GID}" != "0"; \
    if ! getent group "${APP_GID}" >/dev/null; then \
        groupadd --gid "${APP_GID}" appgroup; \
    fi; \
    useradd --create-home --uid "${APP_UID}" --gid "${APP_GID}" --shell /usr/sbin/nologin appuser; \
    mkdir -p /app/models; \
    chown -R "${APP_UID}:${APP_GID}" /app/models
COPY backend/requirements.lock /workspace/backend/requirements.lock
RUN python -m pip install --no-cache-dir --require-hashes -r /workspace/backend/requirements.lock
COPY backend/build-requirements.lock /workspace/backend/build-requirements.lock
RUN python -m pip install --no-cache-dir --require-hashes -r /workspace/backend/build-requirements.lock
COPY backend /workspace/backend
RUN python -m pip install --no-cache-dir --no-build-isolation --no-deps /workspace/backend; \
    python -m pip uninstall -y setuptools
COPY simulator /workspace/simulator
COPY scripts /workspace/scripts
WORKDIR /workspace/backend
USER ${APP_UID}:${APP_GID}
