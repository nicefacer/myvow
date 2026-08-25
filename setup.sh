# Clone repository
git clone https://github.com/byhigm/byhigm-org.git
cd byhigm-org

# Install dependencies
pnpm install  # or yarn install

# Copy environment template
cp .env.example .env

# Configure your environment variables:
# - DATABASE_URL=postgresql://user:pass@localhost:5432/byhigm
# - STRIPE_SECRET_KEY=sk_test_...
# - OPENAI_API_KEY=sk-...
# - NEXT_PUBLIC_SITE_URL=https://byhigm.org
# - REDIS_URL=redis://localhost:6379

# Run database migrations
pnpm db:migrate

# Start development servers
pnpm dev  # Frontend + Backend concurrently