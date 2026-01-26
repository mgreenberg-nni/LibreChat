#!/bin/bash

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${GREEN}🚀 Starting LibreChat Local Development Environment${NC}"
echo ""

# Step 1: Start RAG containers
echo -e "${YELLOW}📦 Starting RAG containers...${NC}"
docker compose -f rag.yml up -d

if [ $? -ne 0 ]; then
    echo -e "${RED}❌ Failed to start RAG containers${NC}"
    exit 1
fi

# Step 2: Wait for RAG API to be ready
echo -e "${YELLOW}⏳ Waiting for RAG API to be ready...${NC}"
MAX_ATTEMPTS=30
ATTEMPT=0

while [ $ATTEMPT -lt $MAX_ATTEMPTS ]; do
    if curl -s http://localhost:8000/health > /dev/null 2>&1 || \
       curl -s http://localhost:8000/docs > /dev/null 2>&1 || \
       docker logs librechat-rag_api-1 2>&1 | grep -q "Application startup complete"; then
        echo -e "${GREEN}✅ RAG API is ready!${NC}"
        break
    fi
    
    ATTEMPT=$((ATTEMPT + 1))
    echo -e "   Attempt $ATTEMPT/$MAX_ATTEMPTS..."
    sleep 2
done

if [ $ATTEMPT -eq $MAX_ATTEMPTS ]; then
    echo -e "${RED}❌ RAG API failed to start within timeout${NC}"
    echo -e "${YELLOW}📋 Recent RAG API logs:${NC}"
    docker logs librechat-rag_api-1 --tail 20
    exit 1
fi

# Step 3: Check if MongoDB is running (for local dev)
echo ""
echo -e "${YELLOW}🔍 Checking MongoDB...${NC}"
if ! docker ps | grep -q "chat-mongodb-test"; then
    echo -e "${YELLOW}⚠️  MongoDB container not running. Starting main docker-compose services...${NC}"
    docker compose up -d mongodb meilisearch
    sleep 5
fi

# Step 4: Start LibreChat backend
echo ""
echo -e "${GREEN}🎯 Starting LibreChat backend in development mode...${NC}"
echo -e "${YELLOW}📝 Logs will appear below. Press Ctrl+C to stop.${NC}"
echo ""

npm run backend:dev
