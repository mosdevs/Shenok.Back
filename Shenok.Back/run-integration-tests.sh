#!/bin/bash
set -euo pipefail

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}=== Shenok.Back Integration Test Runner ===${NC}"
echo ""

# Check if running as root (recommended for Docker)
if [ "$EUID" -ne 0 ]; then
    echo -e "${YELLOW}Warning: Not running as root. Docker may need sudo.${NC}"
fi

# Check Docker
echo -e "${GREEN}Checking Docker...${NC}"
if ! command -v docker &> /dev/null; then
    echo -e "${RED}Docker not found. Installing...${NC}"
    curl -fsSL https://get.docker.com | sh
    systemctl enable docker
    systemctl start docker
fi

docker --version
docker compose version

# Check .NET SDK
echo -e "${GREEN}Checking .NET SDK...${NC}"
if ! command -v dotnet &> /dev/null; then
    echo -e "${RED}.NET SDK not found. Installing .NET 10...${NC}"
    # Add Microsoft package repository
    wget https://packages.microsoft.com/config/ubuntu/$(lsb_release -rs)/packages-microsoft-prod.deb -O packages-microsoft-prod.deb
    dpkg -i packages-microsoft-prod.deb
    rm packages-microsoft-prod.deb
    apt-get update
    apt-get install -y dotnet-sdk-10.0
else
    dotnet --version
fi

# Check if solution exists
SOLUTION_PATH="/opt/shenok-back/Shenok.Back.slnx"
if [ ! -f "$SOLUTION_PATH" ]; then
    echo -e "${RED}Solution not found at $SOLUTION_PATH${NC}"
    echo "Please copy the Shenok.Back solution to /opt/shenok-back/ first"
    exit 1
fi

cd /opt/shenok-back

# Restore
echo -e "${GREEN}Restoring packages...${NC}"
dotnet restore Shenok.Back.slnx

# Build
echo -e "${GREEN}Building solution...${NC}"
dotnet build Shenok.Back.slnx --configuration Release --no-restore

# Run integration tests only
echo -e "${GREEN}Running integration tests (Docker required)...${NC}"
echo -e "${YELLOW}This will start PostgreSQL and RabbitMQ containers via Testcontainers${NC}"
echo ""

# Run Identity Integration Tests
echo -e "${GREEN}=== Identity Integration Tests ===${NC}"
dotnet test tests/Identity/Shenok.Back.IdentityService.IntegrationTests/Shenok.Back.IdentityService.IntegrationTests.csproj \
    --configuration Release \
    --no-build \
    --logger "console;verbosity=normal" \
    --filter "FullyQualifiedName~IntegrationTests" \
    2>&1 | tee /tmp/identity-integration-tests.log

IDENTITY_EXIT=${PIPESTATUS[0]}

# Run Content Infrastructure Tests
echo -e "${GREEN}=== Content Infrastructure Tests ===${NC}"
dotnet test tests/Content/Shenok.Back.ContentService.Infrastructure.Tests/Shenok.Back.ContentService.Infrastructure.Tests.csproj \
    --configuration Release \
    --no-build \
    --logger "console;verbosity=normal" \
    2>&1 | tee /tmp/content-infrastructure-tests.log

CONTENT_EXIT=${PIPESTATUS[0]}

# Run Engagement Infrastructure Tests
echo -e "${GREEN}=== Engagement Infrastructure Tests ===${NC}"
dotnet test tests/Engagement/Shenok.Back.EngagementService.Infrastructure.Tests/Shenok.Back.EngagementService.Infrastructure.Tests.csproj \
    --configuration Release \
    --no-build \
    --logger "console;verbosity=normal" \
    2>&1 | tee /tmp/engagement-infrastructure-tests.log

ENGAGEMENT_EXIT=${PIPESTATUS[0]}

# Run Recognition Infrastructure Tests
echo -e "${GREEN}=== Recognition Infrastructure Tests ===${NC}"
dotnet test tests/Recognition/Shenok.Back.RecognitionService.Infrastructure.Tests/Shenok.Back.RecognitionService.Infrastructure.Tests.csproj \
    --configuration Release \
    --no-build \
    --logger "console;verbosity=normal" \
    2>&1 | tee /tmp/recognition-infrastructure-tests.log

RECOGNITION_EXIT=${PIPESTATUS[0]}

# Summary
echo ""
echo -e "${GREEN}=== TEST SUMMARY ===${NC}"
if [ $IDENTITY_EXIT -eq 0 ]; then
    echo -e "${GREEN}✓ Identity Integration Tests: PASSED${NC}"
else
    echo -e "${RED}✗ Identity Integration Tests: FAILED${NC}"
fi

if [ $CONTENT_EXIT -eq 0 ]; then
    echo -e "${GREEN}✓ Content Infrastructure Tests: PASSED${NC}"
else
    echo -e "${RED}✗ Content Infrastructure Tests: FAILED${NC}"
fi

if [ $ENGAGEMENT_EXIT -eq 0 ]; then
    echo -e "${GREEN}✓ Engagement Infrastructure Tests: PASSED${NC}"
else
    echo -e "${RED}✗ Engagement Infrastructure Tests: FAILED${NC}"
fi

if [ $RECOGNITION_EXIT -eq 0 ]; then
    echo -e "${GREEN}✓ Recognition Infrastructure Tests: PASSED${NC}"
else
    echo -e "${RED}✗ Recognition Infrastructure Tests: FAILED${NC}"
fi

# Overall exit code
if [ $IDENTITY_EXIT -eq 0 ] && [ $CONTENT_EXIT -eq 0 ] && [ $ENGAGEMENT_EXIT -eq 0 ] && [ $RECOGNITION_EXIT -eq 0 ]; then
    echo -e "${GREEN}All integration tests PASSED!${NC}"
    exit 0
else
    echo -e "${RED}Some integration tests FAILED${NC}"
    exit 1
fi