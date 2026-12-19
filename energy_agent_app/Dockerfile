FROM node:22-alpine
ARG BUILD_VERSION=0.3.0
ARG BUILD_ARCH=amd64
LABEL io.hass.version="${BUILD_VERSION}" io.hass.type="app" io.hass.arch="${BUILD_ARCH}"
WORKDIR /app
COPY start.cjs export.cjs ./
COPY runtime/ ./runtime/
CMD ["node", "start.cjs"]
