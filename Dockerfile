# v0.8.1

# Base node image
FROM node:20-alpine AS node

# Install jemalloc
RUN apk add --no-cache jemalloc
RUN apk add --no-cache python3 py3-pip uv

# Set environment variable to use jemalloc
ENV LD_PRELOAD=/usr/lib/libjemalloc.so.2

# Add `uv` for extended MCP support
COPY --from=ghcr.io/astral-sh/uv:0.6.13 /uv /uvx /bin/
RUN uv --version

RUN mkdir -p /app && chown node:node /app
WORKDIR /app

USER node

COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node api/package.json ./api/package.json
COPY --chown=node:node client/package.json ./client/package.json
COPY --chown=node:node packages/data-provider/package.json ./packages/data-provider/package.json
COPY --chown=node:node packages/data-schemas/package.json ./packages/data-schemas/package.json
COPY --chown=node:node packages/api/package.json ./packages/api/package.json

RUN \
    # Allow mounting of these files, which have no default
    touch .env ; \
    # Create directories for the volumes to inherit the correct permissions
    mkdir -p /app/client/public/images /app/api/logs /app/uploads ; \
    npm config set fetch-retry-maxtimeout 600000 ; \
    npm config set fetch-retries 5 ; \
    npm config set fetch-retry-mintimeout 15000 ; \
    npm ci --no-audit

COPY --chown=node:node . .

RUN \
    # React client build
    NODE_OPTIONS="--max-old-space-size=2048" npm run frontend; \
    npm prune --production; \
    npm cache clean --force

# Add branding
# Our branding should be in our fork.
#COPY ../../files/branding/network-ninja-logo.svg client/public/assets/logo.svg
#COPY ../../files/branding/favicon*png client/public/assets/

# Install MCP servers
#USER root
#RUN npm install @modelcontextprotocol/server-brave-search @modelcontextprotocol/server-google-maps mongodb-mcp-server@latest

# Install Python and dependencies on Alpine
#RUN apk add --no-cache python3 py3-pip py3-virtualenv gcc python3-dev musl-dev

# Create directory for virtual environment
#RUN mkdir -p /opt/venv && chown -R node:node /opt/venv

# Switch to node user for Python setup
USER node

# Create virtual environment as node user
#RUN python3 -m venv /opt/venv && mkdir -p /app/mcp/MainEvent

# Set environment variables for the virtual environment
#ENV VIRTUAL_ENV="/opt/venv"
#ENV PATH="$VIRTUAL_ENV/bin:$PATH"

# These files are from the mcp github repository.
#COPY ./tmp/mcp /app/mcp/MainEvent

# Install MCP SDK with CLI and requests library
#RUN pip install --no-cache-dir -r /app/mcp/MainEvent/requirements.txt

# Set working directory
WORKDIR /app

# React client build
ENV NODE_OPTIONS="--max-old-space-size=2048"
RUN npm run frontend

# Node API setup
EXPOSE 3080
ENV HOST=0.0.0.0
CMD ["npm", "run", "backend"]